/**
 * Plan 20 phase 3 — classement des transactions bancaires « à classer », en masse et réversible.
 *
 * 1. Reçu déjà saisi sur le MAUVAIS compte de paiement (ex. : payé par la MasterCard, saisi « compte courant
 *    1000 ») : même montant au cent, dates proches, pièce libre → le compte de paiement de la dépense est corrigé
 *    (contrepassation + nouvelle écriture, jamais d'édition) puis la transaction y est liée.
 * 2. Règle de marchand SÛRE (lib/banque/marchands.ts) :
 *    - ENTREPRISE → dépense créée depuis la transaction (TTC du relevé, taxes QC extraites au cent), liée ;
 *    - PERSONNEL → transaction ignorée (catégorie PERSONNEL), aucune écriture.
 * 3. Le reste (A_VOIR) attend la décision de l'admin, par groupe de marchand (classerGroupe).
 *
 * Tout ce qui est créé ici porte la note « [Classement auto] » (dépenses) : défaire = annulerClassementAuto.
 */
import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
import { Prisma, type PrismaClient } from "@prisma/client";
import { nextSequence, reverseEntryTx } from "@/lib/accounting/posting";
import { postExpenseTx } from "@/lib/accounting/documents";
import { cataloguer, ressemblance } from "./cataloguer";
import { JOURS_APRES, JOURS_AVANT, lier, scorer, SEUIL_AUTO, AVANCE_AUTO } from "./rapprochement";
import { suggerer, type Suggestion, type Taxe } from "./marchands";
import { htDepuisTtc } from "./taxes";
import { getOrgId } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

type Db = Prisma.TransactionClient | PrismaClient;
/** Client enveloppé par organisation (prismaPourOrg). */
type DbOrg = PrismaClient;

export const NOTE_AUTO = "[Classement auto]";
/**
 * Carte au nom de l'admin (personnelle) : sa référence externe contient BANQUE_CARTE_PERSONNELLE (ex. les 4 derniers
 * chiffres). Les autres cartes reliées sont celles de l'entreprise. Variable absente = aucune carte personnelle.
 */
export const carteDeAdmin = (refExterne: string | null | undefined) => {
  const suffixe = process.env.BANQUE_CARTE_PERSONNELLE?.trim();
  return !!suffixe && (refExterne ?? "").includes(suffixe);
};
const JOUR_MS = 86_400_000;
const D = (v: number | string | Prisma.Decimal) => new Prisma.Decimal(v);
const pad = (n: number) => String(n).padStart(6, "0");

export interface Contexte {
  organizationId: string;
  userId: string | null;
  /** Compte GL de chaque compte bancaire (pour reconnaître un reçu saisi sur l'autre compte). */
  glBancaires: string[];
  comptesParNumero: Map<string, string>;
  taxeQcId: string | null;
  fournisseurs: { id: string; nom: string }[];
}

export async function chargerContexte(db: Db, organizationId: string, userId: string | null): Promise<Contexte> {
  const [bas, comptes, taxes, fournisseurs] = await Promise.all([
    db.bankAccount.findMany({ select: { accountId: true } }),
    db.account.findMany({ where: { actif: true }, select: { id: true, numero: true } }),
    db.taxCode.findMany({ select: { id: true, tauxTps: true, tauxTvq: true } }),
    db.vendor.findMany({ where: { actif: true }, select: { id: true, nom: true } }),
  ]);
  const qc = taxes.find((t) => Number(t.tauxTps) === TPS_RATE && Number(t.tauxTvq) === TVQ_RATE);
  return {
    organizationId, userId,
    glBancaires: [...new Set(bas.map((b) => b.accountId))],
    comptesParNumero: new Map(comptes.map((c) => [c.numero, c.id])),
    taxeQcId: qc?.id ?? null,
    fournisseurs,
  };
}

interface TxClasser { id: string; date: Date; montant: Prisma.Decimal | number; description: string; categorie: string | null; contrepartie: string | null; bankAccountId: string }

