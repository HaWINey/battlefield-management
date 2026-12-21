/**
 * Lot 8.1 — facturation par VERSEMENTS : les modalités de paiement de la soumission acceptée (Quote.aiDraft.draft.versements,
 * ex. 20 / 80 ou 30 / 30 / 40) deviennent la liste des factures à préparer. Les avenants ACCEPTÉS s'ajoutent au DERNIER
 * versement. Chaque versement peut donner UNE facture client en BROUILLON (jamais comptabilisée ni envoyée ici : L'admin la
 * relit et la comptabilise lui-même dans la comptabilité).
 *
 * Lien facture ↔ versement SANS nouvelle table : la facture porte une référence stable et lisible par le client dans ses
 * notes ET dans la description de sa ligne : « Versement 2 de 3 (30 %) — soumission SOU-2026-0100 » (voir `refVersement`).
 * Une facture ANNULÉE libère le versement (on peut en préparer une nouvelle).
 *
 * Plusieurs soumissions SIGNÉES dans le même projet (lib/projects/soumissions-signees.ts) : chacune garde ses modalités
 * et ses factures (référence « — soumission SOU-… » propre) ; leurs versements se suivent (celle du plan d'abord) avec un
 * rang GLOBAL (1…N, celui de « Préparer la facture ») et leur rang propre (`rangSoumission`, celui de la référence).
 *
 * `calculerVersements` est PUR (testé) : la somme des TTC = total TTC (soumission + avenants) au cent près, la somme des HT
 * = sous-total HT au cent près ; le dernier versement absorbe l'arrondi.
 *
 * L6-07 (vague 22) — UN SEUL ÉCHÉANCIER par projet :
 * - Lien facture ↔ ligne par CHAMPS (`Invoice.versementQuoteId` + `versementRang`, `Invoice.changeOrderId`) ; le texte
 *   reste le libellé client ET le repli des factures d'avant (aucune reprise de données nécessaire).
 * - Avenants : chaque avenant accepté est une ligne. Par défaut il s'ajoute au dernier versement (comme avant) ; « Facturer
 *   à part » lui donne SA facture (brouillon). Si la facture du dernier versement existe déjà, les avenants qu'elle ne
 *   couvre pas (son sous-total le dit) deviennent des lignes à part, jamais facturées deux fois (`repartirAvenants`).
 * - Retenue de garantie (`Project.retenuePct`, 0 % par défaut = rien ne change) : % du sous-total de chaque SOUMISSION
 *   (jamais des avenants), retenu sur chacun de ses versements et facturé à part à la réception (« Libération de la
 *   retenue », rang 0). Aucune écriture comptable nouvelle : la retenue n'est simplement pas encore facturée.
 * - Rien n'est créé tout seul : chaque facture vient d'un clic (ou d'une action du pont, approbation de l'admin) et reste
 *   BROUILLON (l'admin la comptabilise). « Payé » se lit ici (`encaissement`), déduit des factures et de leurs paiements.
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { nextSequence } from "@/lib/accounting/posting";
import { jourComptable } from "@/lib/fuseau-quebec";
import { computeTotaux, montantLigne } from "@/lib/accounting/tax";
import { momentsVersements, montantsVersements, versementsValides } from "@/lib/soumission-versements";
import { jourQuebec, versJour, type Jour } from "./calendrier";
import { sommeAuCent, soumissionsSigneesProjet } from "./soumissions-signees";

const r2 = (n: number) => Math.round(n * 100) / 100;
const TPS = 0.05;
const TVQ = 0.09975;

export type EtatVersement = "a_facturer" | "facture" | "paye";

export interface FactureVersement {
  id: string;
  numero: string;
  statut: string;
  total: number;
  /** Sous-total HT (sert à savoir quels avenants la facture du dernier versement couvre). */
  sousTotal?: number;
  /** Paiements reçus sur la facture. */
  encaisse?: number;
}

/** Rang réservé à la facture de libération de la retenue d'une soumission (`Invoice.versementRang`). */
export const RANG_RETENUE = 0;

export interface Versement {
  /** Rang dans le projet (1…N, toutes soumissions confondues) : argument de « Préparer la facture ». */
  rang: number;
  /** Rang dans les modalités de SA soumission (celui de la référence de la facture). */
  rangSoumission: number;
  /** Nombre de versements de sa soumission. */
  sur: number;
  quoteId: string;
  numero: string;
  libelle: string;
  pourcentage: number;
  montantTTC: number;
  montantHT: number;
  /** Date prévue (AAAA-MM-JJ) ; null = inconnue (dates du projet absentes). */
  prevuLe: Jour | null;
  etat: EtatVersement;
  /** Facture liée (non annulée). */
  facture: FactureVersement | null;
  /** Payé sans facture liée (dépôt marqué reçu au démarrage, ou projet marqué payé). */
  payeSansFacture: boolean;
  /** Retenue de garantie sur ce versement (0 sans retenue). */
  retenueHT: number;
  retenueTTC: number;
  /** Montant de la facture du versement = montant − retenue. */
  aFacturerHT: number;
  aFacturerTTC: number;
}

