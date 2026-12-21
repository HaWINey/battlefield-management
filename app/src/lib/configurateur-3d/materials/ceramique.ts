/**
 * Céramique réglable : format du carreau (rectangles et formes), joint (couleur, largeur), hauteur du dosseret ;
 * combinaisons format × pose permises ; motif effectif d'un fini (ce que le moteur dessine) et description lisible
 * (récapitulatif du client, planche de matériaux). Module PUR (sans three.js).
 *
 * Valeur par défaut de chaque réglage = rendu d'origine : format « origine » (celui du fini), joint « assorti »
 * (joint teinté par la couleur du carreau, comme avant), largeur « origine » (celle du genre de motif), hauteur
 * « origine » (celle du module dosseret de la scène).
 *
 * Combinaisons (C2) : chevrons, point de Hongrie, vannerie et pose verticale demandent un carreau allongé (au moins
 * 2 pour 1) ; un carreau carré se pose droit, décalé ou en diagonale ; une FORME (hexagone, arabesque, écaille, penny)
 * a sa pose propre. Une combinaison impossible retombe sur la pose droite (ou la pose propre de la forme), sans
 * erreur côté client ; la validation de la scène et `style.offrir` la refusent pour les valeurs par défaut.
 */

import { formatPourPose, MOTIF_PAR_TEXTURE, poseDuFini, POSES_CERAMIQUE, type Pose } from "./poses-liste";
import { FINIS_CARREAU, type FiniCarreau } from "../scene/equipements-liste";

export type FormeCarreau = "rect" | "hexagone" | "arabesque" | "ecaille" | "penny";
export type FormeSpeciale = Exclude<FormeCarreau, "rect">;

export interface FormatCarreau {
  cle: string;
  /** Nom montré au client. */
  nom: string;
  /** Côtés (po). Formes : largeur et hauteur d'un carreau. */
  court: number;
  long: number;
  forme: FormeCarreau;
  /** Texte court du récapitulatif (« 3x12 », « hexagone 3 po »). */
  texte: string;
}

const rect = (court: number, long: number): FormatCarreau => ({ cle: `${court}x${long}`, nom: `${court} x ${long} po`, court, long, forme: "rect", texte: `${court}x${long}` });

/** Formats offerts (dosseret). Formes : tailles courantes. */
export const FORMATS_CARREAU: FormatCarreau[] = [
  rect(2, 8), rect(3, 6), rect(3, 12), rect(4, 4), rect(4, 12), rect(8, 8), rect(12, 24), rect(24, 48),
  { cle: "hexagone", nom: "Hexagone", court: 3, long: 3, forme: "hexagone", texte: "hexagone 3 po" },
  { cle: "arabesque", nom: "Arabesque (lanterne)", court: 4, long: 5, forme: "arabesque", texte: "arabesque (lanterne)" },
  { cle: "ecaille", nom: "Écaille de poisson", court: 3, long: 3, forme: "ecaille", texte: "écaille de poisson 3 po" },
  { cle: "penny", nom: "Penny (rondelles)", court: 0.75, long: 0.75, forme: "penny", texte: "penny (rondelles de 3/4 po)" },
];
/** Formats offerts pour un plancher de céramique. */
export const FORMATS_PLANCHER_CLES = ["8x8", "12x24", "24x48", "hexagone", "penny"] as const;

export function formatCarreau(cle: string | null | undefined): FormatCarreau | undefined {
  return cle ? FORMATS_CARREAU.find((f) => f.cle === cle) : undefined;
}

/** Poses permises pour un format (liste vide = forme à pose propre). Format inconnu ou « origine » : toutes. */
export function posesDuFormat(cle: string | null | undefined): Pose[] {
  const f = formatCarreau(cle);
  const toutes = POSES_CERAMIQUE.map((p) => p.cle);
  if (!f) return toutes;
  if (f.forme !== "rect") return [];
  if (f.long / f.court >= 2) return toutes;
  return ["droite", "demi", "tiers", "diagonale"];
}

/** Message si la pose ne va pas avec le format (null = permis). « origine » va avec tout. */
export function messageCombinaison(formatCle: string | null | undefined, pose: string | null | undefined): string | null {
  const f = formatCarreau(formatCle);
  if (!f || !pose || pose === "origine") return null;
  const nomPose = POSES_CERAMIQUE.find((p) => p.cle === pose)?.nom ?? pose;
  if (f.forme !== "rect") return `le format « ${f.nom} » a sa propre pose : garder la pose « origine » (selon le carreau).`;
  if (!posesDuFormat(f.cle).includes(pose as Pose)) return `la pose « ${nomPose} » demande un carreau allongé (au moins 2 pour 1, ex. 2 x 8, 3 x 12), pas « ${f.nom} ».`;
  return null;
}

export const JOINTS = [
  { cle: "assorti", nom: "Assorti au carreau", hex: null },
  { cle: "blanc", nom: "Blanc", hex: "#f2f0eb" },
  { cle: "grisPale", nom: "Gris pâle", hex: "#c4c2bd" },
  { cle: "grisFonce", nom: "Gris foncé", hex: "#67655f" },
  { cle: "noir", nom: "Noir", hex: "#262625" },
] as const;

export const LARGEURS_JOINT = [
  { cle: "origine", nom: "Selon le carreau", po: null },
  { cle: "1_16", nom: "1/16 po", po: 1 / 16 },
  { cle: "1_8", nom: "1/8 po", po: 1 / 8 },
  { cle: "3_16", nom: "3/16 po", po: 3 / 16 },
] as const;

