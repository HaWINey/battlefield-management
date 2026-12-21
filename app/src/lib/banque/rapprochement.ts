/**
 * Plan 20 étape 3 — rapprochement : relier chaque transaction du relevé à la dépense ou au paiement DÉJÀ saisi
 * dans le CRM, pour qu'un même mouvement d'argent ne soit jamais compté deux fois.
 *
 * Règles :
 *  - le montant doit être EXACTEMENT le même (au cent) et le compte de paiement celui de ce compte bancaire ;
 *  - la date du CRM doit tomber dans la fenêtre [relevé − 10 jours ; relevé + 3 jours] (la banque inscrit un achat
 *    quelques jours après le reçu) ;
 *  - une dépense / un paiement ne se relie qu'à UNE transaction (index unique en base) ;
 *  - correspondance unique et nette → liée d'office (lienAuto, réversible) ; plusieurs candidats → PROPOSE,
 *    c'est l'humain qui choisit ; aucun → À CLASSER.
 * Aucune écriture comptable n'est créée ni modifiée ici.
 */
import type { Prisma } from "@prisma/client";
import { cataloguer, ressemblance } from "./cataloguer";
import { htDepuisTtc } from "./taxes";

type Db = Prisma.TransactionClient;

export const JOURS_AVANT = 10;
export const JOURS_APRES = 3;
/** Score minimal et avance sur le 2e candidat pour lier sans demander. */
export const SEUIL_AUTO = 75;
export const AVANCE_AUTO = 15;

export type TypeLien = "EXPENSE" | "PAYMENT";

export interface Candidat {
  type: TypeLien;
  id: string;
  numero: string;
  date: Date;
  /** Fournisseur, client ou note : sert à départager. */
  nom: string | null;
  score: number;
}

const JOUR_MS = 86_400_000;

/** Score 0..100 d'un candidat au MÊME montant : proximité de date (0..25) + ressemblance du nom (0..15) + base 60. */
export function scorer(tx: { date: Date; contrepartie: string | null }, c: { date: Date; nom: string | null }): number {
  const ecart = Math.abs(tx.date.getTime() - c.date.getTime()) / JOUR_MS;
  const proximite = Math.max(0, 25 * (1 - ecart / JOURS_AVANT));
  const nom = 15 * ressemblance(tx.contrepartie, c.nom);
  return Math.round(60 + proximite + nom);
}

export type Decision = { action: "LIER" | "PROPOSER"; candidat: Candidat } | { action: "RIEN" };

/** Décision pure à partir des candidats (déjà au bon montant, dans la fenêtre, non liés ailleurs). */
export function decider(candidats: Candidat[]): Decision {
  if (candidats.length === 0) return { action: "RIEN" };
  const tries = [...candidats].sort((a, b) => b.score - a.score);
  const [premier, second] = tries;
  const net = !second || premier.score - second.score >= AVANCE_AUTO;
  if (premier.score >= SEUIL_AUTO && net) return { action: "LIER", candidat: premier };
  return { action: "PROPOSER", candidat: premier };
}

interface TxPourCandidats {
  id: string;
  date: Date;
  montant: Prisma.Decimal | number;
  contrepartie: string | null;
}

