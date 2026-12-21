/**
 * Scanner de factures — mémoire du fournisseur : reconnaître le fournisseur lu sur un reçu (nom exact, alias déjà vus,
 * nom proche) et ses habitudes tirées de ses 10 dernières dépenses (catégorie, compte « Payé par », projet).
 * `db` = client de l'organisation (prismaPourOrg / prismaOrg / tx enveloppé).
 */
import type { Prisma } from "@prisma/client";
import { EXPENSE_CATEGORIES } from "@/lib/receipt-ai";
import type { FournisseurSuggere } from "./types";

type Db = Prisma.TransactionClient;

/** Mots sans valeur pour reconnaître un commerce : forme juridique, succursale, magasin. */
const MOTS_VIDES = new Set([
  "inc", "incorporee", "incorporated", "ltee", "ltd", "limitee", "limited", "enr", "senc", "sec", "corp", "corporation", "cie",
  "succ", "succursale", "magasin", "store", "no", "num", "numero",
]);

/**
 * Nom comparable (PUR) : minuscules, sans accents ni ponctuation, sans forme juridique (« inc », « ltée »…) ni numéro de
 * succursale (« #7051 », « succ. 12 », nombres isolés). « Home Depot #7051 » → « home depot ».
 */
export function normaliserNomFournisseur(nom: string): string {
  return (nom ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " et ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((m) => m && !MOTS_VIDES.has(m) && !/^\d+$/.test(m))
    .join(" ");
}

/** Distance d'édition (Levenshtein), pour les noms proches. */
function distance(a: string, b: string): number {
  if (a === b) return 0;
  const prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prec[0];
    prec[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = prec[j];
      prec[j] = Math.min(prec[j] + 1, prec[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = t;
    }
  }
  return prec[b.length];
}

/** Ressemblance 0..1 de deux noms DÉJÀ normalisés (inclusion d'un nom dans l'autre, mots communs, fautes de frappe). PUR. */
export function procheNom(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const court = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  // « rona » dans « rona l entrepot » : même enseigne, nom plus long sur le reçu.
  if (court.length >= 4 && (` ${long} `).includes(` ${court} `)) return 0.9;
  const ma = new Set(a.split(" "));
  const mb = new Set(b.split(" "));
  const communs = [...ma].filter((m) => mb.has(m)).length;
  const jaccard = communs / new Set([...ma, ...mb]).size;
  const edition = 1 - distance(a, b) / Math.max(a.length, b.length);
  return Math.max(jaccard, edition);
}

/** Seuil de ressemblance d'un nom « proche ». */
export const SEUIL_PROCHE = 0.8;

/** Valeur qui représente au moins 60 % des valeurs non nulles (au moins 2 occurrences), sinon null. PUR. */
export function habitude<T extends string>(valeurs: (T | null | undefined)[]): T | null {
  const v = valeurs.filter((x): x is T => !!x);
  if (v.length < 2) return null;
  const n = new Map<T, number>();
  for (const x of v) n.set(x, (n.get(x) ?? 0) + 1);
  const [meilleur, compte] = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
  return compte >= 2 && compte / v.length >= 0.6 ? meilleur : null;
}

const STATUTS_ACTIFS = ["PLANIFIE", "EN_COURS", "EN_PAUSE"] as const;

/** Habitudes d'un fournisseur sur ses 10 dernières dépenses. Le projet n'est proposé que s'il est encore actif. */
export async function habitudesFournisseur(
  db: Db,
  vendorId: string,
): Promise<Pick<FournisseurSuggere, "categorieHabituelle" | "compteBanqueHabituelId" | "projetHabituelId">> {
  const dernieres = await db.expense.findMany({
    where: { vendorId },
    orderBy: { date: "desc" },
    take: 10,
    select: { compteBanqueId: true, projectId: true, compte: { select: { numero: true } } },
  });
  const numero = habitude(dernieres.map((d) => d.compte?.numero ?? null));
  const categorieHabituelle = numero ? EXPENSE_CATEGORIES.find((c) => c.numero === numero)?.label ?? null : null;
  const compteBanqueHabituelId = habitude(dernieres.map((d) => d.compteBanqueId));
  let projetHabituelId = habitude(dernieres.map((d) => d.projectId));
  if (projetHabituelId) {
    const actif = await db.project.findFirst({
      where: { id: projetHabituelId, status: { in: [...STATUTS_ACTIFS] }, archivedAt: null },
      select: { id: true },
    });
    if (!actif) projetHabituelId = null;
  }
  return { categorieHabituelle, compteBanqueHabituelId, projetHabituelId };
}

interface VendorLu {
  id: string;
  nom: string;
  alias: string[];
  actif: boolean;
}

/** Choix PUR du fournisseur : nom exact, puis alias, puis nom proche (actifs d'abord). */
export function choisirFournisseur(nomLu: string, vendors: VendorLu[]): { vendor: VendorLu; correspondance: "EXACT" | "ALIAS" | "PROCHE" } | null {
  const cible = normaliserNomFournisseur(nomLu);
  if (!cible) return null;
  const ordre = [...vendors].sort((a, b) => Number(b.actif) - Number(a.actif));
  const exact = ordre.find((v) => normaliserNomFournisseur(v.nom) === cible);
  if (exact) return { vendor: exact, correspondance: "EXACT" };
  const alias = ordre.find((v) => (v.alias ?? []).some((a) => normaliserNomFournisseur(a) === cible));
  if (alias) return { vendor: alias, correspondance: "ALIAS" };
  let meilleur: { vendor: VendorLu; score: number } | null = null;
  for (const v of ordre) {
    const noms = [v.nom, ...(v.alias ?? [])].map(normaliserNomFournisseur);
    const score = Math.max(...noms.map((n) => procheNom(cible, n)));
    if (score >= SEUIL_PROCHE && (!meilleur || score > meilleur.score)) meilleur = { vendor: v, score };
  }
  return meilleur ? { vendor: meilleur.vendor, correspondance: "PROCHE" } : null;
}

/** Fournisseur du CRM qui correspond au nom lu (exact, alias, puis proche), avec ses habitudes. */
export async function trouverFournisseur(db: Db, nom: string | null | undefined): Promise<FournisseurSuggere | null> {
  if (!nom || !normaliserNomFournisseur(nom)) return null;
  const vendors = await db.vendor.findMany({ select: { id: true, nom: true, alias: true, actif: true } });
  const choix = choisirFournisseur(nom, vendors);
  if (!choix) return null;
  const h = await habitudesFournisseur(db, choix.vendor.id);
  return { vendorId: choix.vendor.id, nom: choix.vendor.nom, correspondance: choix.correspondance, ...h };
}

/** Nombre maximal d'alias gardés par fournisseur. */
const MAX_ALIAS = 20;

/** Garde le nom lu sur le reçu comme alias du fournisseur (s'il diffère de son nom et des alias déjà connus). */
export async function memoriserAlias(db: Db, vendorId: string, nomLu: string): Promise<void> {
  const nom = (nomLu ?? "").trim().slice(0, 120);
  const cible = normaliserNomFournisseur(nom);
  if (!cible) return;
  const v = await db.vendor.findFirst({ where: { id: vendorId }, select: { nom: true, alias: true } });
  if (!v) return;
  if (normaliserNomFournisseur(v.nom) === cible) return;
  if ((v.alias ?? []).some((a) => normaliserNomFournisseur(a) === cible)) return;
  await db.vendor.update({ where: { id: vendorId }, data: { alias: [...(v.alias ?? []), nom].slice(-MAX_ALIAS) } });
}