/** Retenue de garantie d'une soumission : somme des retenues de ses versements, facturée à part à la réception. */
export interface RetenueSoumission {
  pct: number;
  ht: number;
  ttc: number;
  facture: FactureVersement | null;
  etat: EtatVersement;
}

export interface AvenantEntree {
  id: string;
  numero: string;
  description: string;
  montantHT: number;
  /** Sa propre facture (Invoice.changeOrderId), non annulée. */
  facture: FactureVersement | null;
}

/** Avenant accepté dans l'échéancier : compris dans le dernier versement, ou facturé à part. */
export interface LigneAvenant extends AvenantEntree {
  montantTTC: number;
  mode: "dernier" | "a_part";
  etat: EtatVersement;
}

export interface ResumeEncaissement {
  /** Total de l'échéancier, taxes incluses (versements + avenants à part ; la retenue est dans les versements). */
  total: number;
  facture: number;
  encaisse: number;
  /** Payé sans facture (dépôt marqué reçu, case « payé hors comptabilité »). */
  horsComptabilite: number;
  reste: number;
  /** Vrai quand plus rien n'est à encaisser : le seul « payé » de l'échéancier. */
  paye: boolean;
}

export interface ResumeSoumissionVersements {
  quoteId: string;
  numero: string;
  modalitesConnues: boolean;
  pourcentages: number[];
  totalTTC: number;
  totalHT: number;
  factureComplete: FactureVersement | null;
}

export interface PlanVersements {
  projectId: string;
  /** Soumission du plan (ou 1re signée) ; les champs qui suivent jusqu'à `factureComplete` sont les siens. */
  quoteId: string;
  numero: string;
  /** Toutes les soumissions signées du projet, dans l'ordre des versements. */
  soumissions: ResumeSoumissionVersements[];
  /** Pourcentages des modalités (ex. [30, 30, 40]) ; false = la soumission ne porte pas de modalités. */
  modalitesConnues: boolean;
  pourcentages: number[];
  /** Totaux de TOUTES les soumissions signées (+ avenants). */
  totalTTC: number;
  totalHT: number;
  /** Avenants compris dans le DERNIER versement de la 1re soumission. */
  avenants: { nombre: number; montantHT: number };
  /** Tous les avenants acceptés (compris dans le dernier versement ou à part). */
  lignesAvenants: LigneAvenant[];
  /** Retenue de garantie du projet (%) et retenue de chaque soumission. */
  retenuePct: number;
  retenues: (RetenueSoumission & { quoteId: string; numero: string })[];
  encaissement: ResumeEncaissement;
  /** Facture « tout en un » créée depuis la soumission (Comptabilité → facturer le devis) : les versements ne s'y ajoutent pas. */
  factureComplete: FactureVersement | null;
  versements: Versement[];
}

/** Libellé client de chaque moment (repris des modalités de la soumission). */
export function libellesVersements(n: number): string[] {
  if (n <= 1) return ["Paiement complet"];
  const MOTS: Record<string, string> = {
    "à la signature": "Dépôt à la signature",
    "au début des travaux": "Début des travaux",
    "à mi-chantier": "Mi-chantier",
    "à la fin des travaux": "Fin des travaux",
  };
  return momentsVersements(n).map((m) => MOTS[m] ?? m);
}

/** Référence stable de la facture d'un versement (notes + ligne), lisible sur le PDF. */
export function refVersement(rang: number, sur: number, pct: number, numero: string): string {
  return `Versement ${rang} de ${sur} (${pct} %) — soumission ${numero}`;
}

/** Rang du versement d'une facture (lu dans ses notes ou une de ses lignes) ; null = pas une facture de versement de cette soumission. */
export function rangDeFacture(textes: (string | null | undefined)[], numero: string): number | null {
  const echappe = numero.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`Versement (\\d) de \\d \\(\\d+ %\\) — soumission ${echappe}(?![\\w-])`);
  for (const t of textes) {
    const m = t ? re.exec(t) : null;
    if (m) return Number(m[1]);
  }
  return null;
}

/** Référence de la facture de libération de la retenue d'une soumission. */
export function refRetenue(pct: number, numero: string): string {
  return `Libération de la retenue de garantie (${String(pct).replace(".", ",")} %) — soumission ${numero}`;
}

/** Vrai si un des textes est la référence de libération de la retenue de cette soumission. */
export function estLiberationRetenue(textes: (string | null | undefined)[], numero: string): boolean {
  const echappe = numero.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`Libération de la retenue de garantie \\(\\d+(?:,\\d+)? %\\) — soumission ${echappe}(?![\\w-])`);
  return textes.some((t) => !!t && re.test(t));
}

