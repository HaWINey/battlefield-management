/**
 * Images envoyées au modèle pour « Remplir à partir de photos » (SERVEUR seulement).
 * Photos : HEIC → version affichable (lib/images/heic.ts), puis JPEG ≤ 1 568 px de côté (la taille
 * que le modèle exploite sans la réduire lui-même). Plan coté : image, ou PDF converti page par page
 * (lib/pdf-images.ts, 200 dpi) puis réduit de même. Lecture seule des originaux.
 */

import { estHeic, versionAffichable } from "@/lib/images/heic";
import { pdfEnImages } from "@/lib/pdf-images";
import { cleTeleversement, stockage } from "@/lib/storage";

export const MAX_PHOTOS = 10;
export const MAX_PAGES_PLAN = 3;
const COTE_PX = 1568;

export interface DocumentSource {
  id: string;
  nom: string;
  type: string | null;
  cheminFichier: string;
}
export interface ImagePreparee {
  numero: number;
  plan: boolean;
  jpegBase64: string;
}

export class ErreurImages extends Error {}

const estPdf = (d: DocumentSource) => d.type === "application/pdf" || /\.pdf$/i.test(d.cheminFichier);
const estImage = (d: DocumentSource) => !!d.type?.startsWith("image/") || estHeic(d.type, d.cheminFichier);

async function enJpeg(octets: Buffer): Promise<string> {
  const sharp = (await import("sharp")).default;
  const jpeg = await sharp(octets).rotate().resize({ width: COTE_PX, height: COTE_PX, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return jpeg.toString("base64");
}

/** Photos d'abord (numérotées 1, 2, …), puis le plan (une image par page). */
export async function preparerImages(photos: DocumentSource[], plan: DocumentSource | null): Promise<ImagePreparee[]> {
  const sortie: ImagePreparee[] = [];
  for (const d of photos) {
    if (!estImage(d)) throw new ErreurImages(`« ${d.nom} » n'est pas une photo.`);
    try {
      const cle = estHeic(d.type, d.cheminFichier) ? await versionAffichable(d.cheminFichier) : cleTeleversement(d.cheminFichier);
      sortie.push({ numero: sortie.length + 1, plan: false, jpegBase64: await enJpeg(await stockage().get(cle)) });
    } catch {
      throw new ErreurImages(`Photo illisible : « ${d.nom} ».`);
    }
  }
  if (plan) {
    if (estPdf(plan)) {
      const pages = await pdfEnImages(await stockage().get(cleTeleversement(plan.cheminFichier)), MAX_PAGES_PLAN).catch((e) => {
        throw new ErreurImages(`Plan « ${plan.nom} » : ${(e as Error).message}`);
      });
      for (const p of pages) sortie.push({ numero: sortie.length + 1, plan: true, jpegBase64: await enJpeg(p.png) });
    } else if (estImage(plan)) {
      try {
        const cle = estHeic(plan.type, plan.cheminFichier) ? await versionAffichable(plan.cheminFichier) : cleTeleversement(plan.cheminFichier);
        sortie.push({ numero: sortie.length + 1, plan: true, jpegBase64: await enJpeg(await stockage().get(cle)) });
      } catch {
        throw new ErreurImages(`Plan illisible : « ${plan.nom} ».`);
      }
    } else {
      throw new ErreurImages(`« ${plan.nom} » : le plan doit être une image ou un PDF.`);
    }
  }
  return sortie;
}
