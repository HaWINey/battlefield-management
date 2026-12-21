/**
 * Porte-à-porte, carte : service des fichiers de tuiles (PMTiles et polices) avec requêtes Range (plan 18, choix T-B,
 * ticket T1.5, chantier B). Serveur seulement (node:fs).
 *
 * - Dossier : `PAP_TUILES_DIR` (défaut /tuiles, volume Docker monté en lecture seule).
 * - Noms en LISTE BLANCHE (aucun chemin fourni par le client n'atteint le disque tel quel) + contrôle que le chemin
 *   résolu reste sous le dossier.
 * - Range « bytes=a-b », « bytes=a- », « bytes=-n » → 206 ; plusieurs plages → 200 complet (permis par la RFC 9110) ;
 *   plage hors fichier → 416. ETag fort (taille + date) ; If-None-Match → 304 ; If-Range différent → 200 complet.
 * - Cache long et privé (la route exige une session) : le client pmtiles détecte un ETag changé (nouveau fichier)
 *   et relit l'en-tête de l'archive.
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

export const FICHIERS_TUILES = new Set(["region.pmtiles"]);
export const POLICES = new Set(["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"]);
const PLAGE_GLYPHES = /^(\d{1,5})-(\d{1,5})\.pbf$/;

export const CACHE_TUILES = "private, max-age=604800, stale-while-revalidate=86400";

export function dossierTuiles(): string {
  return process.env.PAP_TUILES_DIR || "/tuiles";
}

/** Chemin relatif (au dossier des tuiles) d'un fichier PMTiles permis, sinon null. */
export function cheminPmtiles(fichier: string): string | null {
  return FICHIERS_TUILES.has(fichier) ? fichier : null;
}

/** Chemin relatif d'une plage de glyphes permise (« polices/<police>/<a>-<b>.pbf »), sinon null. */
export function cheminGlyphes(police: string, plage: string): string | null {
  // MapLibre demande « Police A,Police B » quand une couche liste plusieurs polices : on prend la première permise.
  const choisie = police.split(",").map((p) => p.trim()).find((p) => POLICES.has(p));
  const m = PLAGE_GLYPHES.exec(plage);
  if (!choisie || !m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a % 256 !== 0 || b !== a + 255 || b > 65535) return null;
  return path.join("polices", choisie, `${a}-${b}.pbf`);
}

export type Plage = { debut: number; fin: number } | "complet" | "invalide";

/** Interprète l'en-tête Range pour un fichier de `taille` octets. */
export function lirePlage(entete: string | null, taille: number): Plage {
  if (!entete) return "complet";
  const m = /^bytes=(.+)$/i.exec(entete.trim());
  if (!m) return "complet";
  if (m[1].includes(",")) return "complet";
  const p = /^(\d*)-(\d*)$/.exec(m[1].trim());
  if (!p || (p[1] === "" && p[2] === "")) return "complet";
  let debut: number;
  let fin: number;
  if (p[1] === "") {
    const n = Number(p[2]);
    if (n === 0) return "invalide";
    debut = Math.max(0, taille - n);
    fin = taille - 1;
  } else {
    debut = Number(p[1]);
    fin = p[2] === "" ? taille - 1 : Math.min(Number(p[2]), taille - 1);
  }
  if (!Number.isSafeInteger(debut) || !Number.isSafeInteger(fin) || debut >= taille || fin < debut) return "invalide";
  return { debut, fin };
}

function etagDe(taille: number, mtimeMs: number): string {
  return `"${taille.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
}

function correspond(enteteIfNoneMatch: string, etag: string): boolean {
  return enteteIfNoneMatch.split(",").some((e) => e.trim().replace(/^W\//, "") === etag || e.trim() === "*");
}

/**
 * Sert `relatif` (déjà validé par liste blanche) depuis le dossier des tuiles.
 * `type` = type MIME ; `methode` = GET ou HEAD.
 */
export async function servirFichierTuiles(requete: Request, relatif: string, type: string): Promise<Response> {
  const racine = path.resolve(dossierTuiles());
  const chemin = path.resolve(racine, relatif);
  if (chemin !== racine && !chemin.startsWith(racine + path.sep)) return new Response("Introuvable", { status: 404 });

  let infos;
  try {
    infos = await stat(chemin);
  } catch {
    return new Response("Introuvable", { status: 404 });
  }
  if (!infos.isFile()) return new Response("Introuvable", { status: 404 });

  const taille = infos.size;
  const etag = etagDe(taille, infos.mtimeMs);
  const base: Record<string, string> = {
    "accept-ranges": "bytes",
    "cache-control": CACHE_TUILES,
    etag,
    "last-modified": infos.mtime.toUTCString(),
    "content-type": type,
    "x-content-type-options": "nosniff",
  };

  const inm = requete.headers.get("if-none-match");
  if (inm && correspond(inm, etag)) return new Response(null, { status: 304, headers: base });

  let plage = lirePlage(requete.headers.get("range"), taille);
  const ifRange = requete.headers.get("if-range");
  if (ifRange && ifRange.trim() !== etag) plage = "complet";

  if (plage === "invalide") {
    return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${taille}` } });
  }
  const tete = requete.method.toUpperCase() === "HEAD";
  if (plage === "complet") {
    const corps = tete || taille === 0 ? null : (Readable.toWeb(createReadStream(chemin)) as ReadableStream);
    return new Response(corps, { status: 200, headers: { ...base, "content-length": String(taille) } });
  }
  const longueur = plage.fin - plage.debut + 1;
  const corps = tete ? null : (Readable.toWeb(createReadStream(chemin, { start: plage.debut, end: plage.fin })) as ReadableStream);
  return new Response(corps, {
    status: 206,
    headers: { ...base, "content-length": String(longueur), "content-range": `bytes ${plage.debut}-${plage.fin}/${taille}` },
  });
}