/** Facture de l'échéancier d'une soumission (versement ou libération de la retenue), reconnue à son texte. */
export function estFactureDeSoumission(textes: (string | null | undefined)[], numero: string): boolean {
  return rangDeFacture(textes, numero) != null || estLiberationRetenue(textes, numero);
}

/** Milieu de deux jours (arrondi au jour inférieur). */
export function milieu(a: Jour, b: Jour): Jour {
  const jours = (j: Jour) => Math.round(Date.parse(`${j}T00:00:00Z`) / 86_400_000);
  return new Date(Math.floor((jours(a) + jours(b)) / 2) * 86_400_000).toISOString().slice(0, 10);
}

export interface EntreeVersements {
  pourcentages: number[] | null;
  soumission: { sousTotal: number; total: number };
  /** Montants HT des avenants ACCEPTÉS. */
  avenantsHT: number[];
  dates: { signature: Jour | null; debut: Jour | null; fin: Jour | null };
  /** Factures de versement trouvées, par rang. */
  factures: Map<number, FactureVersement>;
  depotRecu: boolean;
  projetPaye: boolean;
  /** Retenue de garantie en % du sous-total de la soumission (défaut 0). La facture de libération est `factures.get(0)`. */
  retenuePct?: number;
}

const ttcDe = (ht: number) => r2(ht + r2(ht * TPS) + r2(ht * TVQ));
const etatFacture = (f: FactureVersement | null): EtatVersement => (f ? (f.statut === "PAYEE" ? "paye" : "facture") : "a_facturer");

/** Fonction PURE (testée). */
export type VersementCalcule = Omit<Versement, "rangSoumission" | "quoteId" | "numero">;
export type VersementsCalcules = Pick<PlanVersements, "modalitesConnues" | "pourcentages" | "totalTTC" | "totalHT" | "avenants"> & { versements: VersementCalcule[]; retenue: RetenueSoumission };
export function calculerVersements(e: EntreeVersements): VersementsCalcules {
  const pct = e.pourcentages && e.pourcentages.length && e.pourcentages.reduce((a, b) => a + b, 0) === 100 ? e.pourcentages : [100];
  const n = pct.length;
  const avHT = r2(e.avenantsHT.reduce((s, a) => s + a, 0));
  const avTTC = r2(e.avenantsHT.reduce((s, a) => s + a + r2(a * TPS) + r2(a * TVQ), 0));
  const ht = montantsVersements(r2(e.soumission.sousTotal), pct);
  const ttc = montantsVersements(r2(e.soumission.total), pct);
  // Retenue : % du HT de la SOUMISSION (avant les avenants) ; total au cent près, le dernier versement absorbe l'arrondi.
  const pctR = Math.min(100, Math.max(0, Number(e.retenuePct) || 0));
  const totalRetHT = r2((r2(e.soumission.sousTotal) * pctR) / 100);
  const retHT = ht.map((h) => r2((h * pctR) / 100));
  retHT[n - 1] = r2(totalRetHT - retHT.slice(0, -1).reduce((s, x) => s + x, 0));
  const retTTC = retHT.map(ttcDe);
  ht[n - 1] = r2(ht[n - 1] + avHT);
  ttc[n - 1] = r2(ttc[n - 1] + avTTC);
  const libelles = libellesVersements(n);
  const { signature, debut, fin } = e.dates;
  const dates: (Jour | null)[] =
    n <= 1 ? [fin] : n === 2 ? [signature, fin] : n === 3 ? [signature, debut && fin ? milieu(debut, fin) : null, fin] : [signature, debut, debut && fin ? milieu(debut, fin) : null, fin];
  const versements: VersementCalcule[] = pct.map((p, i) => {
    const rang = i + 1;
    const facture = e.factures.get(rang) ?? null;
    const payeSansFacture = !facture && (e.projetPaye || (rang === 1 && n > 1 && e.depotRecu));
    const etat: EtatVersement = facture ? etatFacture(facture) : payeSansFacture ? "paye" : "a_facturer";
    return {
      rang, sur: n, libelle: libelles[i], pourcentage: p, montantTTC: ttc[i], montantHT: ht[i], prevuLe: dates[i] ?? null, etat, facture, payeSansFacture,
      retenueHT: retHT[i], retenueTTC: retTTC[i], aFacturerHT: r2(ht[i] - retHT[i]), aFacturerTTC: r2(ttc[i] - retTTC[i]),
    };
  });
  const factureRetenue = e.factures.get(RANG_RETENUE) ?? null;
  return {
    modalitesConnues: !!e.pourcentages,
    pourcentages: pct,
    totalTTC: r2(ttc.reduce((s, x) => s + x, 0)),
    totalHT: r2(ht.reduce((s, x) => s + x, 0)),
    avenants: { nombre: e.avenantsHT.length, montantHT: avHT },
    versements,
    retenue: {
      pct: pctR,
      ht: totalRetHT,
      ttc: r2(retTTC.reduce((s, x) => s + x, 0)),
      facture: factureRetenue,
      etat: factureRetenue ? etatFacture(factureRetenue) : e.projetPaye && totalRetHT > 0 ? "paye" : "a_facturer",
    },
  };
}

