/**
 * Réduction d'une image en JPEG SUR L'APPAREIL (navigateur seulement : Image + canvas). Le JPEG produit par le canvas
 * n'a aucune métadonnée (position GPS comprise).
 *
 * - `reduireEnJpeg` : galerie du configurateur, signalement, photo de pointage (déplacé de
 *   components/configurateur/galerie-client.ts, comportement inchangé : largeur 1600 px, 1,5 Mo au plus).
 * - `reduirePhotoTerrain` : photos du terrain (lot 5, L5-03) : 2048 px sur le côté le plus long, JPEG 0,8, visé
 *   sous 1 Mo, pour que 10 photos partent en quelques secondes même avec un signal faible.
 */
import { LARGEUR_IMAGE_GALERIE, MAX_IMAGE_GALERIE } from "@/lib/configurateur-3d/notes-client";

export interface OptionsReduction {
  /** Largeur au plus (px). */
  largeurMax?: number;
  /** Côté le plus long au plus (px), portrait ou paysage. */
  coteMax?: number;
  /** Qualités JPEG essayées dans l'ordre (l'image rétrécit de 15 % à chaque essai) jusqu'à passer sous `maxOctets`. */
  qualites: number[];
  /** Poids au plus. */
  maxOctets: number;
}

/** Dimensions réduites (PURE) : jamais agrandie, proportions gardées, au moins 1 px. */
export function dimensionsReduites(largeur: number, hauteur: number, o: { largeurMax?: number; coteMax?: number }): { largeur: number; hauteur: number } {
  const w = Math.max(1, largeur || 1);
  const h = Math.max(1, hauteur || 1);
  let k = 1;
  if (o.largeurMax) k = Math.min(k, o.largeurMax / w);
  if (o.coteMax) k = Math.min(k, o.coteMax / Math.max(w, h));
  return { largeur: Math.max(1, Math.round(w * k)), hauteur: Math.max(1, Math.round(h * k)) };
}

/** Réduit une image en JPEG selon `o`. Lève si l'image est illisible par le navigateur ou reste trop lourde. */
export async function reduireImage(b: Blob, o: OptionsReduction): Promise<Blob> {
  const url = URL.createObjectURL(b);
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
    let { largeur, hauteur } = dimensionsReduites(img.width, img.height, o);
    // Chaque essai : qualité suivante ET 15 % plus petit (même suite d'essais que la galerie d'origine).
    for (const qualite of o.qualites) {
      const c = document.createElement("canvas");
      c.width = largeur; c.height = hauteur;
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const j = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", qualite));
      if (j && j.size <= o.maxOctets) return j;
      largeur = Math.max(1, Math.round(largeur * 0.85));
      hauteur = Math.max(1, Math.round(hauteur * 0.85));
    }
    throw new Error("Image trop lourde.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Réduit une image en JPEG (largeur LARGEUR_IMAGE_GALERIE au plus, sous MAX_IMAGE_GALERIE). */
export async function reduireEnJpeg(b: Blob, largeurMax = LARGEUR_IMAGE_GALERIE): Promise<Blob> {
  return reduireImage(b, { largeurMax, qualites: [0.85, 0.75, 0.65, 0.55], maxOctets: MAX_IMAGE_GALERIE });
}

/** Côté le plus long d'une photo du terrain (px). */
export const COTE_PHOTO_TERRAIN = 2048;
/** Poids visé d'une photo du terrain. */
export const MAX_PHOTO_TERRAIN = 1_000_000;

/** Photo du terrain : 2048 px au plus sur le côté long, JPEG 0,8 (moins si elle dépasse 1 Mo). */
export async function reduirePhotoTerrain(b: Blob): Promise<Blob> {
  return reduireImage(b, { coteMax: COTE_PHOTO_TERRAIN, qualites: [0.8, 0.7, 0.6, 0.5], maxOctets: MAX_PHOTO_TERRAIN });
}
