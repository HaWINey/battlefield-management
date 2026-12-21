/**
 * Fiche « installé » (J1 du plan « la suite ») — code PUR. Ce qui a vraiment été posé, figé à la clôture du projet (ou
 * par le bouton) : pour chaque poste du métré de la conception de référence (version signée ou dernier avenant), le
 * produit / fini, la couleur, le format, la pose, le joint, le fournisseur et le lot (liste d'achat reçue), et la
 * garantie du poste (contrat signé). Gardée sur le projet (Project.installe), lisible par l'équipe et le MCP ; les lots,
 * codes, fournisseurs et notes se complètent à la main (gardés quand la fiche est refigée). Interne : jamais au client.
 */

import type { LienAchat } from "./chantier-3d";
import type { LigneMetre, Metre } from "./metre";
import type { RoleFini } from "./scene/schema";

export interface GarantiePoste {
  /** Libellé de la ligne de garantie du contrat (« Rénovation de cuisine »). */
  travaux: string;
  dureeMois: number;
  /** AAAA-MM-JJ, null = pas encore commencée (fin des travaux non posée). */
  expiration: string | null;
  etat: string;
}

export interface PosteInstalle {
  /** Clé de la ligne du métré (dosseret, armoires:bas, comptoir…). */
  cle: string;
  poste: string;
  role: RoleFini | null;
  /** Fini choisi (nom = couleur / produit montré au client). */
  fini: string | null;
  couleurHex?: string | null;
  format: string | null;
  pose: string | null;
  joint: string | null;
  /** Autres précisions (portes shaker, finition velours, hauteur du dosseret…). */
  autres: string[];
  /** Produit du catalogue relié au fini (matériau). */
  produit: string | null;
  fournisseur: string | null;
  /** Lot / numéro de lot (liste d'achat ou saisi). */
  lot: string | null;
  /** Code du produit (SKU, code du fabricant), saisi par l'équipe. */
  code: string | null;
  quantite: number;
  unite: string;
  /** Ligne de la liste d'achat 3D : statut et date de réception. */
  achat: { statut: string; recuLe: string | null } | null;
  garantie: GarantiePoste | null;
  note: string | null;
  /** Champs complétés à la main (gardés quand la fiche est refigée). */
  saisi?: Partial<Record<ChampSaisi, string | null>>;
}

export interface PieceInstallee {
  configurateurId: string;
  titre: string;
  version: number;
  /** « soumission SOU-… » ou « avenant AV-… ». */
  source: string | null;
  postes: PosteInstalle[];
}

export interface FicheInstalle {
  figeeLe: string;
  par: string;
  pieces: PieceInstallee[];
}

export const CHAMPS_SAISIS = ["lot", "code", "fournisseur", "note"] as const;
export type ChampSaisi = (typeof CHAMPS_SAISIS)[number];

/** Ligne de la liste d'achat 3D (clé « 3d:<poste> »). */
export interface AchatRecu { sourceRef: string | null; statut: string; vendorNom: string | null; note: string | null; recuLe: Date | null }

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Précisions du fini → format, pose, joint, autres (textes du métré : « 3 × 12 po », « pose verticale », « joint gris »). */
export function decouperDetails(details: string[]): { format: string | null; pose: string | null; joint: string | null; autres: string[] } {
  let format: string | null = null, pose: string | null = null, joint: string | null = null;
  const autres: string[] = [];
  for (const d of details) {
    const t = sansAccents(d);
    if (!pose && t.startsWith("pose ")) pose = d.slice(5);
    else if (!joint && t.startsWith("joint ")) joint = d.slice(6);
    else if (!format && /\d\s*(x|×)\s*\d|\bpo\b|hexagon|penny|losange|carre|planche/.test(t) && !t.startsWith("hauteur") && !t.startsWith("bande")) format = d;
    else autres.push(d);
  }
  return { format, pose, joint, autres };
}

