import { Prisma, type AccountType, type PrismaClient } from "@prisma/client";
import { clientComptable, postEntryTx, PostingError, reverseEntryTx, validateLines, type LineInput } from "./posting";
import { sommaireTaxes } from "./reports";
import { jourComptable } from "@/lib/fuseau-quebec";
import { MESSAGE_FINANCES_PRIVEES } from "@/lib/finances-privees/regle";

/**
 * Opérations courantes du grand livre (lot 6, L6-08) : remise de TPS/TVQ, transfert entre comptes, paiement de la carte
 * de crédit, écriture manuelle. Chacune = UNE écriture en partie double (postEntryTx : équilibre, comptes actifs,
 * période ouverte, numéro EJ-, date à midi UTC du jour de Québec).
 *
 * ÉCRITURES DE LIVRES SEULEMENT : rien n'est payé ni viré à la banque (le vrai virement passe par
 * /comptabilite/banque/payer, avec approbation). Correction = contrepassation (jamais d'édition d'une écriture comptabilisée).
 *
 * Banque privée (plan 20) : une ligne sur le compte GL d'un compte bancaire exige l'accès à la banque — l'appelant passe
 * `accesBanque` = `accesBanqueCourant()` de l'utilisateur (jamais deviné) ; sinon refus, rien n'est écrit.
 *
 * Les constructeurs de lignes (`lignes*`) sont purs : testables sans base.
 */

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ZERO = D(0);

export interface CompteOp {
  id: string;
  numero: string;
  nom: string;
  type: AccountType;
  sousType: string | null;
  actif: boolean;
}

/** Comptes de taxes du plan comptable (remise). */
export const COMPTES_TAXES = { tps: "2200", tvq: "2210", cti: "1300", rti: "1310" } as const;
/** Comptes de contrôle tenus par les pièces (factures, paiements) : jamais touchés par une écriture manuelle. */
export const COMPTES_CONTROLE = ["1100", "2000"];

/** Compte de trésorerie (banque, caisse, épargne). */
export const estTresorerie = (c: Pick<CompteOp, "type" | "sousType" | "numero">) =>
  c.type === "ACTIF" && (c.sousType === "Trésorerie" || /^10\d\d$/.test(c.numero));

/** Compte de carte de crédit (passif 2050-2099 ou nommé « carte », « Visa », « MasterCard »). */
export const estCarteCredit = (c: Pick<CompteOp, "type" | "numero" | "nom">) =>
  c.type === "PASSIF" && (/^20[5-9]\d$/.test(c.numero) || /carte|visa|master/i.test(c.nom));

const libelle = (c: CompteOp) => `${c.numero} ${c.nom}`;

function montantPositif(v: unknown, quoi: string): Prisma.Decimal {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  if (!Number.isFinite(n)) throw new PostingError(`${quoi} : montant invalide.`);
  const d = D(n).toDecimalPlaces(2);
  if (d.lessThanOrEqualTo(ZERO)) throw new PostingError(`${quoi} : le montant doit être supérieur à 0.`);
  return d;
}

function montantPositifOuZero(v: unknown, quoi: string): Prisma.Decimal {
  if (v === undefined || v === null || v === "" || v === 0) return ZERO;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  if (!Number.isFinite(n) || n < 0) throw new PostingError(`${quoi} : montant invalide (0 ou plus).`);
  return D(n).toDecimalPlaces(2);
}

function actif(c: CompteOp | undefined, quoi: string): CompteOp {
  if (!c) throw new PostingError(`${quoi} : compte introuvable.`);
  if (!c.actif) throw new PostingError(`${quoi} : le compte ${c.numero} est inactif.`);
  return c;
}

// ── Constructeurs purs ────────────────────────────────────────────────────────

/** Transfert entre deux comptes de trésorerie : Dt destination / Ct source. */
export function lignesTransfert(p: { source?: CompteOp; destination?: CompteOp; montant: unknown }): LineInput[] {
  const source = actif(p.source, "Compte d'origine");
  const destination = actif(p.destination, "Compte de destination");
  if (source.id === destination.id) throw new PostingError("Le compte d'origine et le compte de destination doivent être différents.");
  if (!estTresorerie(source)) throw new PostingError(`Compte d'origine : ${libelle(source)} n'est pas un compte de trésorerie.`);
  if (!estTresorerie(destination)) throw new PostingError(`Compte de destination : ${libelle(destination)} n'est pas un compte de trésorerie.`);
  const m = montantPositif(p.montant, "Transfert");
  return [
    { accountId: destination.id, debit: m, description: `Transfert reçu de ${source.numero}` },
    { accountId: source.id, credit: m, description: `Transfert vers ${destination.numero}` },
  ];
}