export const HAUTEURS_DOSSERET = [
  { cle: "origine", nom: "Selon le plan" },
  { cle: "bande", nom: "Bande de 4 po" },
  { cle: "standard", nom: "Standard (18 po)" },
  { cle: "armoires", nom: "Jusqu'aux armoires du haut" },
  { cle: "hotte", nom: "Pleine hauteur derrière la hotte" },
  { cle: "plafond", nom: "Jusqu'au plafond" },
] as const;
export type HauteurDosseret = (typeof HAUTEURS_DOSSERET)[number]["cle"];

/** Réglages de céramique choisis pour une surface (valeurs des styles). */
export interface ReglagesCeramique { format?: string; pose?: string; joint?: string; largeurJoint?: string; fini?: string }

/** Ce que le moteur dessine : seuls les champs présents changent le motif d'origine du fini. */
export interface MotifResolu {
  pose?: Pose;
  /** « court x long » (po) pour un rectangle. */
  format?: string;
  forme?: FormeSpeciale;
  /** Couleur du joint (#rrggbb) ; absente = joint assorti (teinté par le carreau). */
  joint?: string;
  /** Largeur du joint (po) ; absente = celle du genre de motif. */
  largeurJoint?: number;
  /** Fini du carreau (lustré, satiné, mat, zellige ondulé) ; absent = celui du carreau. */
  fini?: Exclude<FiniCarreau, "origine">;
}

/**
 * Motif effectif d'un fini. Fini sans motif (quartz, béton) : {}. Bois : la pose seulement (pas de format ni de
 * joint). Tout à la valeur d'origine : {} (aspect d'origine, exactement).
 */
export function motifResolu(nomTexture: string | null | undefined, r: ReglagesCeramique): MotifResolu {
  const motif = nomTexture ? MOTIF_PAR_TEXTURE[nomTexture] : undefined;
  if (!motif) return {};
  const out: MotifResolu = {};
  const f = motif.genre !== "bois" ? formatCarreau(r.format) : undefined;
  if (f && f.forme !== "rect") out.forme = f.forme;
  else if (f) {
    const voulue = poseDuFini(nomTexture, r.pose) ?? motif.pose;
    out.format = `${f.court}x${f.long}`;
    out.pose = posesDuFormat(f.cle).includes(voulue) ? voulue : "droite";
  } else {
    const p = poseDuFini(nomTexture, r.pose);
    if (p) {
      out.pose = p;
      const fp = formatPourPose(nomTexture, p);
      if (fp) out.format = fp;
    }
  }
  if (motif.genre !== "bois") {
    const j = JOINTS.find((x) => x.cle === r.joint)?.hex;
    if (j) out.joint = j;
    const l = LARGEURS_JOINT.find((x) => x.cle === r.largeurJoint)?.po;
    if (l) out.largeurJoint = l;
    const fi = FINIS_CARREAU.find((x) => x.cle === r.fini && x.cle !== "origine");
    if (fi) out.fini = fi.cle as Exclude<FiniCarreau, "origine">;
  }
  return out;
}

/** Clé de cache d'un motif résolu. */
export function cleMotif(m: MotifResolu): string {
  return `${m.pose ?? ""}|${m.format ?? ""}|${m.forme ?? ""}|${m.joint ?? ""}|${m.largeurJoint ?? ""}${m.fini ? `|${m.fini}` : ""}`;
}

/**
 * Détails lisibles des réglages choisis (récapitulatif, planche) : « 3x12 », « pose verticale », « joint gris pâle
 * 1/16 po ». Valeurs EFFECTIVES (une pose impossible est remplacée par celle dessinée). Rien pour un fini sans motif ;
 * format et joint : rien pour du bois. Les valeurs d'origine ne sont pas répétées.
 */
export function detailsCeramique(nomTexture: string | null | undefined, r: ReglagesCeramique): string[] {
  const motif = nomTexture ? MOTIF_PAR_TEXTURE[nomTexture] : undefined;
  if (!motif) return [];
  const out: string[] = [];
  const res = motifResolu(nomTexture, r);
  const f = motif.genre !== "bois" ? formatCarreau(r.format) : undefined;
  if (f) out.push(f.texte);
  if (!res.forme && (f || res.pose)) {
    const p = res.pose ?? motif.pose;
    out.push(`pose ${(POSES_CERAMIQUE.find((x) => x.cle === p)?.nom ?? p).toLowerCase()}`);
  }
  if (motif.genre !== "bois") {
    const j = JOINTS.find((x) => x.cle === r.joint);
    const l = LARGEURS_JOINT.find((x) => x.cle === r.largeurJoint && x.po);
    if ((j && j.cle !== "assorti") || l) out.push(`joint ${(j ?? JOINTS[0]).nom.toLowerCase()}${l ? ` ${l.nom}` : ""}`);
    const fi = FINIS_CARREAU.find((x) => x.cle === r.fini && x.cle !== "origine");
    if (fi) out.push(fi.cle === "zellige" ? "fini zellige ondulé" : `fini ${fi.nom.toLowerCase()}`);
  }
  return out;
}

/** Texte de la hauteur du dosseret (rien pour « origine »). */
export function texteHauteurDosseret(v: string | null | undefined): string | null {
  if (!v || v === "origine") return null;
  const h = HAUTEURS_DOSSERET.find((x) => x.cle === v);
  if (!h) return null;
  return h.cle === "bande" ? "bande de 4 po" : h.cle === "standard" ? "hauteur standard de 18 po" : h.nom.charAt(0).toLowerCase() + h.nom.slice(1);
}