/**
 * Avenants acceptés (dans l'ordre) : compris dans le dernier versement ou à part. PURE (testée).
 * - un avenant qui a SA facture est à part ;
 * - dernier versement pas encore facturé : les autres y sont compris (comportement d'avant) ;
 * - dernier versement facturé : ceux que son sous-total couvre (au-delà de la base du versement) y restent, les suivants
 *   deviennent à part (acceptés après la facture). Sous-total inconnu : tous compris (jamais facturés deux fois).
 */
export function repartirAvenants(avenants: AvenantEntree[], dernier: { baseHT: number; facture: FactureVersement | null; etat: EtatVersement }): LigneAvenant[] {
  const marge = dernier.facture ? (dernier.facture.sousTotal == null ? Infinity : r2(dernier.facture.sousTotal - dernier.baseHT)) : Infinity;
  let couvert = 0;
  return avenants.map((a) => {
    const montantTTC = ttcDe(a.montantHT);
    if (a.facture) return { ...a, montantTTC, mode: "a_part" as const, etat: etatFacture(a.facture) };
    if (couvert + a.montantHT <= marge + 0.005) {
      couvert = r2(couvert + a.montantHT);
      return { ...a, montantTTC, mode: "dernier" as const, etat: dernier.etat };
    }
    return { ...a, montantTTC, mode: "a_part" as const, etat: "a_facturer" as const };
  });
}

/** Facturé / encaissé / reste de l'échéancier. PURE (testée). */
export function resumeEncaissement(lignes: { montantTTC: number; facture: FactureVersement | null; payeSansFacture?: boolean }[]): ResumeEncaissement {
  let total = 0, facture = 0, encaisse = 0, hors = 0;
  for (const l of lignes) {
    total += l.montantTTC;
    if (l.facture) {
      facture += l.facture.total;
      encaisse += l.facture.encaisse ?? (l.facture.statut === "PAYEE" ? l.facture.total : 0);
    } else if (l.payeSansFacture) hors += l.montantTTC;
  }
  const reste = Math.max(0, r2(total - encaisse - hors));
  return { total: r2(total), facture: r2(facture), encaisse: r2(encaisse), horsComptabilite: r2(hors), reste, paye: total > 0 && reste <= 0.004 };
}

/** Pourcentages des modalités du brouillon (jamais inventés : null si absents). */
export function pourcentagesDe(aiDraft: unknown): number[] | null {
  const d = (aiDraft as { draft?: { acomptePct?: unknown; versements?: unknown } } | null)?.draft;
  if (!d) return null;
  if (versementsValides(d.versements)) return d.versements;
  const a = Number(d.acomptePct);
  return Number.isFinite(a) && a > 0 && a < 100 ? [Math.round(a), 100 - Math.round(a)] : null;
}

const versFacture = (f: { id: string; numero: string; statut: string; total: Prisma.Decimal; sousTotal?: Prisma.Decimal; payments?: { montant: Prisma.Decimal }[] }): FactureVersement => ({
  id: f.id,
  numero: f.numero,
  statut: f.statut,
  total: Number(f.total),
  ...(f.sousTotal != null ? { sousTotal: Number(f.sousTotal) } : {}),
  ...(f.payments ? { encaisse: r2(f.payments.reduce((s, p) => s + Number(p.montant), 0)) } : {}),
});