/** Paiement du solde d'une carte de crédit depuis un compte de trésorerie : Dt carte / Ct banque. */
export function lignesPaiementCarte(p: { carte?: CompteOp; banque?: CompteOp; montant: unknown }): LineInput[] {
  const carte = actif(p.carte, "Carte de crédit");
  const banque = actif(p.banque, "Compte payeur");
  if (!estCarteCredit(carte)) throw new PostingError(`${libelle(carte)} n'est pas un compte de carte de crédit (passif).`);
  if (!estTresorerie(banque)) throw new PostingError(`Compte payeur : ${libelle(banque)} n'est pas un compte de trésorerie.`);
  const m = montantPositif(p.montant, "Paiement de carte");
  return [
    { accountId: carte.id, debit: m, description: "Paiement de la carte" },
    { accountId: banque.id, credit: m, description: `Paiement de la carte ${carte.numero}` },
  ];
}

export interface MontantsRemise {
  tpsPercue: unknown;
  cti: unknown;
  tvqPercue: unknown;
  rti: unknown;
}

/**
 * Remise TPS/TVQ d'un trimestre : solde les comptes de taxes (Dt 2200 TPS perçue, Dt 2210 TVQ perçue, Ct 1300 CTI,
 * Ct 1310 RTI) contre la banque (Ct du net à payer ; Dt si remboursement). Montants ≥ 0, au moins un non nul.
 */
export function lignesRemiseTaxes(p: {
  comptes: { tps?: CompteOp; tvq?: CompteOp; cti?: CompteOp; rti?: CompteOp };
  banque?: CompteOp;
  montants: MontantsRemise;
  periode: string;
}): { lignes: LineInput[]; net: Prisma.Decimal } {
  const banque = actif(p.banque, "Compte payeur");
  if (!estTresorerie(banque)) throw new PostingError(`Compte payeur : ${libelle(banque)} n'est pas un compte de trésorerie.`);
  const m = {
    tps: montantPositifOuZero(p.montants.tpsPercue, "TPS perçue"),
    tvq: montantPositifOuZero(p.montants.tvqPercue, "TVQ perçue"),
    cti: montantPositifOuZero(p.montants.cti, "CTI"),
    rti: montantPositifOuZero(p.montants.rti, "RTI"),
  };
  const lignes: LineInput[] = [];
  const ajouter = (cle: keyof typeof m, sens: "debit" | "credit", quoi: string) => {
    if (m[cle].isZero()) return;
    const c = actif(p.comptes[cle], `Compte ${COMPTES_TAXES[cle]} (${quoi})`);
    const description = `${quoi} — ${p.periode}`;
    lignes.push(sens === "debit" ? { accountId: c.id, debit: m[cle], description } : { accountId: c.id, credit: m[cle], description });
  };
  ajouter("tps", "debit", "TPS perçue");
  ajouter("tvq", "debit", "TVQ perçue");
  ajouter("cti", "credit", "CTI");
  ajouter("rti", "credit", "RTI");
  if (lignes.length === 0) throw new PostingError("Remise : tous les montants sont à 0, rien à enregistrer.");
  const net = m.tps.plus(m.tvq).minus(m.cti).minus(m.rti);
  if (net.greaterThan(ZERO)) lignes.push({ accountId: banque.id, credit: net, description: `Remise TPS/TVQ ${p.periode}` });
  else if (net.lessThan(ZERO)) lignes.push({ accountId: banque.id, debit: net.negated(), description: `Remboursement TPS/TVQ ${p.periode}` });
  if (lignes.length < 2) throw new PostingError("Remise : il faut au moins deux montants non nuls.");
  return { lignes, net };
}

export interface LigneManuelle {
  accountId: string;
  debit?: unknown;
  credit?: unknown;
  description?: string | null;
  projectId?: string | null;
}