/** Lot lu dans la note d'une ligne d'achat (« lot 2219A », « Lot # B-77 »). */
export function lotDeNote(note: string | null | undefined): string | null {
  const m = /\blot\s*(?:no\.?|n°|#|:)?\s*([A-Za-z0-9][A-Za-z0-9-]{1,30})/i.exec(note ?? "");
  return m ? m[1] : null;
}

/** Mots qui relient un poste à une ligne de garantie au libellé précis. */
const MOTS_POSTE: [RegExp, string[]][] = [
  [/^armoires|^poignees/, ["armoire", "ebenister", "cabinet"]],
  [/^comptoir/, ["comptoir", "quartz", "granit"]],
  [/^dosseret/, ["dosseret", "ceramique", "carrel"]],
  [/^plancher/, ["plancher", "ceramique", "carrel"]],
  [/^peinture/, ["peinture"]],
  [/^moulures/, ["moulure", "plinthe", "menuiserie"]],
];

/**
 * Garantie d'un poste : ligne du contrat qui nomme le poste (« Armoires, 5 ans »), sinon celle du type de pièce
 * (« Rénovation de cuisine »), sinon « Rénovation », sinon la première ligne avec une durée.
 */
export function garantieDuPoste(cle: string, lignes: GarantiePoste[], typePiece?: string | null): GarantiePoste | null {
  const avec = lignes.filter((l) => l.dureeMois > 0 && l.etat !== "AUCUNE");
  if (!avec.length) return null;
  const n = (l: GarantiePoste) => sansAccents(l.travaux);
  const mots = MOTS_POSTE.find(([re]) => re.test(cle))?.[1] ?? [];
  const parMot = avec.find((l) => mots.some((m) => n(l).includes(m)));
  if (parMot) return parMot;
  const piece = sansAccents(typePiece ?? "");
  const motPiece = /salle de bain|sdb|bain/.test(piece) ? "salle de bain" : /cuisine/.test(piece) ? "cuisine" : /sous-sol/.test(piece) ? "sous-sol" : null;
  return (motPiece && avec.find((l) => n(l).includes(motPiece))) || avec.find((l) => n(l).includes("renovation")) || avec[0];
}

/**
 * Postes installés d'une pièce, à partir du métré de la conception de référence. `liens` : produit relié à chaque fini
 * (« famille/clé ») ; `achats` : lignes 3D de la liste d'achat (fournisseur, lot, réception) ; `couleurs` : couleur du
 * fini (« famille/clé » → #hex) ; `anciens` : postes de la fiche précédente (les champs saisis à la main sont gardés).
 */
export function postesInstalles(
  metre: Metre,
  p: { liens: Map<string, LienAchat | null>; familleDuRole: (role: string) => string | null; achats: AchatRecu[]; garanties: GarantiePoste[]; typePiece?: string | null; couleurs?: Map<string, string>; anciens?: PosteInstalle[] },
): PosteInstalle[] {
  const out: PosteInstalle[] = [];
  for (const l of metre.lignes as LigneMetre[]) {
    if (!l.pourEstimation || l.quantiteCommande <= 0) continue;
    const famille = l.role ? p.familleDuRole(l.role) : null;
    const cleFini = famille && l.fini ? `${famille}/${l.fini.cle}` : null;
    const lien = cleFini ? p.liens.get(cleFini) ?? null : null;
    // ligne d'achat : reçue d'abord, puis commandée, puis la plus récente (jamais une annulée)
    const achats = p.achats.filter((a) => a.sourceRef === `3d:${l.cle}` && a.statut !== "ANNULE");
    const rang = (s: string) => (s === "RECU" ? 0 : s === "COMMANDE" ? 1 : 2);
    const achat = [...achats].sort((a, b) => rang(a.statut) - rang(b.statut))[0] ?? null;
    const d = decouperDetails(l.fini?.details ?? []);
    const ancien = p.anciens?.find((x) => x.cle === l.cle);
    const saisi = ancien?.saisi ?? {};
    const poste: PosteInstalle = {
      cle: l.cle, poste: l.poste, role: l.role, fini: l.fini?.nom ?? null, couleurHex: cleFini ? p.couleurs?.get(cleFini) ?? null : null,
      ...d,
      produit: lien?.nom ?? null,
      fournisseur: achat?.vendorNom ?? lien?.vendorNom ?? null,
      lot: lotDeNote(achat?.note),
      code: null,
      quantite: l.quantiteCommande, unite: l.unite,
      achat: achat ? { statut: achat.statut, recuLe: achat.recuLe ? achat.recuLe.toISOString().slice(0, 10) : null } : null,
      garantie: garantieDuPoste(l.cle, p.garanties, p.typePiece),
      note: null,
    };
    for (const k of CHAMPS_SAISIS) if (saisi[k] !== undefined) poste[k] = saisi[k] ?? null;
    if (Object.keys(saisi).length) poste.saisi = { ...saisi };
    out.push(poste);
  }
  return out;
}

/** Complète un poste à la main (lot, code, fournisseur, note ; chaîne vide = effacer). Renvoie la fiche modifiée. */
export function modifierPoste(fiche: FicheInstalle, configurateurId: string, cle: string, modif: Partial<Record<ChampSaisi, string | null>>): FicheInstalle {
  const piece = fiche.pieces.find((x) => x.configurateurId === configurateurId) ?? (fiche.pieces.length === 1 ? fiche.pieces[0] : undefined);
  const poste = piece?.postes.find((x) => x.cle === cle);
  if (!piece || !poste) throw new Error("Poste introuvable dans la fiche « installé ».");
  for (const k of CHAMPS_SAISIS) {
    if (modif[k] === undefined) continue;
    const v = (modif[k] ?? "").toString().trim().slice(0, k === "note" ? 500 : 120) || null;
    poste[k] = v;
    poste.saisi = { ...(poste.saisi ?? {}), [k]: v };
  }
  return fiche;
}

/** Rôle(s) des finis qui correspondent à un poste du métré (pour retrouver le poste d'un élément touché dans la 3D). */
const ROLES_DU_POSTE: [RegExp, RoleFini[]][] = [
  [/^armoires:haut/, ["armoiresHaut"]], [/^armoires:ilot/, ["armoiresIlot"]], [/^armoires/, ["armoiresBas"]],
  [/^comptoir/, ["comptoir"]], [/^dosseret/, ["dosseret"]], [/^plancher/, ["plancher"]], [/^poignees/, ["poignees"]],
  [/^peinture:mursAccent/, ["mursAccent"]], [/^peinture/, ["murs"]], [/^moulures/, ["moulures"]],
];

/** Poste de la fiche qui correspond à un rôle touché (armoires du bas, comptoir…) ; null = aucun. */
export function posteDuRole(fiche: FicheInstalle | null | undefined, role: string | null | undefined, configurateurId?: string | null): { piece: PieceInstallee; poste: PosteInstalle } | null {
  if (!fiche || !role) return null;
  const pieces = configurateurId ? fiche.pieces.filter((p) => p.configurateurId === configurateurId) : fiche.pieces;
  for (const piece of pieces) {
    const poste = piece.postes.find((x) => x.role === role) ?? piece.postes.find((x) => ROLES_DU_POSTE.find(([re]) => re.test(x.cle))?.[1].includes(role as RoleFini));
    if (poste) return { piece, poste };
  }
  return null;
}

/** Une ligne lisible (MCP, demande de service) : « Comptoirs : Quartz blanc (Quartz Calacatta, Fournisseur X, lot 22A) — garantie Rénovation de cuisine jusqu'au 2027-11-30 ». */
export function texteposte(p: PosteInstalle): string {
  const precisions = [p.format, p.pose ? `pose ${p.pose}` : null, p.joint ? `joint ${p.joint}` : null, ...p.autres].filter(Boolean).join(", ");
  const origine = [p.produit && p.produit !== p.fini ? p.produit : null, p.code ? `code ${p.code}` : null, p.fournisseur, p.lot ? `lot ${p.lot}` : null].filter(Boolean).join(", ");
  const g = p.garantie ? ` — garantie ${p.garantie.travaux}${p.garantie.expiration ? ` jusqu'au ${p.garantie.expiration}` : " (commence à la fin des travaux)"}` : "";
  return `${p.poste} : ${p.fini ?? "fini non précisé"}${precisions ? ` (${precisions})` : ""}${origine ? ` [${origine}]` : ""}${g}${p.note ? ` · ${p.note}` : ""}`;
}

/** Lecture sûre de Project.installe (JSON). */
export function lireFiche(v: unknown): FicheInstalle | null {
  if (!v || typeof v !== "object") return null;
  const f = v as Partial<FicheInstalle>;
  return Array.isArray(f.pieces) && typeof f.figeeLe === "string" ? (f as FicheInstalle) : null;
}
