/** Traitement d'image du visualiseur : normalisation de la photo, filigrane, aperçu flouté (côté serveur). */
import type { Identite } from "@/lib/organisation/identite";
import sharp from "sharp";
import { nouvelleCle, stockage } from "@/lib/storage";
import type { NomFichier } from "./config";

const RATIOS: [string, number][] = [["1:1", 1], ["4:3", 4 / 3], ["3:4", 3 / 4], ["3:2", 3 / 2], ["2:3", 2 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16], ["5:4", 5 / 4], ["4:5", 4 / 5]];

export function ratioLePlusProche(largeur: number, hauteur: number): string {
  const r = largeur / hauteur;
  return RATIOS.reduce((meilleur, c) => (Math.abs(Math.log(c[1] / r)) < Math.abs(Math.log(meilleur[1] / r)) ? c : meilleur))[0];
}

export class PhotoRefusee extends Error {}

/** Valide et normalise la photo du visiteur : JPEG, PNG ou WebP, 10 Mo au plus, 640 px de côté au moins. */
export async function normaliserPhoto(brut: Buffer): Promise<{ jpeg: Buffer; largeur: number; hauteur: number }> {
  if (brut.length > 10 * 1024 * 1024) throw new PhotoRefusee("La photo dépasse 10 Mo. Choisissez une photo plus légère.");
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(brut).metadata();
  } catch {
    throw new PhotoRefusee("Ce fichier n'est pas une image lisible. Utilisez une photo JPEG, PNG ou WebP.");
  }
  if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
    throw new PhotoRefusee("Format non pris en charge. Utilisez une photo JPEG, PNG ou WebP.");
  }
  if (Math.min(meta.width ?? 0, meta.height ?? 0) < 640) {
    throw new PhotoRefusee("La photo est trop petite. Il faut au moins 640 pixels de côté.");
  }
  const { data, info } = await sharp(brut).rotate().resize(1536, 1536, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true });
  return { jpeg: data, largeur: info.width, hauteur: info.height };
}

/** Rendu final : JPEG avec le filigrane discret « <entreprise> · Rendu IA » en bas à droite. */
export async function avecFiligrane(image: Buffer, identite: Pick<Identite, "nom">): Promise<Buffer> {
  const base = sharp(image).rotate();
  const { width = 1024, height = 768 } = await base.metadata();
  const taille = Math.max(14, Math.round(width / 58));
  const marge = Math.round(taille * 0.9);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <text x="${width - marge}" y="${height - marge}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="${taille}" font-weight="600"
      fill="#ffffff" fill-opacity="0.85" stroke="#000000" stroke-opacity="0.35" stroke-width="${Math.max(1, taille / 14)}" paint-order="stroke">${identite.nom.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)} · Rendu IA</text>
  </svg>`;
  return base.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 88 }).toBuffer();
}

/** Aperçu flouté (640 px de large au plus) : la seule version du rendu envoyée avant le déblocage. */
export async function apercuFloute(image: Buffer): Promise<Buffer> {
  return sharp(image).resize(640, 640, { fit: "inside", withoutEnlargement: true }).blur(14).jpeg({ quality: 55 }).toBuffer();
}

// ─── Fichiers privés : clés visualiseur/<id>/<nom>.jpg (lib/storage) ─────────

/** Dossier d'un rendu dans l'espace de l'organisation active (Exemple : « visualiseur/<id>/ », sinon « <org>/visualiseur/<id>/ »). */
async function dossier(id: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Identifiant de rendu invalide");
  return nouvelleCle(`visualiseur/${id}/x`).then((c) => c.slice(0, -1));
}

export async function ecrireFichier(id: string, nom: NomFichier, contenu: Buffer): Promise<string> {
  const cle = `${await dossier(id)}${nom}.jpg`;
  await stockage().put(cle, contenu, "image/jpeg");
  return cle;
}
export async function lireFichier(id: string, nom: NomFichier): Promise<Buffer> {
  return stockage().get(`${await dossier(id)}${nom}.jpg`);
}
export async function supprimerFichiers(id: string): Promise<void> {
  await stockage().deletePrefix(await dossier(id));
}