/** Dépense déjà saisie au même montant, payée selon le CRM par un AUTRE compte bancaire, pas encore liée. */
export async function receuSurAutreCompte(db: Db, t: TxClasser, glDuCompte: string, ctx: Contexte): Promise<{ id: string; compteBanqueId: string } | null> {
  const montant = Number(t.montant);
  const autres = ctx.glBancaires.filter((g) => g !== glDuCompte);
  if (montant >= 0 || autres.length === 0) return null;
  const fenetre = { gte: new Date(t.date.getTime() - JOURS_AVANT * JOUR_MS), lte: new Date(t.date.getTime() + JOURS_APRES * JOUR_MS) };
  const depenses = await db.expense.findMany({
    where: { total: Math.abs(montant).toFixed(2), compteBanqueId: { in: autres }, date: fenetre },
    select: { id: true, date: true, compteBanqueId: true, note: true, vendor: { select: { nom: true } } },
    take: 20,
  });
  if (!depenses.length) return null;
  const pris = await db.bankTransaction.findMany({ where: { lienType: "EXPENSE", lienId: { in: depenses.map((d) => d.id) } }, select: { lienId: true } });
  const prisIds = new Set(pris.map((p) => p.lienId));
  const libres = depenses.filter((d) => !prisIds.has(d.id))
    .map((d) => ({ d, score: scorer({ date: t.date, contrepartie: t.contrepartie }, { date: d.date, nom: d.vendor?.nom ?? d.note }) }))
    .sort((a, b) => b.score - a.score);
  if (!libres.length) return null;
  const [a, b] = libres;
  // Même exigence que le lien d'office : score net et avance claire sur le 2e candidat.
  if (a.score < SEUIL_AUTO || (b && a.score - b.score < AVANCE_AUTO)) return null;
  return { id: a.d.id, compteBanqueId: a.d.compteBanqueId };
}

/** Corrige le compte de paiement d'une dépense comptabilisée : contrepassation puis nouvelle écriture. */
export async function corrigerComptePaiement(tx: Prisma.TransactionClient, expenseId: string, nouveauCompteId: string, ctx: Contexte, motif: string): Promise<void> {
  const exp = await tx.expense.findUniqueOrThrow({ where: { id: expenseId } });
  if (exp.compteBanqueId === nouveauCompteId) return;
  const entry = await tx.journalEntry.findFirst({ where: { sourceType: "DEPENSE", sourceId: expenseId, reversalOfId: null, reversedBy: null, statut: "COMPTABILISE" } });
  if (entry) await reverseEntryTx(tx, entry.id, { createdById: ctx.userId, description: `Correction du compte de paiement de ${exp.numero} (${motif})`, organizationId: ctx.organizationId });
  await tx.expense.update({ where: { id: expenseId }, data: { compteBanqueId: nouveauCompteId, note: `${exp.note ?? ""} ${NOTE_AUTO} paiement corrigé : ${motif}`.trim().slice(0, 500) } });
  await postExpenseTx(tx, expenseId, { createdById: ctx.userId, organizationId: ctx.organizationId });
}

/** Crée la dépense d'une sortie du relevé (TTC exact ; taxes QC extraites au cent) et la relie. */
export async function creerDepenseDeTransaction(
  tx: Prisma.TransactionClient, t: TxClasser, glDuCompte: string, compteChargeId: string, taxe: Taxe, ctx: Contexte, note: string,
): Promise<string> {
  const ttc = -Number(t.montant);
  if (!(ttc > 0)) throw new Error("Seule une sortie d'argent devient une dépense.");
  let ht = ttc, tps = 0, tvq = 0;
  if (taxe === "QC") {
    ht = htDepuisTtc(ttc, TPS_RATE, TVQ_RATE).ht;
    tps = Math.round(ht * TPS_RATE * 100) / 100;
    tvq = Math.round((ttc - ht - tps) * 100) / 100; // le total égale TOUJOURS le relevé au cent
  }
  const marchand = t.contrepartie || t.description;
  const fournisseur = ctx.fournisseurs
    .map((f) => ({ f, r: ressemblance(marchand, f.nom) }))
    .filter((x) => x.r >= 1)
    .sort((a, b) => b.r - a.r || a.f.nom.length - b.f.nom.length)[0]?.f ?? null;
  const seq = await nextSequence(tx, "expense", ctx.organizationId);
  const exp = await tx.expense.create({
    data: {
      organizationId: ctx.organizationId,
      numero: `DEP-${pad(seq)}`,
      date: t.date,
      compteId: compteChargeId,
      montant: D(ht), tps: D(tps), tvq: D(tvq), total: D(ht).plus(D(tps)).plus(D(tvq)),
      taxCodeId: null, // montants exacts du relevé (pas de recalcul par code)
      compteBanqueId: glDuCompte,
      vendorId: fournisseur?.id ?? null,
      note: `${NOTE_AUTO} ${note} — relevé : ${t.description}`.slice(0, 500),
      createdById: ctx.userId,
    },
  });
  await postExpenseTx(tx, exp.id, { createdById: ctx.userId, organizationId: ctx.organizationId });
  await lier(tx, t.id, "EXPENSE", exp.id, true);
  return exp.id;
}