/** Candidats du CRM pour une transaction : même montant, même compte de paiement, fenêtre de dates, pas déjà liés. */
export async function candidatsPour(db: Db, tx: TxPourCandidats, compteGlId: string): Promise<Candidat[]> {
  const montant = Number(tx.montant);
  if (!montant) return [];
  const abs = Math.abs(montant).toFixed(2);
  const fenetre = { gte: new Date(tx.date.getTime() - JOURS_AVANT * JOUR_MS), lte: new Date(tx.date.getTime() + JOURS_APRES * JOUR_MS) };
  const dejaLies = await db.bankTransaction.findMany({ where: { lienId: { not: null }, statut: "LIE", id: { not: tx.id } }, select: { lienType: true, lienId: true } });
  const pris = new Set(dejaLies.map((l) => `${l.lienType}:${l.lienId}`));
  const out: Candidat[] = [];

  if (montant < 0) {
    const depenses = await db.expense.findMany({
      where: { total: abs, compteBanqueId: compteGlId, date: fenetre },
      select: { id: true, numero: true, date: true, note: true, vendor: { select: { nom: true } } },
      take: 20,
    });
    for (const d of depenses) out.push({ type: "EXPENSE", id: d.id, numero: d.numero, date: d.date, nom: d.vendor?.nom ?? d.note ?? null, score: 0 });
  }
  const paiements = await db.payment.findMany({
    where: { montant: abs, compteBanqueId: compteGlId, date: fenetre, sens: montant < 0 ? "EMIS" : "RECU" },
    select: {
      id: true, numero: true, date: true, note: true,
      invoice: { select: { client: { select: { name: true } } } },
      bill: { select: { vendor: { select: { nom: true } } } },
    },
    take: 20,
  });
  for (const p of paiements) {
    const nom = p.bill?.vendor?.nom ?? p.invoice?.client?.name ?? p.note ?? null;
    out.push({ type: "PAYMENT", id: p.id, numero: p.numero, date: p.date, nom, score: 0 });
  }

  return out
    .filter((c) => !pris.has(`${c.type}:${c.id}`))
    .map((c) => ({ ...c, score: scorer({ date: tx.date, contrepartie: tx.contrepartie }, c) }))
    .sort((a, b) => b.score - a.score);
}

/** Écriture comptable de la dépense / du paiement (pour BankTransaction.journalEntryId). */
async function ecritureDe(db: Db, type: TypeLien, id: string): Promise<string | null> {
  const sourceTypes = type === "EXPENSE" ? (["DEPENSE", "DEPENSE_FIXE"] as const) : (["PAIEMENT_RECU", "PAIEMENT_EMIS"] as const);
  const e = await db.journalEntry.findFirst({
    where: { sourceType: { in: [...sourceTypes] }, sourceId: id, statut: "COMPTABILISE" },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  });
  return e?.id ?? null;
}

/** Pose le lien (LIE). Lève si la dépense / le paiement est déjà relié à une autre transaction (index unique). */
export async function lier(db: Db, txId: string, type: TypeLien, id: string, auto: boolean): Promise<void> {
  const journalEntryId = await ecritureDe(db, type, id);
  await db.bankTransaction.update({
    where: { id: txId },
    data: { statut: "LIE", lienType: type, lienId: id, lienAuto: auto, rapproche: true, journalEntryId },
  });
}

/** Transactions du relevé reliées à une dépense (une au plus : index unique). Identifiant et montant seulement. */
export async function relevesLiesADepense(db: Db, expenseId: string): Promise<{ id: string; montant: Prisma.Decimal }[]> {
  return db.bankTransaction.findMany({ where: { lienType: "EXPENSE", lienId: expenseId }, select: { id: true, montant: true } });
}

/** Le relevé relié à une dépense corrigée pointe vers sa NOUVELLE écriture (l'ancienne est contrepassée). */
export async function repointerReleves(db: Db, txIds: string[], journalEntryId: string): Promise<void> {
  for (const id of txIds) await db.bankTransaction.update({ where: { id }, data: { journalEntryId } });
}

export async function delier(db: Db, txId: string): Promise<void> {
  await db.bankTransaction.update({
    where: { id: txId },
    data: { statut: "A_CLASSER", lienType: null, lienId: null, lienAuto: false, rapproche: false, journalEntryId: null },
  });
}

/**
 * L2B-16 — refus de changer le total d'une dépense rapprochée d'un relevé : le total doit rester celui de la
 * transaction (au cent). Null = permis (pas de lien, ou même total).
 */
export function refusModifDepenseLiee(liees: { montant: Prisma.Decimal | number | string }[], nouveauTotal: Prisma.Decimal | number | string): string | null {
  const t = liees[0];
  if (!t) return null;
  const releve = Math.abs(Number(t.montant));
  if (Math.abs(releve - Math.abs(Number(nouveauTotal))) < 0.005) return null;
  return `Cette dépense est rapprochée d'un relevé de ${releve.toFixed(2).replace(".", ",")} $ : déliez-la d'abord (Banque → transaction → Délier).`;
}

/**
 * L2B-22 — HT, TPS et TVQ d'une sortie du relevé (TTC) dont le total retombe TOUJOURS sur le TTC au cent : le HT est
 * cherché par `htDepuisTtc`, la TPS arrondie, la TVQ absorbe l'écart (comme le classement automatique). Sans taxe : HT = TTC.
 */