/** Écriture libre : lignes équilibrées, comptes actifs, jamais un compte de contrôle (1100 clients, 2000 fournisseurs). */
export function lignesManuelles(lignes: LigneManuelle[], comptes: Map<string, CompteOp>): LineInput[] {
  if (!Array.isArray(lignes) || lignes.length < 2) throw new PostingError("Une écriture doit comporter au moins 2 lignes.");
  if (lignes.length > 50) throw new PostingError("50 lignes au plus par écriture.");
  const out: LineInput[] = lignes.map((l, i) => {
    const c = actif(comptes.get(l.accountId), `Ligne ${i + 1}`);
    if (COMPTES_CONTROLE.includes(c.numero)) {
      throw new PostingError(`Ligne ${i + 1} : le compte ${c.numero} est tenu par les factures et paiements ; passez par la pièce (facture, paiement) plutôt qu'une écriture manuelle.`);
    }
    const debit = montantPositifOuZero(l.debit, `Ligne ${i + 1} (débit)`);
    const credit = montantPositifOuZero(l.credit, `Ligne ${i + 1} (crédit)`);
    return { accountId: c.id, debit, credit, description: l.description?.trim().slice(0, 200) || null, projectId: l.projectId || null };
  });
  validateLines(out); // équilibre au cent, débit OU crédit par ligne
  return out;
}

// ── Dates et trimestres ───────────────────────────────────────────────────────

/** Jour comptable de l'opération (midi UTC du jour de Québec) ; vide = aujourd'hui ; jamais dans le futur. */
export function dateOperation(v: string | null | undefined, maintenant: Date = new Date()): Date {
  const d = v ? jourComptable(v) : jourComptable(maintenant);
  if (Number.isNaN(d.getTime())) throw new PostingError("Date invalide (AAAA-MM-JJ).");
  if (d > jourComptable(maintenant)) throw new PostingError("Date dans le futur : une opération s'enregistre le jour où elle a eu lieu.");
  return d;
}

/** « 2026-T3 » → bornes du trimestre civil (même découpage que la page TPS/TVQ). */
export function trimestreRemise(periode: string): { periode: string; annee: number; numero: number; de: Date; a: Date } {
  const m = /^(\d{4})-T([1-4])$/.exec(String(periode ?? "").trim().toUpperCase());
  if (!m) throw new PostingError("Trimestre invalide (format AAAA-T1 à AAAA-T4, ex. 2026-T3).");
  const annee = Number(m[1]);
  const numero = Number(m[2]);
  const de = new Date(Date.UTC(annee, (numero - 1) * 3, 1));
  const a = new Date(Date.UTC(annee, numero * 3, 1) - 1);
  return { periode: `${annee}-T${numero}`, annee, numero, de, a };
}

// ── Enregistrement (base) ─────────────────────────────────────────────────────

export interface ContexteOperation {
  createdById: string | null;
  /** `accesBanqueCourant()` de l'utilisateur : sans lui, aucune ligne sur le compte GL d'un compte bancaire. */
  accesBanque: boolean;
  organizationId?: string;
  maintenant?: Date;
}

export interface OperationEnregistree {
  id: string;
  numero: string;
  net?: number;
}

type Tx = Prisma.TransactionClient;

const SELECT_COMPTE = { id: true, numero: true, nom: true, type: true, sousType: true, actif: true } as const;

