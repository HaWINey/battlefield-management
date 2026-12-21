/**
 * Spécimen de chèque déposé dans Réglages → Entreprise → PNG prêt pour le PDF des factures : image (PNG, JPEG, WebP)
 * ou PDF (1re page — le spécimen que la caisse ou la banque remet est souvent un PDF). Image gardée entière et en
 * pleine résolution (jamais rognée, réduite seulement au-delà de 3000 px).
 */
import { ErreurPdf, pdfEnImages } from "@/lib/pdf-images";

const IMAGES = ["image/png", "image/jpeg", "image/webp"];

export async function specimenEnPng(brut: Buffer, type: string): Promise<{ ok: true; png: Buffer } | { ok: false; error: string }> {
  const estPdf = type === "application/pdf" || brut.subarray(0, 5).toString("latin1") === "%PDF-";
  if (!estPdf && !IMAGES.includes(type)) return { ok: false, error: "Spécimen : image (PNG, JPEG, WebP) ou PDF." };
  let source = brut;
  if (estPdf) {
    try {
      const pages = await pdfEnImages(brut, 1, 200);
      if (!pages[0]) return { ok: false, error: "PDF sans page." };
      source = pages[0].png;
    } catch (e) {
      return { ok: false, error: e instanceof ErreurPdf ? e.message : "PDF illisible." };
    }
  }
  try {
    const sharp = (await import("sharp")).default;
    // Fond blanc (un PNG transparent sortirait noir dans certains lecteurs), orientation de l'appareil photo respectée.
    let image = await sharp(source).rotate().flatten({ background: "#ffffff" }).png().toBuffer();
    // Une IMAGE déposée n'est JAMAIS rognée (décision de l'admin, 2026-11-27) : elle est gardée telle quelle. Seule une
    // page de PDF (presque vide autour du chèque) perd ses marges unies, et garde 24 px de blanc autour.
    if (estPdf) {
      image = await sharp(image).trim({ threshold: 12 }).extend({ top: 24, bottom: 24, left: 24, right: 24, background: "#ffffff" }).png().toBuffer().catch(() => image);
    }
    // Pleine résolution (ligne de chiffres du bas nette) : réduite seulement au-delà de 3000 px.
    const png = await sharp(image).resize(3000, 3000, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
    return { ok: true, png };
  } catch {
    return { ok: false, error: "Image illisible." };
  }
}
