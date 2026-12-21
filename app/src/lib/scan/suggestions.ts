/**
 * Scanner de factures — suggestions recalculées à l'affichage d'un reçu lu (jamais stockées : elles dépendent du relevé
 * et des droits du lecteur) : fournisseur reconnu, doublons, transactions du relevé, compte « Payé par », projets.
 *
 * Banque privée (plan 20) : RIEN du relevé (bankTransaction / bankAccount) n'est lu si `accesBanque` est faux. L'appelant
 * le calcule par `accesBanqueCourant()` (lib/finances-privees/verrou.ts) pour l'utilisateur qui regarde.
 * `db` = client de l'organisation (prismaPourOrg / prismaOrg / tx enveloppé).
 */
import type { Prisma } from "@prisma/client";
import { decalerJour, midiUtc } from "@/lib/fuseau-quebec";
import { scorer } from "@/lib/banque/rapprochement";
import { chercherDoublons } from "./doublons";
import { normaliserNomFournisseur, trouverFournisseur } from "./fournisseur";
import type { LectureRecu, ProjetSuggere, SuggestionsRecu, TransactionBanqueCandidate } from "./types";

type Db = Prisma.TransactionClient;

/** Fenêtre du relevé autour de la date du reçu : la banque inscrit l'achat le jour même ou quelques jours après. */
export const JOURS_RELEVE_AVANT = 2;
export const JOURS_RELEVE_APRES = 7;
const MAX_PROJETS = 3;
const STATUTS_ACTIFS = ["PLANIFIE", "EN_COURS", "EN_PAUSE"] as const;

/** Transactions du relevé qui peuvent être ce reçu : sortie de −total, À CLASSER ou PROPOSE, date J−2 à J+7. */
async function transactionsCandidates(db: Db, l: LectureRecu): Promise<TransactionBanqueCandidate[]> {
  if (l.total == null || !(l.total > 0) || !l.date) return [];
  const txs = await db.bankTransaction.findMany({
    where: {
      statut: { in: ["A_CLASSER", "PROPOSE"] },
      montant: (-l.total).toFixed(2),
      date: {
        gte: new Date(`${decalerJour(l.date, -JOURS_RELEVE_AVANT)}T00:00:00.000Z`),
        lte: new Date(`${decalerJour(l.date, JOURS_RELEVE_APRES)}T23:59:59.999Z`),
      },
    },
    select: {
      id: true, date: true, description: true, montant: true, contrepartie: true,
      bankAccount: { select: { accountId: true, account: { select: { nom: true } } } },
    },
    take: 10,
  });
  const dateRecu = midiUtc(l.date);
  const notes = txs
    .map((t) => ({ t, score: scorer({ date: t.date, contrepartie: t.contrepartie ?? t.description }, { date: dateRecu, nom: l.fournisseur }) }))
    .sort((a, b) => b.score - a.score);
  return notes.map(({ t }) => ({
    transactionId: t.id,
    date: t.date.toISOString().slice(0, 10),
    description: t.description,
    montant: Number(t.montant),
    compteBanqueId: t.bankAccount.accountId,
    compteNom: t.bankAccount.account.nom,
    unique: notes.length === 1,
  }));
}

/** Compte « Payé par » déjà utilisé pour la même carte (4 derniers chiffres lus sur des reçus passés). */
async function compteDeCarte(db: Db, carteFin: string | null): Promise<string | null> {
  const fin = (carteFin ?? "").replace(/\D/g, "").slice(-4);
  if (fin.length !== 4) return null;
  const d = await db.expense.findFirst({
    where: { scanDonnees: { path: ["carteFin"], equals: fin } },
    orderBy: { date: "desc" },
    select: { compteBanqueId: true },
  });
  return d?.compteBanqueId ?? null;
}

const mots = (s: string | null | undefined) => normaliserNomFournisseur(s ?? "").split(" ").filter((m) => m.length >= 3);

/**
 * Projet dont l'adresse, le nom ou le client se retrouve dans le chantier lu sur la facture (PUR).
 * Adresse : numéro civique ET un mot de la rue ; nom : au moins 60 % de ses mots ; client : tous les mots de son nom.
 */
