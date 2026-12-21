/**
 * Révision humaine de l'historique (lot H3) — module PUR (aucun accès à la base) : importable par les composants client
 * et les tests. Plan : chantiers/import-historique/PLAN-IMPORT-HISTORIQUE.md (§1.4 niveau 1, §1.5, §2.4.4, §4.3).
 *
 * Rien n'entre sans validation : une pièce VALIDE (avec qui et quand) d'un document VALIDE, qui n'est pas une ancienne
 * version d'un autre document, est une donnée retenue pour l'estimateur (H4-H6). Tout le reste (à réviser, à revoir,
 * rejeté) est visible mais ne compte pas.
 */
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { controlerPiece, type Alerte } from "./controles";
import { normaliserUnite } from "./unites";

/** Confiance moyenne d'un document sous ce seuil = « confiance basse » (filtre de la file, exclu de la validation en lot). */
export const SEUIL_CONFIANCE_BASSE = 0.7;
/** Validation en lot : au plus ce nombre de documents par clic. */
export const MAX_VALIDATION_LOT = 2000;

export const NATURES = ["INCONNUE", "MATERIAU", "MAIN_OEUVRE", "EQUIPEMENT", "SOUS_TRAITANCE", "FORFAIT", "FRAIS", "ESCOMPTE", "TAXE"] as const;
export const TYPES_PIECE = ["INCONNU", "SOUMISSION", "FACTURE_FOURNISSEUR", "RAPPORT", "LISTE_PRIX", "HORS_SUJET"] as const;
export const ISSUES = ["INCONNUE", "GAGNEE", "PERDUE"] as const;

export const LIBELLE_NATURE: Record<(typeof NATURES)[number], string> = {
  INCONNUE: "À préciser", MATERIAU: "Matériaux", MAIN_OEUVRE: "Main-d'œuvre", EQUIPEMENT: "Équipement", SOUS_TRAITANCE: "Sous-traitance",
  FORFAIT: "Forfait", FRAIS: "Frais", ESCOMPTE: "Escompte", TAXE: "Taxe",
};
export const LIBELLE_ISSUE: Record<(typeof ISSUES)[number], string> = { INCONNUE: "Inconnue", GAGNEE: "Gagnée", PERDUE: "Perdue" };

/** Alertes recalculées en code à chaque correction (controles.ts) ; les autres (lecture sur image, nombre retiré…) restent. */
const CODES_CONTROLES = new Set(["SOMME_LIGNES", "LIGNE_QTE_PRIX", "MONTANT_NEGATIF", "TPS", "TVQ", "TOTAL", "DATE_FUTURE", "DATE_ANCIENNE"]);

// ─── Saisie française ─────────────────────────────────────────────────────────

/** « 1 234,50 », « 1234.5 », « 12,50 $ » → 1234.5 ; vide → null ; illisible → NaN (refusé par le formulaire). */
export function nombreFr(texte: string | null | undefined): number | null {
  const t = String(texte ?? "").replace(/[\s  $]/g, "").replace(/,/g, ".");
  if (!t) return null;
  if (!/^-?\d*\.?\d+$/.test(t)) return Number.NaN;
  return Number(t);
}

/** Nombre → texte de saisie (« 12,5 »), null → "". */
export const texteNombre = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

export const arrondi2 = (n: number) => Math.round(n * 100) / 100;

// ─── Correction d'un document (formulaire → serveur) ──────────────────────────

const nombre = z.number().finite().nullable();
const texte = (max: number) => z.string().trim().max(max).nullable().transform((v) => (v ? v : null));

export const ligneCorrigeeSchema = z.object({
  id: z.string().max(40).optional(),
  description: z.string().trim().min(1, "Description vide").max(500),
  quantite: nombre,
  unite: texte(40),
  prixUnitaire: nombre,
  montant: nombre,
  nature: z.enum(NATURES),
  categorie: texte(60),
  groupe: texte(120),
  heures: nombre,
  taux: nombre,
});

