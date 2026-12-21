/**
 * Dossier de plans — validation des VUES 3D envoyées par le navigateur (SERVEUR seulement).
 *
 * La route est exposée par le tunnel : on ne fait confiance à rien de ce qui arrive.
 *   - au plus 36 images (3 par page) et 16 Mo de corps au total (sinon 413) ;
 *   - chaque image commence par « data:image/png;base64, » ;
 *   - sharp confirme un PNG d'au plus 2400 × 2400 ;
 *   - l'image est RE-ENCODÉE par sharp, en PNG (FORMAT_VUES_3D) : on n'embarque jamais les octets
 *     reçus tels quels ;
 *   - seules les clés produites par le serveur sont retenues (une clé inconnue est ignorée :
 *     le navigateur ne peut pas ajouter de page) ; au plus 3 vues par page (VUES_3D_PAR_PAGE).
 * Rien n'est écrit sur disque.
 */

import sharp from "sharp";
import { FORMAT_VUES_3D, VUES_3D_PAR_PAGE } from "./format-vues-3d";

export const MAX_IMAGES = 36;
export const MAX_CORPS_OCTETS = 16 * 1024 * 1024;
export const MAX_COTE_PX = 2400;
export const MAX_VUES_PAR_PAGE = VUES_3D_PAR_PAGE;
const PREFIXE = "data:image/png;base64,";

export class RefusVues extends Error {
  constructor(public statut: 400 | 413, message: string) {
    super(message);
  }
}

/** 413 si le corps de la requête dépasse la limite (à vérifier AVANT de le lire en entier). */
export function verifierTailleCorps(octets: number): void {
  if (octets > MAX_CORPS_OCTETS) throw new RefusVues(413, "Envoi trop volumineux : 16 Mo au maximum pour les vues 3D.");
}

/**
 * Valide et RE-ENCODE les vues reçues. Renvoie, par clé connue, les images prêtes pour le PDF
 * (PNG produit par sharp, fond blanc). Lève RefusVues (400 / 413) au premier problème.
 */
export async function validerVues(vues: unknown, clesConnues: ReadonlySet<string>): Promise<Map<string, Buffer[]>> {
  const resultat = new Map<string, Buffer[]>();
  if (vues == null) return resultat;
  if (!Array.isArray(vues)) throw new RefusVues(400, "Vues 3D invalides.");
  if (vues.length > MAX_IMAGES) throw new RefusVues(413, `Trop d'images : ${MAX_IMAGES} vues 3D au maximum.`);

  for (const v of vues) {
    const cle = (v as { cle?: unknown })?.cle;
    const image = (v as { image?: unknown })?.image;
    if (typeof cle !== "string" || typeof image !== "string") throw new RefusVues(400, "Vue 3D invalide.");
    if (!image.startsWith(PREFIXE)) throw new RefusVues(400, "Vue 3D invalide : seule une image PNG est acceptée.");
    if (!clesConnues.has(cle)) continue; // clé inconnue : ignorée en silence
    if ((resultat.get(cle)?.length ?? 0) >= MAX_VUES_PAR_PAGE) continue;

    const octets = Buffer.from(image.slice(PREFIXE.length), "base64");
    let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
    try {
      meta = await sharp(octets).metadata();
    } catch {
      throw new RefusVues(400, "Vue 3D illisible : ce n'est pas une image PNG valide.");
    }
    if (meta.format !== "png") throw new RefusVues(400, "Vue 3D invalide : seule une image PNG est acceptée.");
    if (!meta.width || !meta.height || meta.width > MAX_COTE_PX || meta.height > MAX_COTE_PX) {
      throw new RefusVues(400, `Vue 3D trop grande : ${MAX_COTE_PX} × ${MAX_COTE_PX} pixels au maximum.`);
    }
    // RE-ENCODAGE : de nouveaux octets, produits par sharp — jamais ceux reçus. Format : FORMAT_VUES_3D.
    const propre = await sharp(octets).flatten({ background: "#ffffff" }).toFormat(FORMAT_VUES_3D, { compressionLevel: 9 }).toBuffer();
    resultat.set(cle, [...(resultat.get(cle) ?? []), propre]);
  }
  return resultat;
}