export interface BilanClassement {
  examinees: number;
  recusCorriges: number;
  depensesCreees: number;
  personnelles: number;
  restantes: number;
  parGroupe: Record<string, { nature: string; n: number; total: number }>;
}

/**
 * Classe toutes les transactions À CLASSER / PROPOSÉES de l'entreprise. `appliquer=false` = à blanc (bilan seul).
 * Idempotent : une transaction liée ou ignorée n'est plus touchée.
 */
export async function classerAutomatiquement(db: DbOrg, ctx: Contexte, appliquer: boolean): Promise<BilanClassement> {
  const comptes = await db.bankAccount.findMany({ select: { id: true, accountId: true, refExterne: true, account: { select: { type: true } } } });
  const bilan: BilanClassement = { examinees: 0, recusCorriges: 0, depensesCreees: 0, personnelles: 0, restantes: 0, parGroupe: {} };
  const compter = (s: Suggestion, montant: number, etat: string) => {
    const k = `${etat} · ${s.groupe}`;
    const g = (bilan.parGroupe[k] ??= { nature: s.nature, n: 0, total: 0 });
    g.n++; g.total = Math.round((g.total + montant) * 100) / 100;
  };
  for (const ba of comptes) {
    const carte = ba.account.type === "PASSIF";
    const txs = await db.bankTransaction.findMany({ where: { bankAccountId: ba.id, statut: { in: ["A_CLASSER", "PROPOSE"] } }, orderBy: { date: "asc" } });
    for (const t0 of txs) {
      bilan.examinees++;
      const cat = cataloguer(t0.description, Number(t0.montant), { carte });
      const t = { ...t0, categorie: cat.categorie, contrepartie: cat.contrepartie };
      const montant = Number(t.montant);

      const recu = await receuSurAutreCompte(db, t, ba.accountId, ctx);
      if (recu) {
        bilan.recusCorriges++;
        if (appliquer) {
          await db.$transaction(async (tx) => {
            await corrigerComptePaiement(tx, recu.id, ba.accountId, ctx, `payée par ce compte selon le relevé du ${t.date.toISOString().slice(0, 10)}`);
            await tx.bankTransaction.update({ where: { id: t.id }, data: { categorie: cat.categorie, contrepartie: cat.contrepartie } });
            await lier(tx, t.id, "EXPENSE", recu.id, true);
          });
        }
        continue;
      }

      const s = suggerer({ description: t.description, montant, categorie: cat.categorie, contrepartie: cat.contrepartie }, carte, carte && carteDeAdmin(ba.refExterne), ctx.organizationId === ORG_OPERATEUR_ID);
      if (s.sure && s.nature === "PERSONNEL") {
        bilan.personnelles++;
        compter(s, montant, "personnel");
        if (appliquer) await db.bankTransaction.update({ where: { id: t.id }, data: { statut: "IGNORE", categorie: "PERSONNEL", contrepartie: cat.contrepartie ?? s.groupe, lienType: null, lienId: null } });
        continue;
      }
      const compteId = s.compte ? ctx.comptesParNumero.get(s.compte) : undefined;
      if (s.sure && s.nature === "ENTREPRISE" && compteId && montant < 0) {
        bilan.depensesCreees++;
        compter(s, montant, "dépense");
        if (appliquer) {
          await db.$transaction(async (tx) => {
            await tx.bankTransaction.update({ where: { id: t.id }, data: { categorie: cat.categorie, contrepartie: cat.contrepartie } });
            await creerDepenseDeTransaction(tx, t, ba.accountId, compteId, s.taxe, ctx, `${s.groupe} (${s.raison})`);
          });
        }
        continue;
      }
      bilan.restantes++;
      compter(s, montant, "à voir");
      if (appliquer && (t0.categorie !== cat.categorie || t0.contrepartie !== cat.contrepartie)) {
        await db.bankTransaction.update({ where: { id: t.id }, data: { categorie: cat.categorie, contrepartie: cat.contrepartie } });
      }
    }
  }
  return bilan;
}

export interface Groupe {
  cle: string;
  bankAccountId: string;
  compteBancaire: string;
  nature: string;
  compteSuggere: string | null;
  taxe: Taxe;
  raison: string;
  n: number;
  sorties: number;
  entrees: number;
  du: string;
  au: string;
  exemples: string[];
}