export const pieceCorrigeeSchema = z.object({
  id: z.string().max(40),
  typeDocument: z.enum(TYPES_PIECE),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date AAAA-MM-JJ").nullable(),
  numero: texte(60),
  ville: texte(80),
  // Loi 25 : jamais plus que les 3 premiers caractères du code postal.
  region: z.string().trim().toUpperCase().regex(/^[A-Z]\d[A-Z]$/, "Région : 3 premiers caractères du code postal (ex. G1V)").nullable().or(z.literal("").transform(() => null)),
  typeSoumission: texte(40),
  categorie: texte(60),
  sousTotal: nombre,
  tps: nombre,
  tvq: nombre,
  total: nombre,
  acompte: nombre,
  issue: z.enum(ISSUES),
  fournisseur: texte(120),
  lignes: z.array(ligneCorrigeeSchema).max(2000),
});

export const observationCorrigeeSchema = z.object({
  id: z.string().max(40),
  tache: z.string().trim().min(1, "Tâche vide").max(300),
  quantite: nombre,
  unite: texte(40),
  heuresPersonne: nombre,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

export const correctionSchema = z.object({
  documentId: z.string().max(40),
  /** updatedAt du document lu par le formulaire : refus si quelqu'un d'autre l'a changé entre-temps. */
  version: z.string().max(40),
  pieces: z.array(pieceCorrigeeSchema).max(50),
  observations: z.array(observationCorrigeeSchema).max(500),
});

export type PieceCorrigee = z.infer<typeof pieceCorrigeeSchema>;
export type Correction = z.infer<typeof correctionSchema>;

/** Date « AAAA-MM-JJ » → Date à midi UTC (aucun décalage de jour en heure de Québec) ; null → null. */
export const dateJour = (s: string | null): Date | null => (s ? new Date(`${s}T12:00:00.000Z`) : null);
export const jourDe = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Unité saisie : gardée brute, normalisée en code (unites.ts) ; inconnue → normalisée null (jamais devinée). */
export const unitesDe = (saisie: string | null) => ({ uniteBrute: saisie, unite: normaliserUnite(saisie) });

/**
 * Alertes d'une pièce après correction : les contrôles en code sont refaits sur les valeurs corrigées ; les alertes
 * d'extraction (lecture sur image, nombre retiré…) restent ; « date illisible » disparaît quand une date est saisie ;
 * « confiance basse » seulement s'il reste une ligne peu lisible non touchée.
 */
export function alertesApresCorrection(
  anciennes: Alerte[],
  piece: Pick<PieceCorrigee, "sousTotal" | "tps" | "tvq" | "total" | "date">,
  lignes: { quantite: number | null; prixUnitaire: number | null; montant: number | null; nature: string; confiance: number | null }[],
  maintenant = new Date(),
): Alerte[] {
  const gardees = anciennes.filter((a) => !CODES_CONTROLES.has(a.code) && a.code !== "CONFIANCE_BASSE" && !(a.code === "DATE_ILLISIBLE" && piece.date));
  const controles = controlerPiece(lignes.filter((l) => l.nature !== "TAXE"), { sousTotal: piece.sousTotal, tps: piece.tps, tvq: piece.tvq, total: piece.total, date: dateJour(piece.date) }, maintenant);
  const basse = lignes.some((l) => (l.confiance ?? 1) < 0.5) ? [{ code: "CONFIANCE_BASSE", message: "Des lignes sont peu lisibles (confiance basse)." }] : [];
  return [...gardees, ...controles, ...basse];
}

/** Alertes lues en base (JSON) : seulement les { code, message } bien formés. */
export function alertesDe(json: unknown): Alerte[] {
  if (!Array.isArray(json)) return [];
  return json.filter((a): a is Alerte => !!a && typeof a === "object" && typeof (a as Alerte).code === "string" && typeof (a as Alerte).message === "string");
}

/** Numéro de ligne d'une alerte (« Ligne 3 : … ») → index 2, sinon null : sert à surligner la ligne dans l'éditeur. */
export function ligneDeAlerte(a: Alerte): number | null {
  const m = /^Ligne (\d+)\b/.exec(a.message);
  return m ? Number(m[1]) - 1 : null;
}

/** Champs d'une ligne changés par rapport à la valeur extraite (`origine`) : badge « corrigé » et valeur d'origine. */
export function champsCorriges(origine: unknown, l: { description: string; quantite: number | null; uniteBrute: string | null; prixUnitaire: number | null; montant: number | null }): string[] {
  if (!origine || typeof origine !== "object") return [];
  const o = origine as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : v === null || v === undefined ? null : Number(v));
  const diff: string[] = [];
  if (typeof o.description === "string" && o.description.trim() !== l.description.trim()) diff.push("description");
  for (const k of ["quantite", "prixUnitaire", "montant"] as const) {
    if (!(k in o)) continue;
    const a = num(o[k]);
    const b = l[k];
    if ((a === null) !== (b === null) || (a !== null && b !== null && Math.abs(a - b) > 0.0001)) diff.push(k);
  }
  if ("unite" in o && (o.unite ?? null) !== (l.uniteBrute ?? null)) diff.push("unite");
  return diff;
}

// ─── Validation en lot ────────────────────────────────────────────────────────

export interface ResumeRevision { statut: string; nbAlertes: number; confiance: number | null; aRevoir: boolean; versionDeId: string | null; nbPieces: number }

/** Document validable en lot (« sans alerte ») : à réviser, aucune alerte, confiance non basse, pas une version douteuse. */
export function estSansAlerte(d: ResumeRevision, quasiDoublonOuvert = false): boolean {
  return d.statut === "A_REVISER" && !d.aRevoir && d.nbAlertes === 0 && d.nbPieces > 0 && d.versionDeId === null
    && (d.confiance === null || d.confiance >= SEUIL_CONFIANCE_BASSE) && !quasiDoublonOuvert;
}

// ─── Quasi-doublons (versions d'une même soumission, §2.4.4) ─────────────────

export interface PieceComparee { documentId: string; typeDocument: string; numero: string | null; date: Date | null; total: number | null; ville: string | null }

/** « S-0031 », « s 31 » → « s31 » (ponctuation et zéros de tête des nombres ignorés). */
const cleNumero = (n: string | null) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(^|\D)0+(?=\d)/g, "$1");
const cleVille = (v: string | null) => (v ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");

/**
 * Documents qui semblent être des versions de la même soumission : même numéro, ou même ville, date à 3 jours près et
 * total à 1 % près. Soumissions seulement. Renvoie, pour chaque document, les autres documents du même groupe.
 */
export function quasiDoublons(pieces: PieceComparee[]): Map<string, Set<string>> {
  const s = pieces.filter((p) => p.typeDocument === "SOUMISSION");
  const res = new Map<string, Set<string>>();
  const lier = (a: string, b: string) => {
    if (a === b) return;
    (res.get(a) ?? res.set(a, new Set()).get(a)!).add(b);
    (res.get(b) ?? res.set(b, new Set()).get(b)!).add(a);
  };
  const parNumero = new Map<string, string[]>();
  for (const p of s) {
    const n = cleNumero(p.numero);
    if (n.length >= 2) parNumero.set(n, [...(parNumero.get(n) ?? []), p.documentId]);
  }
  for (const ids of parNumero.values()) for (let i = 1; i < ids.length; i++) for (let j = 0; j < i; j++) lier(ids[i], ids[j]);
  // Sans numéro commun : ville + date ± 3 jours + total ± 1 % (tri par date : comparaison des voisins proches seulement).
  const datees = s.filter((p) => p.date && p.total !== null && p.total > 0 && cleVille(p.ville)).sort((a, b) => a.date!.getTime() - b.date!.getTime());
  const TROIS_JOURS = 3 * 86_400_000;
  for (let i = 0; i < datees.length; i++) {
    for (let j = i + 1; j < datees.length && datees[j].date!.getTime() - datees[i].date!.getTime() <= TROIS_JOURS; j++) {
      const a = datees[i], b = datees[j];
      if (cleVille(a.ville) === cleVille(b.ville) && Math.abs(a.total! - b.total!) <= Math.max(a.total!, b.total!) * 0.01) lier(a.documentId, b.documentId);
    }
  }
  return res;
}

/** Une paire de quasi-doublons est réglée quand l'un des deux est marqué comme ancienne version de l'autre. */
export function quasiDoublonOuvert(id: string, groupe: Set<string> | undefined, versionDe: Map<string, string | null>): boolean {
  if (!groupe || groupe.size === 0) return false;
  if (versionDe.get(id)) return false;
  for (const autre of groupe) {
    if (versionDe.get(autre) === id) continue;
    if (versionDe.get(autre)) continue; // l'autre est déjà écarté (ancienne version d'un tiers)
    return true;
  }
  return false;
}

// ─── File de révision : filtres ──────────────────────────────────────────────

export const ETATS = ["a_traiter", "a_revoir", "valide", "rejete", "tous"] as const;
export type EtatFile = (typeof ETATS)[number];
export const LIBELLE_ETAT: Record<EtatFile, string> = { a_traiter: "À réviser", a_revoir: "À revoir", valide: "Validés", rejete: "Rejetés", tous: "Tous" };

export interface Filtres { etat: EtatFile; type: (typeof TYPES_PIECE)[number] | null; alertes: "avec" | "sans" | null; confiance: "basse" | null; lot: string | null }

export function parserFiltres(sp: Record<string, string | string[] | undefined>): Filtres {
  const v = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined)) ?? "";
  const etat = (ETATS as readonly string[]).includes(v("etat")) ? (v("etat") as EtatFile) : "a_traiter";
  const type = (TYPES_PIECE as readonly string[]).includes(v("type")) ? (v("type") as Filtres["type"]) : null;
  const alertes = v("alertes") === "avec" || v("alertes") === "sans" ? (v("alertes") as "avec" | "sans") : null;
  const lot = /^[a-z0-9]{8,40}$/i.test(v("lot")) ? v("lot") : null;
  return { etat, type, alertes, confiance: v("confiance") === "basse" ? "basse" : null, lot };
}

