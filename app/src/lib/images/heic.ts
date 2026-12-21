/**
 * Photos HEIC/HEIF (iPhone) : ni les navigateurs, ni sharp (son libheif refuse les fichiers
 * iPhone), ni les modèles d'IA ne les lisent. On génère À CÔTÉ une version affichable JPEG.
 *
 *   - L'ORIGINAL N'EST JAMAIS MODIFIÉ, DÉPLACÉ NI SUPPRIMÉ : il est seulement lu.
 *   - La version affichable vit sous la clé .affichage/<nom interne>.jpg — un cache dérivé,
 *     comme les miniatures (.thumbs/) : aucune colonne, aucune migration. Effacée, elle
 *     se régénère au prochain affichage.
 *   - Décodage : heic-decode (libheif compilé en WebAssembly, aucune bibliothèque système) ;
 *     encodage JPEG : sharp. Les rotations de l'iPhone sont appliquées par libheif.
 *
 * ⚠️ Dette connue (fichiers orphelins) : supprimer un Document ne supprime ni son fichier ni
 * ses dérivés (.thumbs, .affichage). À régler avec le ménage des orphelins.
 */

import path from "node:path";
import { cleTeleversement, prefixeDeCle, stockage } from "@/lib/storage";

const TYPES_HEIC = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);

/** Vrai pour une photo HEIC/HEIF, d'après son type ou, à défaut, son extension. */
export function estHeic(type: string | null | undefined, nomFichier: string): boolean {
  if (type && TYPES_HEIC.has(type.toLowerCase())) return true;
  return /\.(heic|heif)$/i.test(nomFichier);
}

/**
 * Clé de la version affichable (JPEG) d'un fichier stocké — jamais celle de l'original. Rangée dans
 * l'espace de l'organisation du fichier (étape 7 R7) : Exemple « .affichage/<nom>.jpg », sinon « <id>/.affichage/<nom>.jpg ».
 */
export function cleAffichage(nomInterne: string): string {
  const cle = cleTeleversement(nomInterne);
  return `${prefixeDeCle(cle)}.affichage/${path.basename(cle)}.jpg`;
}

export type DecodeHeic = (args: { buffer: Buffer }) => Promise<{ width: number; height: number; data: Uint8ClampedArray }>;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const decodeurReel: DecodeHeic = (args) => (require("heic-decode") as DecodeHeic)(args);

/** Décode un HEIC en JPEG (en mémoire). `decode` : remplaçable par les tests seulement. */
export async function heicEnJpeg(octets: Buffer, qualite = 88, decode: DecodeHeic = decodeurReel): Promise<Buffer> {
  const img = await decode({ buffer: octets });
  const sharp = (await import("sharp")).default;
  return sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), {
    raw: { width: img.width, height: img.height, channels: 4 },
  })
    .jpeg({ quality: qualite, mozjpeg: true })
    .toBuffer();
}

/**
 * Renvoie la clé de la version affichable, en la générant au premier besoin.
 * Écriture sûre (lib/storage) : un lecteur ne voit jamais un JPEG à moitié écrit, et l'original
 * n'est que LU.
 */
export async function versionAffichable(nomInterne: string, decode: DecodeHeic = decodeurReel): Promise<string> {
  const st = stockage();
  const sortie = cleAffichage(nomInterne);
  if (await st.exists(sortie)) return sortie;
  const jpeg = await heicEnJpeg(await st.get(cleTeleversement(nomInterne)), 88, decode);
  await st.put(sortie, jpeg, "image/jpeg");
  return sortie;
}
