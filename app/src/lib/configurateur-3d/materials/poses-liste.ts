/**
 * Poses de carreaux et de lames : listes, motif par défaut de chaque texture, lecture du format. Module PUR
 * (sans three.js) : lu par le registre des styles (scene/styles.ts), côté serveur comme côté navigateur.
 * Le rendu des motifs est dans poses.ts.
 */

export type Pose = "droite" | "demi" | "tiers" | "verticale" | "chevrons" | "pointHongrie" | "diagonale" | "vannerie";
export type GenreMotif = "ceramique" | "zellige" | "bois";

/** Poses offertes pour la céramique (dosseret, céramique de plancher) et le zellige. */
export const POSES_CERAMIQUE: { cle: Pose; nom: string }[] = [
  { cle: "droite", nom: "Droite (alignée)" },
  { cle: "demi", nom: "Décalée 1/2 (brique)" },
  { cle: "tiers", nom: "Décalée 1/3" },
  { cle: "verticale", nom: "Verticale empilée" },
  { cle: "chevrons", nom: "Chevrons" },
  { cle: "pointHongrie", nom: "Point de Hongrie" },
  { cle: "diagonale", nom: "Diagonale (losanges)" },
  { cle: "vannerie", nom: "Vannerie" },
];

/** Poses offertes pour le plancher de bois. */
export const POSES_BOIS: { cle: Pose; nom: string }[] = [
  { cle: "droite", nom: "Lattes décalées" },
  { cle: "chevrons", nom: "Chevrons" },
  { cle: "pointHongrie", nom: "Point de Hongrie" },
];

/** Motif par défaut de chaque texture existante (format et pose qui redonnent le dessin de textures.ts). */
export const MOTIF_PAR_TEXTURE: Record<string, { genre: GenreMotif; format: string; pose: Pose }> = {
  subway: { genre: "ceramique", format: "3x6", pose: "demi" },
  zellige: { genre: "zellige", format: "2.5x8", pose: "verticale" },
  square: { genre: "ceramique", format: "4x4", pose: "droite" },
  largetile: { genre: "ceramique", format: "24x24", pose: "droite" },
  carrelage: { genre: "ceramique", format: "12x24", pose: "droite" },
  herring: { genre: "ceramique", format: "2.3x8.5", pose: "pointHongrie" },
  herringWood: { genre: "bois", format: "4x20", pose: "pointHongrie" },
  planks: { genre: "bois", format: "6x48", pose: "droite" },
};

export interface Format { court: number; long: number }

/** « 3x6 », « 2,5 x 8 », « 24×24 » → { court, long } (pouces). Repli 3x6. */
export function lireFormat(f: string): Format {
  const m = /^\s*([\d.,]+)\s*[x×X]\s*([\d.,]+)\s*$/.exec(f);
  const a = m ? parseFloat(m[1].replace(",", ".")) : 3, b = m ? parseFloat(m[2].replace(",", ".")) : 6;
  const ok = (n: number) => Number.isFinite(n) && n > 0.5 && n < 120;
  const x = ok(a) ? a : 3, y = ok(b) ? b : 6;
  return { court: Math.min(x, y), long: Math.max(x, y) };
}

export function posePermise(genre: GenreMotif, pose: Pose): Pose {
  if (genre === "bois") return POSES_BOIS.some((p) => p.cle === pose) ? pose : "droite";
  return POSES_CERAMIQUE.some((p) => p.cle === pose) ? pose : "droite";
}

/**
 * Pose effective d'un fini : `pose` si la texture a un motif et que la pose convient à son genre (bois ou céramique),
 * sinon undefined = la pose par défaut de la texture (aspect d'origine). « origine » ou absent : undefined.
 */
export function poseDuFini(nomTexture: string | null | undefined, pose: string | null | undefined): Pose | undefined {
  const motif = nomTexture ? MOTIF_PAR_TEXTURE[nomTexture] : undefined;
  if (!motif || !pose || pose === "origine") return undefined;
  const liste = motif.genre === "bois" ? POSES_BOIS : POSES_CERAMIQUE;
  return liste.some((p) => p.cle === pose) ? (pose as Pose) : undefined;
}

/**
 * Format à utiliser pour une pose : chevrons et point de Hongrie demandent des pièces allongées et courtes. Bois en
 * longues lames (plancher 6 x 48) → 4 x 24 ; carreau carré (24 x 24, 4 x 4) → lamelles d'un tiers (8 x 24…).
 * undefined = le format par défaut de la texture.
 */
export function formatPourPose(nomTexture: string | null | undefined, pose: Pose | undefined): string | undefined {
  const motif = nomTexture ? MOTIF_PAR_TEXTURE[nomTexture] : undefined;
  if (!motif || (pose !== "chevrons" && pose !== "pointHongrie")) return undefined;
  const f = lireFormat(motif.format);
  if (motif.genre === "bois" && f.long > 30) return "4x24";
  if (motif.genre !== "bois" && f.court === f.long) return `${Math.round((f.court / 3) * 100) / 100}x${f.long}`;
  return undefined;
}
