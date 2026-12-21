"use server";

import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { verifierLimite } from "@/lib/rate-limit";

/**
 * Plan importé (lot E, plan mesures-reekon § 4.7) : une page d'un PDF de plan → image, pour la poser en
 * fond du croquis et la mettre à l'échelle. Rien n'est enregistré : le PDF est lu, rendu en image par
 * poppler (lib/pdf-images.ts, déjà dans l'image de prod), et l'image est rendue au navigateur.
 */
const ROLES = ["ADMIN", "OFFICE"] as const;
const TAILLE_MAX = 15 * 1024 * 1024;
/** Résolution du rendu : un plan lettre fait ~1100 × 1400 px, un 24 × 36 po est réduit à COTE_MAX. */
const DPI = 130;
const COTE_MAX = 3200;

export const pagePlanPdf = action({ nom: "fiches.plan.pagePdf", roles: [...ROLES] }, () => async (
  user,
  envoi: FormData,
  page: number = 1,
): Promise<ResultatAction & { image?: string; largeurPx?: number; hauteurPx?: number; pages?: number; page?: number }> => {
  await exigerFonctionActive("fiches");
  if (!verifierLimite(`plan:pdf:${user.id}`, 30, 600_000).ok) return { ok: false, error: "Trop de plans convertis en peu de temps. Réessayez dans quelques minutes." };
  if (!(envoi instanceof FormData)) return { ok: false, error: "Envoi invalide." };
  const fichier = envoi.get("plan");
  if (!(fichier instanceof Blob) || fichier.size === 0) return { ok: false, error: "Aucun fichier reçu." };
  if (fichier.size > TAILLE_MAX) return { ok: false, error: "PDF trop lourd (15 Mo au plus)." };
  if (!Number.isInteger(page) || page < 1 || page > 500) return { ok: false, error: "Page invalide." };
  const pdf = Buffer.from(await fichier.arrayBuffer());
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") return { ok: false, error: "Ce fichier n'est pas un PDF." };
  const { ErreurPdf, nombrePagesPdf, pagePdfEnPng } = await import("@/lib/pdf-images");
  try {
    const pages = await nombrePagesPdf(pdf);
    if (!pages) return { ok: false, error: "PDF sans page." };
    const n = Math.min(page, pages);
    const png = await pagePdfEnPng(pdf, n, DPI);
    const sharp = (await import("sharp")).default;
    const { data, info } = await sharp(png)
      .resize({ width: COTE_MAX, height: COTE_MAX, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { ok: true, image: `data:image/jpeg;base64,${data.toString("base64")}`, largeurPx: info.width, hauteurPx: info.height, pages, page: n };
  } catch (e) {
    return { ok: false, error: e instanceof ErreurPdf ? e.message : "Conversion du PDF en image impossible (protégé ou endommagé ?)." };
  }
});