/** Plan des versements du projet ; null = aucune soumission acceptée. Lecture par prismaOrg() (entreprise active). */
export async function planVersements(projectId: string): Promise<PlanVersements | null> {
  const { db } = await prismaOrg();
  const [p, ps, signees] = await Promise.all([
    db.project.findUnique({ where: { id: projectId }, select: { id: true, dateDebut: true, dateFin: true, paye: true, retenuePct: true } }),
    db.projectStart.findUnique({ where: { projectId }, select: { quoteId: true, dateSignature: true, dateDebutPrevue: true, dateFinPrevue: true, acompteRecuLe: true } }),
    // Toutes les soumissions acceptées du projet, celle du plan de démarrage d'abord.
    soumissionsSigneesProjet(db, projectId),
  ]);
  if (!p || !signees.length) return null;
  const ids = signees.map((q) => q.id);
  const [avenants, factures] = await Promise.all([
    db.changeOrder.findMany({ where: { projectId, status: "ACCEPTE" }, select: { id: true, numero: true, description: true, montant: true }, orderBy: { createdAt: "asc" } }),
    db.invoice.findMany({
      where: { OR: [{ projectId }, { quoteId: { in: ids } }, { versementQuoteId: { in: ids } }], statut: { not: "ANNULEE" } },
      select: {
        id: true, numero: true, statut: true, total: true, sousTotal: true, notes: true, quoteId: true, versementQuoteId: true, versementRang: true, changeOrderId: true, createdAt: true,
        lignes: { select: { description: true } },
        payments: { select: { montant: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const retenuePct = Number(p.retenuePct);
  const facturesAvenants = new Map<string, FactureVersement>();
  for (const f of factures) if (f.changeOrderId && !facturesAvenants.has(f.changeOrderId)) facturesAvenants.set(f.changeOrderId, versFacture(f));
  const j = (d: Date | null | undefined) => (d ? versJour(d) : null);
  const resumes: ResumeSoumissionVersements[] = [];
  const versements: Versement[] = [];
  const retenues: PlanVersements["retenues"] = [];
  let lignesAvenants: LigneAvenant[] = [];
  let avenantsPlan: PlanVersements["avenants"] = { nombre: 0, montantHT: 0 };
  signees.forEach((quote, k) => {
    const parRang = new Map<number, FactureVersement>();
    let factureComplete: FactureVersement | null = null;
    for (const f of factures) {
      if (f.changeOrderId) continue;
      if (f.quoteId === quote.id) { factureComplete = versFacture(f); continue; }
      let rang: number | null;
      // Lien par champs d'abord (L6-07) ; le texte seulement pour les factures préparées avant.
      if (f.versementQuoteId) rang = f.versementQuoteId === quote.id ? f.versementRang : null;
      else {
        const textes = [f.notes, ...f.lignes.map((l) => l.description)];
        rang = rangDeFacture(textes, quote.numero) ?? (estLiberationRetenue(textes, quote.numero) ? RANG_RETENUE : null);
      }
      if (rang != null && !parRang.has(rang)) parRang.set(rang, versFacture(f));
    }
    const entree: EntreeVersements = {
      pourcentages: pourcentagesDe(quote.aiDraft),
      soumission: { sousTotal: quote.sousTotal, total: quote.total },
      avenantsHT: [],
      dates: {
        signature: quote.signedAt ? jourQuebec(quote.signedAt) : k === 0 ? j(ps?.dateSignature) : null,
        debut: j(p.dateDebut) ?? j(ps?.dateDebutPrevue),
        fin: j(p.dateFin) ?? j(ps?.dateFinPrevue),
      },
      factures: parRang,
      // Le dépôt marqué reçu au démarrage est celui de la soumission du plan.
      depotRecu: k === 0 && !!ps?.acompteRecuLe,
      projetPaye: p.paye,
      retenuePct,
    };
    let calc = calculerVersements(entree);
    // Avenants au dernier versement de la PREMIÈRE soumission (celle du plan), sauf ceux facturés à part.
    if (k === 0 && avenants.length) {
      const dernier = calc.versements[calc.versements.length - 1];
      lignesAvenants = repartirAvenants(
        avenants.map((a) => ({ id: a.id, numero: a.numero, description: a.description, montantHT: Number(a.montant), facture: facturesAvenants.get(a.id) ?? null })),
        { baseHT: dernier.aFacturerHT, facture: dernier.facture, etat: dernier.etat },
      );
      calc = calculerVersements({ ...entree, avenantsHT: lignesAvenants.filter((a) => a.mode === "dernier").map((a) => a.montantHT) });
    }
    if (k === 0) avenantsPlan = calc.avenants;
    resumes.push({ quoteId: quote.id, numero: quote.numero, modalitesConnues: calc.modalitesConnues, pourcentages: calc.pourcentages, totalTTC: calc.totalTTC, totalHT: calc.totalHT, factureComplete });
    retenues.push({ ...calc.retenue, quoteId: quote.id, numero: quote.numero });
    const decalage = versements.length;
    for (const v of calc.versements) versements.push({ ...v, rang: decalage + v.rang, rangSoumission: v.rang, quoteId: quote.id, numero: quote.numero });
  });
  const premiere = resumes[0];
  const aPart = lignesAvenants.filter((a) => a.mode === "a_part");
  // Encaissement : une soumission facturée en entier compte pour sa facture, pas pour ses versements.
  type LigneEnc = Parameters<typeof resumeEncaissement>[0][number];
  const lignesEncaissement = resumes.flatMap((r): LigneEnc[] => {
    if (r.factureComplete) return [{ montantTTC: r.totalTTC, facture: r.factureComplete }];
    const ret = retenues.find((x) => x.quoteId === r.quoteId)!;
    return [
      ...versements.filter((v) => v.quoteId === r.quoteId).map((v) => ({ montantTTC: v.aFacturerTTC, facture: v.facture, payeSansFacture: v.payeSansFacture })),
      ...(ret.ht > 0 ? [{ montantTTC: ret.ttc, facture: ret.facture, payeSansFacture: !ret.facture && p.paye }] : []),
    ];
  });
  for (const a of aPart) lignesEncaissement.push({ montantTTC: a.montantTTC, facture: a.facture, payeSansFacture: !a.facture && p.paye });
  return {
    projectId,
    quoteId: premiere.quoteId,
    numero: premiere.numero,
    soumissions: resumes,
    modalitesConnues: premiere.modalitesConnues,
    pourcentages: premiere.pourcentages,
    totalTTC: sommeAuCent([...resumes.map((r) => r.totalTTC), ...aPart.map((a) => a.montantTTC)]),
    totalHT: sommeAuCent([...resumes.map((r) => r.totalHT), ...aPart.map((a) => a.montantHT)]),
    avenants: avenantsPlan,
    lignesAvenants,
    retenuePct,
    retenues,
    encaissement: resumeEncaissement(lignesEncaissement),
    factureComplete: premiere.factureComplete,
    versements,
  };
}

export type ResultatPreparation = { ok: true; id: string; numero: string; existante: boolean } | { ok: false; error: string };

type DbOrg = Awaited<ReturnType<typeof prismaOrg>>["db"];
const argentTexte = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;

/** Compte de produit et code de taxes : même choix que « facturer le devis » (comptabilite.creerFactureDepuisDevis). */
async function compteEtTaxe(db: DbOrg) {
  const [comptes, taxCode] = await Promise.all([
    db.account.findMany({ where: { actif: true, type: "PRODUITS" }, orderBy: { numero: "asc" }, select: { id: true, numero: true, nom: true } }),
    db.taxCode.findFirst({ where: { actif: true, tauxTps: { gt: 0 }, tauxTvq: { gt: 0 } }, orderBy: { code: "asc" } }),
  ]);
  const compteId = (comptes.find((c) => /vente|revenu|produit/i.test(c.nom)) ?? comptes.find((c) => c.numero.startsWith("4")) ?? comptes[0])?.id;
  return { compteId, taxCode };
}

/**
 * Facture client en BROUILLON d'une ligne de l'échéancier (une ligne, compte de produit et taxes habituels, rattachée au
 * projet, liée par champs). Rien n'est comptabilisé ni envoyé. À appeler DANS la transaction, après le verrou.
 */
async function creerBrouillon(
  tx: Prisma.TransactionClient,
  orgId: string,
  d: {
    clientId: string; projectId: string; ref: string; notes: string; montantHT: number; userId: string | null;
    compteId: string; taxCode: { id: string; tauxTps: Prisma.Decimal; tauxTvq: Prisma.Decimal } | null;
    liens: { versementQuoteId?: string; versementRang?: number; changeOrderId?: string };
  },
): Promise<ResultatPreparation> {
  const montant = montantLigne(1, d.montantHT);
  const totaux = computeTotaux([{ montant, tauxTps: d.taxCode?.tauxTps ?? 0, tauxTvq: d.taxCode?.tauxTvq ?? 0 }]);
  const seq = await nextSequence(tx, "invoice", orgId);
  const inv = await tx.invoice.create({
    data: {
      organizationId: orgId,
      numero: `FAC-${String(seq).padStart(6, "0")}`,
      date: jourComptable(), // jour de Québec (pas l'instant UTC du défaut de la base)
      clientId: d.clientId,
      projectId: d.projectId,
      statut: "BROUILLON",
      notes: d.notes,
      ...d.liens,
      sousTotal: totaux.sousTotal, tps: totaux.tps, tvq: totaux.tvq, total: totaux.total,
      createdById: d.userId,
      lignes: { create: [{ organizationId: orgId, description: d.ref, quantite: new Prisma.Decimal(1), prixUnitaire: montant, montant, compteProduitId: d.compteId, taxCodeId: d.taxCode?.id ?? null, projectId: d.projectId, ordre: 0 }] },
    },
    select: { id: true, numero: true },
  });
  return { ok: true, id: inv.id, numero: inv.numero, existante: false };
}

/**
 * Crée (ou retrouve) la facture client en BROUILLON du versement `rang` : une ligne « Versement r de n (p %) — soumission
 * SOU-… » au montant HT du versement moins sa retenue, compte de produit et taxes comme « facturer le devis ». Rien n'est
 * comptabilisé ni envoyé. Idempotent : verrou transactionnel par versement, puis recherche de la facture existante.
 */
export async function preparerFactureVersement(projectId: string, rang: number, userId: string | null): Promise<ResultatPreparation> {
  const { db, orgId } = await prismaOrg();
  const plan = await planVersements(projectId);
  if (!plan) return { ok: false, error: "Aucune soumission acceptée sur ce projet : rien à facturer par versements." };
  const v = plan.versements.find((x) => x.rang === Number(rang));
  if (!v) return { ok: false, error: `Versement ${rang} inconnu (ce projet en a ${plan.versements.length}).` };
  const complete = plan.soumissions.find((x) => x.quoteId === v.quoteId)?.factureComplete;
  if (complete) return { ok: false, error: `La soumission ${v.numero} est déjà facturée en entier (${complete.numero}).` };
  if (v.facture) return { ok: true, id: v.facture.id, numero: v.facture.numero, existante: true };
  if (v.aFacturerHT <= 0) return { ok: false, error: "Montant du versement nul : rien à facturer." };
  const projet = await db.project.findUnique({ where: { id: projectId }, select: { clientId: true } });
  if (!projet) return { ok: false, error: "Projet introuvable." };
  const { compteId, taxCode } = await compteEtTaxe(db);
  if (!compteId) return { ok: false, error: "Aucun compte de produit au plan comptable." };

  const ref = refVersement(v.rangSoumission, v.sur, v.pourcentage, v.numero);
  const notes = v.retenueHT > 0
    ? `${ref}. Retenue de garantie (${String(plan.retenuePct).replace(".", ",")} %) : ${argentTexte(v.retenueHT)} avant taxes, facturée à la réception des travaux.`
    : `${ref}.`;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`versement:${orgId}:${v.quoteId}:${v.rangSoumission}`}))`;
    // Deux clics en même temps : le second attend le verrou puis retrouve la facture du premier.
    const deja = await tx.invoice.findMany({
      where: { projectId, statut: { not: "ANNULEE" }, changeOrderId: null },
      select: { id: true, numero: true, notes: true, versementQuoteId: true, versementRang: true, lignes: { select: { description: true } } },
    });
    const trouvee = deja.find((f) => (f.versementQuoteId
      ? f.versementQuoteId === v.quoteId && f.versementRang === v.rangSoumission
      : rangDeFacture([f.notes, ...f.lignes.map((l) => l.description)], v.numero) === v.rangSoumission));
    if (trouvee) return { ok: true as const, id: trouvee.id, numero: trouvee.numero, existante: true };
    return creerBrouillon(tx, orgId, {
      clientId: projet.clientId, projectId, ref, notes, montantHT: v.aFacturerHT, userId, compteId, taxCode,
      liens: { versementQuoteId: v.quoteId, versementRang: v.rangSoumission },
    });
  });
}

/**
 * L6-07 — facture BROUILLON d'un avenant ACCEPTÉ facturé à part (il sort alors du dernier versement). Refusée si l'avenant
 * est déjà compris dans la facture du dernier versement. Idempotent (verrou par avenant). Rien n'est comptabilisé ni envoyé.
 */
export async function preparerFactureAvenant(projectId: string, changeOrderId: string, userId: string | null): Promise<ResultatPreparation> {
  const { db, orgId } = await prismaOrg();
  const plan = await planVersements(projectId);
  if (!plan) return { ok: false, error: "Aucune soumission acceptée sur ce projet." };
  const a = plan.lignesAvenants.find((x) => x.id === String(changeOrderId));
  if (!a) return { ok: false, error: "Avenant introuvable ou pas encore accepté sur ce projet." };
  if (a.facture) return { ok: true, id: a.facture.id, numero: a.facture.numero, existante: true };
  const dernier = plan.versements.find((v) => v.quoteId === plan.quoteId && v.rangSoumission === v.sur);
  if (a.mode === "dernier" && dernier?.facture) return { ok: false, error: `L'avenant ${a.numero} est déjà compris dans la facture du dernier versement (${dernier.facture.numero}).` };
  if (a.montantHT <= 0) return { ok: false, error: `L'avenant ${a.numero} est à 0 $ ou en crédit : il reste compris dans le dernier versement.` };
  const projet = await db.project.findUnique({ where: { id: projectId }, select: { clientId: true } });
  if (!projet) return { ok: false, error: "Projet introuvable." };
  const { compteId, taxCode } = await compteEtTaxe(db);
  if (!compteId) return { ok: false, error: "Aucun compte de produit au plan comptable." };
  const ref = `Avenant ${a.numero} — ${a.description}`.slice(0, 300);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`avenant:${orgId}:${a.id}`}))`;
    const deja = await tx.invoice.findFirst({ where: { changeOrderId: a.id, statut: { not: "ANNULEE" } }, select: { id: true, numero: true } });
    if (deja) return { ok: true as const, id: deja.id, numero: deja.numero, existante: true };
    return creerBrouillon(tx, orgId, { clientId: projet.clientId, projectId, ref, notes: `${ref}.`, montantHT: a.montantHT, userId, compteId, taxCode, liens: { changeOrderId: a.id } });
  });
}

/**
 * L6-07 — facture BROUILLON de libération de la retenue de garantie d'une soumission (défaut : celle du plan), à la
 * réception des travaux : refusée tant qu'un de ses versements n'est pas facturé. Idempotent. Rien n'est comptabilisé.
 */
export async function preparerFactureRetenue(projectId: string, quoteId: string | null, userId: string | null): Promise<ResultatPreparation> {
  const { db, orgId } = await prismaOrg();
  const plan = await planVersements(projectId);
  if (!plan) return { ok: false, error: "Aucune soumission acceptée sur ce projet." };
  const r = plan.retenues.find((x) => x.quoteId === (quoteId || plan.quoteId));
  if (!r) return { ok: false, error: "Soumission inconnue sur ce projet." };
  if (r.facture) return { ok: true, id: r.facture.id, numero: r.facture.numero, existante: true };
  if (r.ht <= 0) return { ok: false, error: "Aucune retenue de garantie sur cette soumission (retenue à 0 %)." };
  const manquants = plan.versements.filter((v) => v.quoteId === r.quoteId && !v.facture && !v.payeSansFacture);
  if (manquants.length) return { ok: false, error: `La retenue se facture à la réception, après tous les versements. Reste à facturer : ${manquants.map((v) => `${v.rang}. ${v.libelle}`).join(", ")}.` };
  const projet = await db.project.findUnique({ where: { id: projectId }, select: { clientId: true } });
  if (!projet) return { ok: false, error: "Projet introuvable." };
  const { compteId, taxCode } = await compteEtTaxe(db);
  if (!compteId) return { ok: false, error: "Aucun compte de produit au plan comptable." };
  const ref = refRetenue(r.pct, r.numero);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`retenue:${orgId}:${r.quoteId}`}))`;
    const deja = await tx.invoice.findMany({
      where: { projectId, statut: { not: "ANNULEE" }, changeOrderId: null },
      select: { id: true, numero: true, notes: true, versementQuoteId: true, versementRang: true, lignes: { select: { description: true } } },
    });
    const trouvee = deja.find((f) => (f.versementQuoteId
      ? f.versementQuoteId === r.quoteId && f.versementRang === RANG_RETENUE
      : estLiberationRetenue([f.notes, ...f.lignes.map((l) => l.description)], r.numero)));
    if (trouvee) return { ok: true as const, id: trouvee.id, numero: trouvee.numero, existante: true };
    return creerBrouillon(tx, orgId, {
      clientId: projet.clientId, projectId, ref, notes: `${ref}.`, montantHT: r.ht, userId, compteId, taxCode,
      liens: { versementQuoteId: r.quoteId, versementRang: RANG_RETENUE },
    });
  });
}