async function comptesParId(tx: Tx, ids: string[]): Promise<Map<string, CompteOp>> {
  const propres = [...new Set(ids.filter(Boolean))];
  if (!propres.length) return new Map();
  // Client enveloppé : un compte d'une autre organisation est introuvable.
  const rows = await tx.account.findMany({ where: { id: { in: propres } }, select: SELECT_COMPTE });
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Audit 2e organisation (E1) : le projet d'une ligne doit exister dans l'organisation (client enveloppé : un projet
 * d'une autre organisation est introuvable). Les comptes, eux, sont déjà vérifiés par comptesParId / assertComptesActifs.
 */
async function exigerProjetsDansOrg(tx: Tx, projectIds: (string | null | undefined)[]): Promise<void> {
  const ids = [...new Set(projectIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  const n = await tx.project.count({ where: { id: { in: ids } } });
  if (n !== ids.length) throw new PostingError("Projet introuvable.");
}

/** Banque privée : refus si une ligne touche le compte GL d'un compte bancaire sans accès à la banque. */
async function exigerBanqueSiBancaire(tx: Tx, accountIds: string[], accesBanque: boolean): Promise<void> {
  if (accesBanque) return;
  const n = await tx.bankAccount.count({ where: { accountId: { in: [...new Set(accountIds)] } } });
  if (n > 0) throw new PostingError(MESSAGE_FINANCES_PRIVEES);
}

async function poster(
  dbRecu: PrismaClient,
  ctx: ContexteOperation,
  o: { date?: string | null; description: string; sourceType: "MANUEL" | "REMISE_TAXES"; sourceId?: string | null; construire: (tx: Tx) => Promise<{ lignes: LineInput[]; net?: Prisma.Decimal }> },
): Promise<OperationEnregistree> {
  const date = dateOperation(o.date, ctx.maintenant);
  const description = o.description.trim().slice(0, 300);
  if (!description) throw new PostingError("Description requise.");
  const { db, organizationId } = await clientComptable(dbRecu, ctx.organizationId);
  return db.$transaction(async (tx) => {
    const { lignes, net } = await o.construire(tx);
    await exigerBanqueSiBancaire(tx, lignes.map((l) => l.accountId), ctx.accesBanque);
    const e = await postEntryTx(tx, { date, description, sourceType: o.sourceType, sourceId: o.sourceId ?? null, createdById: ctx.createdById, lignes, organizationId });
    return { id: e.id, numero: e.numero, ...(net ? { net: Number(net) } : {}) };
  });
}

export async function enregistrerTransfert(
  db: PrismaClient,
  p: { date?: string | null; sourceId: string; destinationId: string; montant: unknown; description?: string | null },
  ctx: ContexteOperation,
): Promise<OperationEnregistree> {
  return poster(db, ctx, {
    date: p.date,
    description: p.description?.trim() || "Transfert entre comptes",
    sourceType: "MANUEL",
    construire: async (tx) => {
      const c = await comptesParId(tx, [p.sourceId, p.destinationId]);
      return { lignes: lignesTransfert({ source: c.get(p.sourceId), destination: c.get(p.destinationId), montant: p.montant }) };
    },
  });
}

export async function enregistrerPaiementCarte(
  db: PrismaClient,
  p: { date?: string | null; carteId: string; banqueId: string; montant: unknown; description?: string | null },
  ctx: ContexteOperation,
): Promise<OperationEnregistree> {
  return poster(db, ctx, {
    date: p.date,
    description: p.description?.trim() || "Paiement de la carte de crédit",
    sourceType: "MANUEL",
    construire: async (tx) => {
      const c = await comptesParId(tx, [p.carteId, p.banqueId]);
      return { lignes: lignesPaiementCarte({ carte: c.get(p.carteId), banque: c.get(p.banqueId), montant: p.montant }) };
    },
  });
}

export async function enregistrerEcritureManuelle(
  db: PrismaClient,
  p: { date?: string | null; description: string; lignes: LigneManuelle[] },
  ctx: ContexteOperation,
): Promise<OperationEnregistree> {
  return poster(db, ctx, {
    date: p.date,
    description: p.description ?? "",
    sourceType: "MANUEL",
    construire: async (tx) => {
      const c = await comptesParId(tx, (p.lignes ?? []).map((l) => l.accountId));
      const lignes = lignesManuelles(p.lignes ?? [], c);
      await exigerProjetsDansOrg(tx, lignes.map((l) => l.projectId));
      return { lignes };
    },
  });
}

/** Montants du trimestre tirés du grand livre (comme la page TPS/TVQ) : pré-remplissage de la remise. */
export async function montantsRemiseDuGrandLivre(db: Tx | PrismaClient, periode: string, organizationId?: string) {
  const t = trimestreRemise(periode);
  const s = await sommaireTaxes(db as Tx, { dateFrom: t.de, dateTo: t.a }, organizationId);
  const r = (d: Prisma.Decimal) => Number(d.toDecimalPlaces(2));
  return { tpsPercue: r(s.tpsPercue), cti: r(s.cti), tvqPercue: r(s.tvqPercue), rti: r(s.rti), aRemettre: r(s.aRemettre) };
}

/**
 * Remise TPS/TVQ d'un trimestre terminé. Une seule remise active par trimestre (sourceId = « AAAA-Tn ») : pour corriger,
 * contrepasser l'écriture puis la réenregistrer. Exclue du perçu et des CTI/RTI par sommaireTaxes (sourceType REMISE_TAXES).
 */
export async function enregistrerRemiseTaxes(
  db: PrismaClient,
  p: { periode: string; date?: string | null; banqueId: string; montants: MontantsRemise; description?: string | null },
  ctx: ContexteOperation,
): Promise<OperationEnregistree> {
  const t = trimestreRemise(p.periode);
  if (dateOperation(p.date, ctx.maintenant) <= t.a) throw new PostingError(`Le trimestre ${t.periode} n'est pas terminé : la remise se date après le ${t.a.toISOString().slice(0, 10)}.`);
  return poster(db, ctx, {
    date: p.date,
    description: p.description?.trim() || `Remise TPS/TVQ ${t.periode}`,
    sourceType: "REMISE_TAXES",
    sourceId: t.periode,
    construire: async (tx) => {
      const deja = await tx.journalEntry.findFirst({
        where: { sourceType: "REMISE_TAXES", sourceId: t.periode, statut: "COMPTABILISE", reversalOfId: null, reversedBy: null },
        select: { numero: true },
      });
      if (deja) throw new PostingError(`Une remise est déjà enregistrée pour ${t.periode} (${deja.numero}). Pour la corriger : contrepasser cette écriture, puis réenregistrer.`);
      const taxes = await tx.account.findMany({ where: { numero: { in: Object.values(COMPTES_TAXES) } }, select: SELECT_COMPTE });
      const parNumero = new Map(taxes.map((a) => [a.numero, a]));
      const banque = (await comptesParId(tx, [p.banqueId])).get(p.banqueId);
      return lignesRemiseTaxes({
        comptes: { tps: parNumero.get(COMPTES_TAXES.tps), tvq: parNumero.get(COMPTES_TAXES.tvq), cti: parNumero.get(COMPTES_TAXES.cti), rti: parNumero.get(COMPTES_TAXES.rti) },
        banque,
        montants: p.montants,
        periode: t.periode,
      });
    },
  });
}

/** Origines que l'on contrepasse d'ici : les opérations de ce module (les pièces s'annulent depuis leur facture / dépense). */
export const ORIGINES_OPERATION = ["MANUEL", "REMISE_TAXES"] as const;

/**
 * Corrige une opération (écriture manuelle, transfert, paiement de carte, remise) par contrepassation datée du jour
 * (ou de `date`), jamais par édition. Refuse les écritures des pièces (facture, paiement, dépense…).
 */
export async function contrepasserOperation(
  dbRecu: PrismaClient,
  p: { entryId: string; date?: string | null; motif?: string | null },
  ctx: ContexteOperation,
): Promise<OperationEnregistree> {
  const date = dateOperation(p.date, ctx.maintenant);
  const { db, organizationId } = await clientComptable(dbRecu, ctx.organizationId);
  return db.$transaction(async (tx) => {
    const e = await tx.journalEntry.findUnique({ where: { id: p.entryId }, select: { id: true, numero: true, description: true, sourceType: true, lignes: { select: { accountId: true } } } });
    if (!e) throw new PostingError("Écriture introuvable.");
    if (!(ORIGINES_OPERATION as readonly string[]).includes(e.sourceType)) {
      throw new PostingError(`${e.numero} vient d'une pièce (${e.sourceType}) : annulez la pièce elle-même (facture, paiement, dépense).`);
    }
    await exigerBanqueSiBancaire(tx, e.lignes.map((l) => l.accountId), ctx.accesBanque);
    const motif = p.motif?.trim().slice(0, 200);
    const r = await reverseEntryTx(tx, e.id, {
      date,
      createdById: ctx.createdById,
      organizationId,
      description: `Contrepassation de ${e.numero} — ${e.description}${motif ? ` (${motif})` : ""}`,
    });
    return { id: r.id, numero: r.numero };
  });
}
