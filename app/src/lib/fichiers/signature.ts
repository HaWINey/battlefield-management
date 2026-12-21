/**
 * Type RÉEL d'un fichier, lu de ses premiers octets (« magic bytes ») — PUR, testé.
 *
 * Sert au téléversement par jeton (lib/fichiers/televersement-jeton.ts) : le type annoncé par l'appelant n'est jamais
 * cru sur parole. Seuls les quatre types permis à cet endroit sont reconnus ; tout le reste rend null (refus).
 */

export const MIMES_PERMIS = ["video/mp4", "video/quicktime", "image/jpeg", "image/png"] as const;
export type MimePermis = (typeof MIMES_PERMIS)[number];

export const estMimePermis = (v: unknown): v is MimePermis => typeof v === "string" && (MIMES_PERMIS as readonly string[]).includes(v);

/** Nombre d'octets à lire au début du fichier pour typeReel. */
export const OCTETS_SIGNATURE = 16;

/** Boîtes de premier niveau qu'un fichier QuickTime sans « ftyp » peut porter en tête. */
const BOITES_QUICKTIME = new Set(["moov", "mdat", "wide", "free", "skip", "pnot"]);

/**
 * mp4 / mov : conteneur ISO, la boîte « ftyp » en tête donne la marque (« qt   » = QuickTime, sinon MP4) ; un vieux
 * .mov peut commencer directement par moov / mdat / wide / free. JPEG : FF D8 FF. PNG : 89 50 4E 47 0D 0A 1A 0A.
 */
export function typeReel(debut: Uint8Array): MimePermis | null {
  const b = Buffer.from(debut.buffer, debut.byteOffset, debut.byteLength);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12) {
    const boite = b.toString("latin1", 4, 8);
    if (boite === "ftyp") return b.toString("latin1", 8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
    if (BOITES_QUICKTIME.has(boite)) return "video/quicktime";
  }
  return null;
}

const famille = (m: string) => m.split("/")[0];

/**
 * Type à enregistrer, ou la raison du refus. Image : le type réel doit être exactement celui annoncé. Vidéo : mp4 et
 * QuickTime sont le même conteneur à une marque près (un .mov d'iPhone annoncé « video/mp4 ») → on garde le type RÉEL.
 */
export function typeVerifie(annonce: MimePermis, debut: Uint8Array): { ok: true; type: MimePermis } | { ok: false; error: string } {
  const reel = typeReel(debut);
  if (!reel) return { ok: false, error: "Fichier refusé : ce n'est ni une vidéo MP4 / MOV ni une image JPEG / PNG." };
  if (famille(reel) !== famille(annonce) || (famille(reel) === "image" && reel !== annonce)) {
    return { ok: false, error: `Fichier refusé : annoncé « ${annonce} », mais son contenu est « ${reel} ».` };
  }
  return { ok: true, type: reel };
}

/**
 * Position de « moov » par rapport à « mdat » dans un mp4 / mov, depuis la suite de ses boîtes de premier niveau
 * (type, dans l'ordre du fichier). true = moov avant mdat (lecture immédiate, « faststart ») ; false = moov après
 * (le navigateur doit tout télécharger avant de lire) ; null = indéterminable.
 */
export function moovEnTete(boites: readonly string[]): boolean | null {
  const moov = boites.indexOf("moov");
  const mdat = boites.indexOf("mdat");
  if (moov < 0 || mdat < 0) return null;
  return moov < mdat;
}

/**
 * En-tête d'une boîte ISO (8 ou 16 octets lus à `position`) : type et position de la boîte suivante. null = fin ou
 * boîte invalide. Taille 1 = taille sur 64 bits dans les 8 octets suivants ; taille 0 = jusqu'à la fin du fichier.
 */
export function boiteSuivante(entete: Uint8Array, position: number, tailleFichier: number): { type: string; suivante: number } | null {
  const b = Buffer.from(entete.buffer, entete.byteOffset, entete.byteLength);
  if (b.length < 8) return null;
  let taille = b.readUInt32BE(0);
  const type = b.toString("latin1", 4, 8);
  if (!/^[\x20-\x7e]{4}$/.test(type)) return null;
  if (taille === 1) {
    if (b.length < 16) return null;
    const grande = b.readBigUInt64BE(8);
    if (grande > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    taille = Number(grande);
    if (taille < 16) return null;
  } else if (taille === 0) taille = tailleFichier - position;
  else if (taille < 8) return null;
  return { type, suivante: position + taille };
}
