/**
 * Claude VOIT les images (lot 2 multi-soumissions, item 2.3). Une entrée du pont renvoie, en plus de ses champs, la clé
 * `_images: [{ mimeType, base64, titre? }]` ; le serveur MCP la retire du texte et l'envoie en blocs image.
 * Chaque image est réduite (côté long 1024 px au plus, JPEG qualité 80) ; 4 images au plus par appel.
 * Liens (item 2.4) : adresses INTERNES du CRM (session requise), jamais de lien public ni signé.
 */
import sharp from "sharp";
import { lienCrm } from "@/lib/notify-admin";
import { imageDuDocument } from "@/lib/rendus/ia";
import { cleRendu } from "@/lib/rendu-fichiers";
import { stockage } from "@/lib/storage";
import { bornerIds, COTE_MAX_IMAGE, MAX_IMAGES_PAR_APPEL, pagesAVoir, QUALITE_IMAGE } from "@/lib/rendus/regles";

export interface ImageMcp {
  mimeType: "image/jpeg";
  base64: string;
  titre?: string;
}

/** Adresse interne d'un document (image ou fichier) : s'ouvre d'un clic avec une session du CRM. */
export const lienDocument = (id: string) => lienCrm(`/api/files/${id}`);
/** Adresse interne du PDF d'une soumission (navigateur de fichiers du CRM, bureau seulement). */
export const lienPdfSoumission = (quoteId: string) => lienCrm(`/api/fichiers/soumission/${quoteId}`);
/** Adresse interne d'un rendu temporaire (7 jours) pas encore enregistré. */
export const lienRenduTemporaire = (nom: string) => lienCrm(`/api/ai/rendu/fichier/${nom}`);

/** Réduit une image pour le connecteur : côté long ≤ 1024 px, JPEG q80, orientation EXIF appliquée. */
export async function imagePourMcp(octets: Buffer, titre?: string): Promise<ImageMcp> {
  const jpeg = await sharp(octets).rotate().resize(COTE_MAX_IMAGE, COTE_MAX_IMAGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: QUALITE_IMAGE }).toBuffer();
  return { mimeType: "image/jpeg", base64: jpeg.toString("base64"), ...(titre ? { titre } : {}) };
}

/** Image d'un rendu temporaire (nom « <uuid>.jpg »), réduite ; null s'il a expiré. */
export async function imageRenduTemporaire(nom: string, titre?: string): Promise<ImageMcp | null> {
  const cle = await cleRendu(nom);
  const buf = cle ? await stockage().get(cle).catch(() => null) : null;
  return buf ? imagePourMcp(buf, titre) : null;
}

/** Documents (rendus ou photos) en image : 4 au plus, ceux qui ne sont pas des images sont signalés sans image. */
export async function voirDocuments(ids: unknown): Promise<{ ok: true; images: { id: string; nom: string; lien: string; vue: boolean; raison?: string }[]; _images: ImageMcp[] } | { ok: false; error: string }> {
  const liste = bornerIds(ids, MAX_IMAGES_PAR_APPEL);
  if (!liste.length) return { ok: false, error: `Donner 1 à ${MAX_IMAGES_PAR_APPEL} ids de documents (rendus ou photos).` };
  const images: { id: string; nom: string; lien: string; vue: boolean; raison?: string }[] = [];
  const _images: ImageMcp[] = [];
  for (const id of liste) {
    const img = await imageDuDocument(id);
    if (!img) {
      images.push({ id, nom: "", lien: lienDocument(id), vue: false, raison: "introuvable ou pas une image" });
      continue;
    }
    try {
      _images.push(await imagePourMcp(img.octets, img.doc.nom));
      images.push({ id, nom: img.doc.nom, lien: lienDocument(id), vue: true });
    } catch {
      images.push({ id, nom: img.doc.nom, lien: lienDocument(id), vue: false, raison: "image illisible" });
    }
  }
  return { ok: true, images, _images };
}

/**
 * Pages du PDF d'une soumission en images (poppler-utils, déjà dans l'image de prod : lib/pdf-images.ts). 4 pages au
 * plus par appel ; sans `pages`, les premières.
 */
export async function voirPagesSoumission(quoteId: string, pages: unknown): Promise<{ ok: true; numero: string; nbPages: number; pages: number[]; lienPdf: string; _images: ImageMcp[] } | { ok: false; error: string }> {
  const { getQuotePdfBuffer } = await import("@/lib/pdf/render-quote");
  const { nombrePagesPdf, pagePdfEnPng } = await import("@/lib/pdf-images");
  const pdf = await getQuotePdfBuffer(quoteId);
  if (!pdf) return { ok: false, error: "Soumission introuvable." };
  let nbPages: number;
  try {
    nbPages = await nombrePagesPdf(pdf.buffer);
  } catch {
    return { ok: false, error: "PDF illisible ou conversion indisponible." };
  }
  const choisies = pagesAVoir(pages, nbPages);
  const _images: ImageMcp[] = [];
  for (const p of choisies) {
    // 110 dpi : une page lettre ≈ 935 × 1210 px, réduite ensuite à 1024 px de haut (texte lisible).
    const png = await pagePdfEnPng(pdf.buffer, p, 110);
    _images.push(await imagePourMcp(png, `${pdf.filename.replace(/\.pdf$/i, "")} — page ${p}/${nbPages}`));
  }
  return { ok: true, numero: pdf.filename.replace(/\.pdf$/i, ""), nbPages, pages: choisies, lienPdf: lienPdfSoumission(quoteId), _images };
}