/** Groupes de marchands encore à classer, par compte bancaire, les plus gros d'abord. */
export async function groupesAClasser(db: Db): Promise<Groupe[]> {
  const comptes = await db.bankAccount.findMany({ select: { id: true, nom: true, refExterne: true, account: { select: { type: true } } } });
  const operatrice = (await getOrgId()) === ORG_OPERATEUR_ID;
  const out = new Map<string, Groupe>();
  for (const ba of comptes) {
    const carte = ba.account.type === "PASSIF";
    const txs = await db.bankTransaction.findMany({ where: { bankAccountId: ba.id, statut: { in: ["A_CLASSER", "PROPOSE"] } }, orderBy: { date: "asc" } });
    for (const t of txs) {
      const m = Number(t.montant);
      const cat = t.categorie ? { categorie: t.categorie, contrepartie: t.contrepartie } : cataloguer(t.description, m, { carte });
      const s = suggerer({ description: t.description, montant: m, categorie: cat.categorie, contrepartie: cat.contrepartie }, carte, carte && carteDeAdmin(ba.refExterne), operatrice);
      const k = `${ba.id}|${s.groupe}`;
      const jour = t.date.toISOString().slice(0, 10);
      const g = out.get(k) ?? { cle: s.groupe, bankAccountId: ba.id, compteBancaire: ba.nom, nature: s.nature, compteSuggere: s.compte, taxe: s.taxe, raison: s.raison, n: 0, sorties: 0, entrees: 0, du: jour, au: jour, exemples: [] };
      g.n++;
      if (m < 0) g.sorties = Math.round((g.sorties - m) * 100) / 100; else g.entrees = Math.round((g.entrees + m) * 100) / 100;
      g.au = jour;
      if (g.exemples.length < 3 && !g.exemples.includes(t.description)) g.exemples.push(t.description);
      out.set(k, g);
    }
  }
  return [...out.values()].sort((a, b) => b.sorties + b.entrees - (a.sorties + a.entrees));
}

export type DecisionGroupe = { type: "PERSONNEL" } | { type: "DEPENSE"; compteId: string; taxe: Taxe };

/** Applique la décision de l'admin à toutes les transactions à classer d'un groupe (même compte bancaire). */
export async function classerGroupe(db: DbOrg, ctx: Contexte, bankAccountId: string, cle: string, decision: DecisionGroupe): Promise<{ classees: number; ignorees: number; erreurs: number }> {
  const ba = await db.bankAccount.findUniqueOrThrow({ where: { id: bankAccountId }, select: { id: true, accountId: true, refExterne: true, account: { select: { type: true } } } });
  const carte = ba.account.type === "PASSIF";
  const deAdmin = carte && carteDeAdmin(ba.refExterne);
  const txs = await db.bankTransaction.findMany({ where: { bankAccountId, statut: { in: ["A_CLASSER", "PROPOSE"] } }, orderBy: { date: "asc" } });
  const r = { classees: 0, ignorees: 0, erreurs: 0 };
  for (const t0 of txs) {
    const m = Number(t0.montant);
    const cat = cataloguer(t0.description, m, { carte });
    const s = suggerer({ description: t0.description, montant: m, categorie: cat.categorie, contrepartie: cat.contrepartie }, carte, deAdmin, ctx.organizationId === ORG_OPERATEUR_ID);
    if (cle === "__inconnus__" ? s.raison !== "marchand inconnu" : s.groupe !== cle) continue;
    const t = { ...t0, categorie: cat.categorie, contrepartie: cat.contrepartie };
    if (decision.type === "PERSONNEL") {
      await db.bankTransaction.update({ where: { id: t.id }, data: { statut: "IGNORE", categorie: "PERSONNEL", contrepartie: cat.contrepartie ?? s.groupe, lienType: null, lienId: null } });
      r.ignorees++;
      continue;
    }
    if (m >= 0) { r.erreurs++; continue; } // une entrée (remboursement) ne devient pas une dépense : à la main
    try {
      await db.$transaction(async (tx) => {
        await tx.bankTransaction.update({ where: { id: t.id }, data: { categorie: cat.categorie, contrepartie: cat.contrepartie } });
        await creerDepenseDeTransaction(tx, t, ba.accountId, decision.compteId, decision.taxe, ctx, `${s.groupe} (décision de groupe)`);
      });
      r.classees++;
    } catch {
      r.erreurs++;
    }
  }
  return r;
}