/** Filtres → chaîne de requête (sans les valeurs par défaut), avec des changements. */
export function chaineFiltres(f: Filtres, changements: Partial<Filtres> = {}): string {
  const g = { ...f, ...changements };
  const p = new URLSearchParams();
  if (g.etat !== "a_traiter") p.set("etat", g.etat);
  if (g.type) p.set("type", g.type);
  if (g.alertes) p.set("alertes", g.alertes);
  if (g.confiance) p.set("confiance", g.confiance);
  if (g.lot) p.set("lot", g.lot);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Documents de la révision : ceux qui ont une extraction (à réviser, validés, rejetés). */
export const STATUTS_REVISION = ["A_REVISER", "VALIDE", "REJETE"] as const;

/** Filtres → condition Prisma (l'organisation est ajoutée par l'appelant, prismaPourOrg). */
export function conditionFiltres(orgId: string, f: Filtres): Prisma.DocumentHistoriqueWhereInput {
  const et: Prisma.DocumentHistoriqueWhereInput[] = [{ organizationId: orgId }];
  if (f.etat === "a_traiter") et.push({ statut: "A_REVISER" });
  else if (f.etat === "a_revoir") et.push({ statut: "A_REVISER", aRevoir: true });
  else if (f.etat === "valide") et.push({ statut: "VALIDE" });
  else if (f.etat === "rejete") et.push({ statut: "REJETE" });
  else et.push({ statut: { in: [...STATUTS_REVISION] } });
  if (f.type) et.push({ typeDetecte: f.type });
  if (f.alertes === "avec") et.push({ nbAlertes: { gt: 0 } });
  if (f.alertes === "sans") et.push({ nbAlertes: 0 });
  if (f.confiance === "basse") et.push({ confiance: { lt: SEUIL_CONFIANCE_BASSE } });
  if (f.lot) et.push({ importId: f.lot });
  return { AND: et };
}

// ─── Export CSV ──────────────────────────────────────────────────────────────

export const ENTETE_CSV_LIGNES = [
  "Document", "Chemin", "Lot", "Type", "Date", "Numéro", "Ville", "Région", "Issue", "Fournisseur", "Option ou gamme",
  "Description", "Quantité", "Unité", "Unité normalisée", "Prix unitaire", "Montant", "Nature", "Catégorie", "Heures", "Taux",
  "Code produit", "Ancienne version", "Validé par", "Validé le",
];
export const ENTETE_CSV_PIECES = [
  "Document", "Chemin", "Lot", "Type", "Date", "Numéro", "Ville", "Région", "Type de travaux", "Catégorie", "Issue", "Fournisseur",
  "Sous-total", "TPS", "TVQ", "Total", "Acompte", "Nombre de lignes", "Ancienne version", "Validé par", "Validé le",
];
export const ENTETE_CSV_OBSERVATIONS = ["Document", "Chemin", "Lot", "Date", "Tâche", "Quantité", "Unité", "Heures-personne", "Conditions", "Validé par", "Validé le"];

/** Nombre pour Excel français (virgule décimale), null → vide. */
export const csvNombre = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));
