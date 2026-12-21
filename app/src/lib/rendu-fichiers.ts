import { ignorerErreur } from "@/lib/journal";
/**
 * Stockage temporaire des rendus OpenRouter : l'API ne fournit pas d'URL
 * (image en base64), on écrit donc le rendu au stockage (clé rendus-ia/<uuid>.jpg), converti en JPEG.
 * Servi par /api/ai/rendu/fichier/[nom] (authentifié). « Enregistrer » le
 * copie ensuite comme Document du lead ; les fichiers temporaires de plus de
 * 7 jours sont purgés à chaque nouveau rendu.
 *
 * Chaîne de versions (retouches) : la photo d'origine compressée est écrite
 * UNE fois (ecrireSource) et chaque version est un NOUVEAU fichier (UUID
 * neuf) — aucun chemin de code n'écrit sur un nom existant, donc ni la photo
 * d'origine ni une version antérieure ne peuvent être écrasées. Poids mesuré :
 * ~380 Ko pour la photo d'origine, ~300 Ko par version (JPEG q90).
 */

import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { nouvelleCle, prefixeOrganisation, stockage } from "@/lib/storage";
import { getOrgId } from "@/lib/organisation/contexte";

const SOUS_DOSSIER = "rendus-ia";
const DUREE_VIE_MS = 7 * 24 * 60 * 60 * 1000;
/** Préfixe des URL locales de rendus (reconnu par /api/ai/rendu/save). */
export const URL_RENDU_LOCAL = "/api/ai/rendu/fichier/";
const NOM_VALIDE = /^[0-9a-f-]{36}\.jpg$/;


/**
 * Convertit le rendu (PNG ~2,1 Mo) en JPEG qualité 90 (mozjpeg, ~316 Ko
 * mesuré) et l'écrit. Pas de redimensionnement : le ratio du rendu diffère
 * légèrement de la photo d'origine, le forcer le déformerait.
 */
export async function ecrireRendu(image: Buffer): Promise<{ nom: string; url: string; tailleOctets: number; largeur: number | null; hauteur: number | null }> {
  const jpeg = await sharp(image).jpeg({ quality: 90, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  const nom = `${randomUUID()}.jpg`;
  await stockage().put(await nouvelleCle(`${SOUS_DOSSIER}/${nom}`), jpeg.data, "image/jpeg", { sansEcrasement: true }); // jamais d'écrasement
  void purgerAnciensRendus();
  return { nom, url: URL_RENDU_LOCAL + nom, tailleOctets: jpeg.data.length, largeur: jpeg.info.width ?? null, hauteur: jpeg.info.height ?? null };
}

/**
 * Écrit la photo d'origine (déjà compressée en JPEG par la route) pour servir
 * de référence aux retouches. Écrite telle quelle, jamais réécrite.
 */
export async function ecrireSource(jpeg: Buffer): Promise<{ nom: string; url: string }> {
  const nom = `${randomUUID()}.jpg`;
  await stockage().put(await nouvelleCle(`${SOUS_DOSSIER}/${nom}`), jpeg, "image/jpeg", { sansEcrasement: true }); // échoue plutôt que d'écraser
  return { nom, url: URL_RENDU_LOCAL + nom };
}

/** Relit un fichier de rendu (version ou photo d'origine) en data URI JPEG, ou null s'il a expiré. */
export async function lireRenduDataUri(nom: string): Promise<string | null> {
  const cle = await cleRendu(nom);
  const buf = cle ? await stockage().get(cle).catch(() => null) : null;
  return buf ? `data:image/jpeg;base64,${buf.toString("base64")}` : null;
}

/**
 * Clé de stockage d'un rendu temporaire de l'organisation active (« rendus-ia/<nom> » pour Exemple,
 * « <id>/rendus-ia/<nom> » sinon — étape 7 R7), ou null si le nom est invalide (pas de traversée).
 */
export async function cleRendu(nom: string): Promise<string | null> {
  return NOM_VALIDE.test(nom) ? nouvelleCle(`${SOUS_DOSSIER}/${nom}`) : null;
}

/** Nom de fichier d'une URL locale de rendu, sinon null. */
export function nomDepuisUrl(url: string): string | null {
  if (!url.startsWith(URL_RENDU_LOCAL)) return null;
  const nom = url.slice(URL_RENDU_LOCAL.length);
  return NOM_VALIDE.test(nom) ? nom : null;
}

async function purgerAnciensRendus(): Promise<void> {
  try {
    const maintenant = Date.now();
    const st = stockage();
    const dossier = `${prefixeOrganisation(await getOrgId())}${SOUS_DOSSIER}/`; // rendus de l'organisation active
    for (const f of await st.list(dossier)) {
      if (!NOM_VALIDE.test(f.cle.slice(dossier.length))) continue;
      if (maintenant - f.modifieLeMs > DUREE_VIE_MS) await st.delete(f.cle).catch(ignorerErreur("rendu-fichiers"));
    }
  } catch {
    // purge best-effort
  }
}