export function rapprocherChantier(
  texte: string | null | undefined,
  projets: { id: string; name: string; address: string | null; city: string | null; client: { name: string } | null }[],
): ProjetSuggere[] {
  const lu = normaliserNomFournisseur(texte ?? "");
  if (!lu) return [];
  const motsLus = new Set(lu.split(" "));
  const nombresLus = new Set((texte ?? "").match(/\d+/g) ?? []);
  const out: ProjetSuggere[] = [];
  for (const p of projets) {
    const civique = (p.address ?? "").match(/^\s*(\d+)/)?.[1];
    const rue = mots((p.address ?? "").replace(/^\s*\d+/, ""));
    if (civique && nombresLus.has(civique) && rue.some((m) => motsLus.has(m))) {
      out.push({ projectId: p.id, nom: p.name, raison: "adresse du chantier inscrite sur la facture" });
      continue;
    }
    const nom = mots(p.name);
    if (nom.length > 0 && nom.filter((m) => motsLus.has(m)).length / nom.length >= 0.6) {
      out.push({ projectId: p.id, nom: p.name, raison: "nom du chantier inscrit sur la facture" });
      continue;
    }
    const client = mots(p.client?.name);
    if (client.length >= 2 && client.every((m) => motsLus.has(m))) {
      out.push({ projectId: p.id, nom: p.name, raison: "nom du client inscrit sur la facture" });
    }
  }
  return out;
}

async function projetsProposes(db: Db, l: LectureRecu, projetIndiqueId: string | null | undefined, projetHabituelId: string | null): Promise<ProjetSuggere[]> {
  const projets = await db.project.findMany({
    where: { status: { in: [...STATUTS_ACTIFS] }, archivedAt: null },
    select: { id: true, name: true, address: true, city: true, client: { select: { name: true } } },
    take: 500,
  });
  const parId = new Map(projets.map((p) => [p.id, p]));
  const out: ProjetSuggere[] = [];
  const ajouter = (p: ProjetSuggere) => {
    if (out.length < MAX_PROJETS && !out.some((x) => x.projectId === p.projectId)) out.push(p);
  };
  if (projetIndiqueId) {
    const p = parId.get(projetIndiqueId) ?? (await db.project.findFirst({ where: { id: projetIndiqueId }, select: { id: true, name: true } }));
    if (p) ajouter({ projectId: p.id, nom: p.name, raison: "chantier indiqué par l'employé au dépôt" });
  }
  const texte = [l.chantierIndique, l.bonCommande].filter(Boolean).join(" ");
  for (const p of rapprocherChantier(texte, projets)) ajouter(p);
  if (projetHabituelId) {
    const p = parId.get(projetHabituelId);
    if (p) ajouter({ projectId: p.id, nom: p.name, raison: "projet habituel de ce fournisseur" });
  }
  return out;
}

export async function suggestionsPour(
  db: Db,
  lecture: LectureRecu,
  o: { accesBanque: boolean; projetIndiqueId?: string | null; recuScanId?: string | null },
): Promise<SuggestionsRecu> {
  const fournisseur = await trouverFournisseur(db, lecture.fournisseur);
  // Requêtes l'une après l'autre : `db` peut être une transaction interactive (pas de requêtes parallèles).
  const doublons = await chercherDoublons(db, {
    fournisseur: lecture.fournisseur,
    vendorId: fournisseur?.vendorId ?? null,
    date: lecture.date,
    total: lecture.total,
    numeroPiece: lecture.numeroPiece,
    saufRecuScanId: o.recuScanId ?? null,
  });
  const transactions = o.accesBanque ? await transactionsCandidates(db, lecture) : [];
  const compteCarte = await compteDeCarte(db, lecture.carteFin);
  const projets = await projetsProposes(db, lecture, o.projetIndiqueId, fournisseur?.projetHabituelId ?? null);
  const unique = transactions.find((t) => t.unique);
  const compteBanqueId = unique?.compteBanqueId ?? compteCarte ?? fournisseur?.compteBanqueHabituelId ?? null;
  return { fournisseur, doublons, transactions, compteBanqueId, projets };
}