/** Bornes de la retenue de garantie (%). */
export const RETENUE_MAX = 20;

/**
 * L6-07 — retenue de garantie du projet (0 à 20 %, 2 décimales). Figée dès qu'une facture de versement ou de retenue
 * existe (annuler la facture d'abord) : les montants déjà facturés ne bougent jamais.
 */
export async function modifierRetenueProjet(projectId: string, pct: number): Promise<{ ok: true; avant: number; retenuePct: number } | { ok: false; error: string }> {
  const n = Number(pct);
  if (!Number.isFinite(n) || n < 0 || n > RETENUE_MAX) return { ok: false, error: `Retenue de garantie entre 0 et ${RETENUE_MAX} %.` };
  const valeur = r2(n);
  const { db } = await prismaOrg();
  const projet = await db.project.findUnique({ where: { id: projectId }, select: { retenuePct: true } });
  if (!projet) return { ok: false, error: "Projet introuvable." };
  const plan = await planVersements(projectId);
  const emises = plan ? [...plan.versements.map((v) => v.facture), ...plan.retenues.map((r) => r.facture)].filter((f): f is FactureVersement => !!f) : [];
  if (emises.length && valeur !== Number(projet.retenuePct)) {
    return { ok: false, error: `Retenue figée : l'échéancier a déjà des factures (${emises.map((f) => f.numero).join(", ")}). Annule-les d'abord pour la changer.` };
  }
  await db.project.update({ where: { id: projectId }, data: { retenuePct: valeur } });
  return { ok: true, avant: Number(projet.retenuePct), retenuePct: valeur };
}