export function montantsExactsDepuisTtc(ttc: number, tauxTps: number, tauxTvq: number): { ht: number; tps: number; tvq: number; total: number } {
  const c = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const total = c(ttc);
  if (!(tauxTps > 0) && !(tauxTvq > 0)) return { ht: total, tps: 0, tvq: 0, total };
  const ht = htDepuisTtc(total, tauxTps, tauxTvq).ht;
  const tps = c(ht * tauxTps);
  const tvq = c(total - ht - tps);
  return { ht, tps, tvq, total };
}

export interface BilanRapprochement {
  examinees: number;
  liees: number;
  proposees: number;
  aClasser: number;
}

/**
 * Catalogue puis rapproche toutes les transactions pas encore liées ni ignorées d'un compte bancaire.
 * Idempotent : relancé, il ne touche pas aux liens existants et réévalue seulement À CLASSER / PROPOSE.
 */
export async function rapprocherCompte(db: Db, bankAccountId: string): Promise<BilanRapprochement> {
  const ba = await db.bankAccount.findUniqueOrThrow({ where: { id: bankAccountId }, select: { accountId: true, account: { select: { type: true } } } });
  const carte = ba.account.type === "PASSIF"; // carte de crédit / marge : libellés de relevé de carte
  const txs = await db.bankTransaction.findMany({
    where: { bankAccountId, statut: { in: ["A_CLASSER", "PROPOSE"] } },
    orderBy: { date: "asc" },
  });
  const bilan: BilanRapprochement = { examinees: txs.length, liees: 0, proposees: 0, aClasser: 0 };
  for (const t of txs) {
    const cat = cataloguer(t.description, Number(t.montant), { carte });
    if (t.categorie !== cat.categorie || t.contrepartie !== cat.contrepartie) {
      await db.bankTransaction.update({ where: { id: t.id }, data: { categorie: cat.categorie, contrepartie: cat.contrepartie } });
    }
    const candidats = await candidatsPour(db, { id: t.id, date: t.date, montant: t.montant, contrepartie: cat.contrepartie }, ba.accountId);
    const d = decider(candidats);
    if (d.action === "LIER") {
      try {
        await lier(db, t.id, d.candidat.type, d.candidat.id, true);
        bilan.liees++;
        continue;
      } catch {
        // Pris entre-temps par une autre transaction (index unique) : on retombe sur une proposition.
      }
    }
    if (d.action !== "RIEN") {
      await db.bankTransaction.update({ where: { id: t.id }, data: { statut: "PROPOSE", lienType: null, lienId: null } });
      bilan.proposees++;
    } else {
      if (t.statut !== "A_CLASSER") await db.bankTransaction.update({ where: { id: t.id }, data: { statut: "A_CLASSER" } });
      bilan.aClasser++;
    }
  }
  return bilan;
}

/**
 * L2B-27 — comptes de PAIEMENT (formulaires de dépense, paiements, scanner, nouveau compte bancaire) : plus de liste de
 * numéros en dur (1000, 1010, 1050, 2050). Un compte actif est un compte de paiement s'il est relié à un compte bancaire,
 * de sous-type « Trésorerie », ou un passif de carte de crédit / marge (« carte », « marge » dans le nom).
 */
export function estComptePaiement(a: { id: string; type: string; sousType: string | null; nom: string }, relies: Set<string>): boolean {
  if (relies.has(a.id)) return true;
  if ((a.sousType ?? "").toLowerCase() === "trésorerie") return true;
  return a.type === "PASSIF" && /carte|marge/i.test(a.nom);
}

/** Comptes de paiement actifs de l'organisation du client reçu (prismaPourOrg / tx), triés par numéro. */
export async function comptesDePaiement(db: Db): Promise<{ id: string; numero: string; nom: string; type: string; sousType: string | null }[]> {
  const [comptes, banques] = await Promise.all([
    db.account.findMany({ where: { actif: true }, orderBy: { numero: "asc" }, select: { id: true, numero: true, nom: true, type: true, sousType: true } }),
    db.bankAccount.findMany({ select: { accountId: true } }),
  ]);
  const relies = new Set(banques.map((b) => b.accountId));
  return comptes.filter((a) => estComptePaiement(a, relies));
}
