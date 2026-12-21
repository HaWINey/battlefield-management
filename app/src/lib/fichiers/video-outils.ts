/**
 * Outils vidéo du téléversement (ffprobe / ffmpeg de l'image, comme lib/postiz/fichiers.ts) : durée et dimensions,
 * « faststart » (boîte moov en tête, pour que l'iPhone lise et avance sans tout télécharger) et image d'aperçu.
 * Travaille sur des fichiers LOCAUX déjà vérifiés (mp4 / mov par leurs premiers octets). Toujours borné dans le temps.
 */
import { execFile } from "node:child_process";
import { open, rename, rm, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { boiteSuivante, moovEnTete } from "./signature";

const exec = promisify(execFile);
const DELAI_MS = 120_000;
/** Protocole « file » seulement : un conteneur piégé ne peut faire lire ni le réseau ni un autre protocole. */
const SUR = ["-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file"];

export interface InfosVideo {
  /** Secondes, arrondies au dixième. */
  duree: number;
  largeur: number;
  hauteur: number;
}

/** Durée et dimensions affichées (rotation de téléphone prise en compte). null = aucune piste vidéo lisible. */
export async function sonderVideo(chemin: string): Promise<InfosVideo | null> {
  try {
    const { stdout } = await exec(
      "ffprobe",
      ["-v", "error", "-protocol_whitelist", "file", "-select_streams", "v:0", "-show_entries", "stream=width,height:stream_side_data=rotation:stream_tags=rotate:format=duration", "-of", "json", chemin],
      { timeout: DELAI_MS, maxBuffer: 1024 * 1024 },
    );
    const j = JSON.parse(stdout) as { streams?: { width?: number; height?: number; tags?: { rotate?: string }; side_data_list?: { rotation?: number }[] }[]; format?: { duration?: string } };
    const s = j.streams?.[0];
    const duree = Number(j.format?.duration);
    if (!s?.width || !s.height || !Number.isFinite(duree) || duree <= 0) return null;
    const rotation = Math.abs(Number(s.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? s.tags?.rotate ?? 0));
    const couchee = rotation === 90 || rotation === 270;
    return { duree: Math.round(duree * 10) / 10, largeur: couchee ? s.height : s.width, hauteur: couchee ? s.width : s.height };
  } catch {
    return null;
  }
}

/** Boîtes de premier niveau du fichier, dans l'ordre (au plus 64 : un fichier sain en a une poignée). */
export async function boitesDuFichier(chemin: string): Promise<string[]> {
  const taille = (await stat(chemin)).size;
  const fh = await open(chemin, "r");
  try {
    const boites: string[] = [];
    const entete = Buffer.alloc(16);
    let position = 0;
    while (position + 8 <= taille && boites.length < 64) {
      const { bytesRead } = await fh.read(entete, 0, 16, position);
      const b = boiteSuivante(entete.subarray(0, bytesRead), position, taille);
      if (!b || b.suivante <= position) break;
      boites.push(b.type);
      position = b.suivante;
    }
    return boites;
  } finally {
    await fh.close();
  }
}

/**
 * Met la boîte moov en tête si elle ne l'est pas (copie sans réencodage : même image, même son). Renvoie true si le
 * fichier a été réécrit. Un échec de ffmpeg laisse le fichier d'origine intact (false).
 */
export async function assurerFaststart(chemin: string, type: "video/mp4" | "video/quicktime"): Promise<boolean> {
  if (moovEnTete(await boitesDuFichier(chemin)) !== false) return false;
  const sortie = `${chemin}.faststart.${type === "video/quicktime" ? "mov" : "mp4"}`;
  try {
    await exec("ffmpeg", [...SUR, "-y", "-i", chemin, "-map", "0", "-c", "copy", "-movflags", "+faststart", sortie], { timeout: DELAI_MS });
    if (moovEnTete(await boitesDuFichier(sortie)) !== true) throw new Error("moov toujours en fin de fichier");
    await rename(sortie, chemin);
    return true;
  } catch {
    await rm(sortie, { force: true });
    return false;
  }
}

/**
 * Image d'aperçu JPEG tirée à 1 s (ou à la première image d'une vidéo plus courte), écrite dans `sortie`.
 * Renvoie true si l'image existe.
 */
export async function extraireApercu(chemin: string, sortie: string, duree: number): Promise<boolean> {
  const instant = duree > 1.2 ? "1" : "0";
  try {
    await exec("ffmpeg", [...SUR, "-y", "-ss", instant, "-i", chemin, "-frames:v", "1", "-q:v", "3", "-f", "image2", sortie], { timeout: DELAI_MS });
    return (await stat(sortie)).size > 0;
  } catch {
    await rm(sortie, { force: true });
    return false;
  }
}