/** Lecture des factures d'un projet (client enveloppé par organisation : prismaOrg, prismaPourOrg ou tx). */
type DbFactures = { invoice: Pick<Prisma.TransactionClient["invoice"], "findMany"> };

/**
 * L2B-18 — factures de VERSEMENT non annulées d'une soumission (référence « — soumission SOU-… » dans les notes ou une
 * ligne ; elles n'ont pas de `quoteId`), libération de la retenue comprise (L6-07). Une soumission qui en a ne se facture
 * plus « à 100 % » (double facturation).
 */
export async function facturesVersementSoumission(db: DbFactures, quote: { numero: string; projectId: string | null }): Promise<FactureVersement[]> {
  if (!quote.projectId) return [];
  const factures = await db.invoice.findMany({
    where: { projectId: quote.projectId, quoteId: null, statut: { not: "ANNULEE" } },
    select: { id: true, numero: true, statut: true, total: true, notes: true, lignes: { select: { description: true } } },
  });
  return factures
    .filter((f) => estFactureDeSoumission([f.notes, ...f.lignes.map((l) => l.description)], quote.numero))
    .map(versFacture);
}

/** L2B-18 — reste à facturer d'une soumission acceptée : total − factures de versement non annulées (jamais négatif). */
export function resteAFacturer(totalSoumission: number, facturesVersement: { total: number }[]): number {
  return Math.max(0, r2(totalSoumission - facturesVersement.reduce((s, f) => s + f.total, 0)));
}
