/**
 * Photos et pièces venues de L'EXTÉRIEUR (portail des sous-traitants) : le type est reconnu sur le
 * CONTENU (signature des premiers octets), jamais sur le nom ni sur le type annoncé par le navigateur ;
 * toute image est RÉ-ENCODÉE en JPEG (neutralise un fichier piégé et retire les métadonnées,
 * position GPS comprise). Seule la date de prise de vue est conservée (champ prisLe).
 */
import sharp from "sharp";
import { extractTakenAt } from "@/lib/exif";
import { heicEnJpeg } from "@/lib/images/heic";

export const TAILLE_MAX_PHOTO = 15 * 1024 * 1024;
export const TAILLE_MAX_PIECE = 15 * 1024 * 1024;
export const PHOTOS_PAR_JOUR = 30;
const PIXELS_MAX = 80_000_000; // ≈ 10 000 × 8 000
const COTE_MAX = 3000;

export type FormatImage = "jpeg" | "png" | "webp" | "heic";

const MARQUES_HEIF = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

/** Format d'image reconnu par sa signature, ou null. */
export function formatImage(o: Buffer): FormatImage | null {
  if (o.length >= 3 && o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return "jpeg";
  if (o.length >= 8 && o.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (o.length >= 12 && o.toString("latin1", 0, 4) === "RIFF" && o.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (o.length >= 12 && o.toString("latin1", 4, 8) === "ftyp" && MARQUES_HEIF.has(o.toString("latin1", 8, 12))) return "heic";
  return null;
}

/** Vrai PDF (signature « %PDF- » au début). */
export const estPdf = (o: Buffer) => o.length >= 5 && o.toString("latin1", 0, 5) === "%PDF-";

export type PhotoPreparee = { ok: true; jpeg: Buffer; prisLe: Date | null } | { ok: false; erreur: string };

export async function preparerPhoto(octets: Buffer): Promise<PhotoPreparee> {
  if (octets.length === 0) return { ok: false, erreur: "Fichier vide." };
  if (octets.length > TAILLE_MAX_PHOTO) return { ok: false, erreur: "Photo trop lourde (15 Mo au plus)." };
  const format = formatImage(octets);
  if (!format) return { ok: false, erreur: "Seules les photos sont acceptées (JPEG, PNG, WebP ou HEIC d'iPhone)." };
  try {
    const prisLe = format === "heic" ? null : await extractTakenAt(octets);
    const base = format === "heic" ? await heicEnJpeg(octets) : octets;
    const jpeg = await sharp(base, { limitInputPixels: PIXELS_MAX, failOn: "error" })
      .rotate() // applique l'orientation EXIF avant de retirer les métadonnées
      .resize({ width: COTE_MAX, height: COTE_MAX, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
    return { ok: true, jpeg, prisLe };
  } catch {
    return { ok: false, erreur: "Photo illisible ou abîmée." };
  }
}

/** Pièce de conformité : un PDF (gardé tel quel) ou une image (ré-encodée comme une photo). */
export async function preparerPiece(
  octets: Buffer,
): Promise<{ ok: true; contenu: Buffer; type: "application/pdf" | "image/jpeg"; extension: ".pdf" | ".jpg" } | { ok: false; erreur: string }> {
  if (octets.length === 0) return { ok: false, erreur: "Fichier vide." };
  if (octets.length > TAILLE_MAX_PIECE) return { ok: false, erreur: "Fichier trop lourd (15 Mo au plus)." };
  if (estPdf(octets)) return { ok: true, contenu: octets, type: "application/pdf", extension: ".pdf" };
  const p = await preparerPhoto(octets);
  if (!p.ok) return { ok: false, erreur: "Envoyez un PDF ou une photo de l'attestation." };
  return { ok: true, contenu: p.jpeg, type: "image/jpeg", extension: ".jpg" };
}

/** Nom affiché d'une photo ré-encodée : nom d'origine nettoyé + « .jpg ». */
export function nomPhoto(nomOriginal: string): string {
  const base = (nomOriginal.split(/[\\/]/).pop() ?? "photo").replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} ._()-]/gu, "").trim();
  return `${(base || "photo").slice(0, 80)}.jpg`;
}
