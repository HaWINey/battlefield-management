/**
 * Téléversement par jeton — règles PURES (testées dans televersement-regles.test.ts). Voir televersement-jeton.ts.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { estMimePermis, type MimePermis } from "./signature";

/** Plafond par fichier pour ce chemin (les envois de l'interface de Fichiers gardent leur propre plafond). */
export const MAX_OCTETS_JETON = 300 * 1024 * 1024;
/** Le lien d'envoi expire 15 minutes après sa création. */
export const DUREE_JETON_MS = 15 * 60_000;
/** La confirmation reste possible une heure après la création (le temps de l'envoi puis de l'appel). */
export const DUREE_CONFIRMATION_MS = 60 * 60_000;
/**
 * Au-delà, un envoi d'un seul bloc ne passe pas le tunnel Cloudflare (~100 Mo par requête) : le fichier s'envoie en
 * morceaux, dans l'ordre, sur le même lien.
 */
export const SEUIL_UN_BLOC = 90 * 1024 * 1024;
/** Taille des morceaux de la commande proposée (Mo). */
export const MORCEAU_COMMANDE_MO = 50;

export interface DemandeTeleversement {
  nom: string;
  mime: MimePermis;
  taille: number;
  sha256: string | null;
}

const mo = (octets: number) => Math.ceil(octets / (1024 * 1024));

/** Demande propre, ou la raison du refus. */
export function demandeValide(e: { nom?: unknown; mime?: unknown; taille?: unknown; sha256?: unknown }): { ok: true; demande: DemandeTeleversement } | { ok: false; error: string } {
  const nom = typeof e.nom === "string" ? (e.nom.split(/[\\/]/).pop() ?? "").trim() : "";
  if (!nom || nom.length > 200 || /[\0-\x1f]/.test(nom)) return { ok: false, error: "Nom de fichier invalide." };
  if (!estMimePermis(e.mime)) return { ok: false, error: "Type refusé : seulement video/mp4, video/quicktime, image/jpeg ou image/png." };
  const taille = typeof e.taille === "number" ? e.taille : Number(e.taille);
  if (!Number.isInteger(taille) || taille <= 0) return { ok: false, error: "Taille invalide (nombre d'octets du fichier)." };
  if (taille > MAX_OCTETS_JETON) return { ok: false, error: `Fichier trop gros : ${mo(taille)} Mo, au plus ${mo(MAX_OCTETS_JETON)} Mo.` };
  const brut = typeof e.sha256 === "string" ? e.sha256.trim().toLowerCase() : "";
  if (brut && !/^[0-9a-f]{64}$/.test(brut)) return { ok: false, error: "sha256 invalide (64 caractères hexadécimaux)." };
  return { ok: true, demande: { nom, mime: e.mime, taille, sha256: brut || null } };
}

/** Empreinte du jeton : seule elle est gardée sur le disque. */
export const empreinteJeton = (jeton: string): string => createHash("sha256").update(jeton).digest("hex");

/** Comparaison à temps constant du jeton reçu avec l'empreinte gardée. */
export function jetonValide(jeton: string, empreinte: string): boolean {
  const a = Buffer.from(empreinteJeton(jeton));
  const b = Buffer.from(empreinte);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Nom du fichier entre apostrophes pour le shell (une apostrophe du nom est échappée). */
const citer = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * Commande prête à copier. Jusqu'à SEUIL_UN_BLOC : un seul curl. Au-delà : le fichier est découpé et chaque morceau
 * part à la suite du précédent (`debut` = octets déjà envoyés) ; le serveur refuse tout morceau hors de l'ordre.
 */
export function commandeEnvoi(nom: string, url: string, taille: number): string {
  if (taille <= SEUIL_UN_BLOC) return `curl -sS -X PUT --data-binary @${citer(nom)} "${url}"`;
  const d = "/tmp/bf-envoi";
  return [
    `rm -rf ${d} && mkdir -p ${d} && split -b ${MORCEAU_COMMANDE_MO}M -d -a 3 ${citer(nom)} ${d}/p-`,
    `o=0; for p in ${d}/p-*; do curl -sS -f -X PUT --data-binary @"$p" "${url}?debut=$o" || break; o=$((o + $(wc -c < "$p"))); done`,
    `rm -rf ${d}`,
  ].join(" && ");
}

/** Que faire d'un morceau reçu à `debut`, vu ce qui est déjà écrit. */
export function decisionSuite(dejaRecu: number, debut: number, taille: number): "ecrire" | "hors-ordre" | "complet" {
  if (dejaRecu >= taille) return "complet";
  return debut === dejaRecu ? "ecrire" : "hors-ordre";
}

/** Nom de l'image d'aperçu d'une vidéo (« Visite.mp4 » → « Visite (aperçu).jpg »). */
export function nomApercu(nomVideo: string): string {
  return `${nomVideo.replace(/\.[^.]+$/, "") || "video"} (aperçu).jpg`;
}

/** Nom d'un fichier importé d'un lien : dernier segment du chemin, sinon « fichier », avec l'extension du type réel. */
export function nomDepuisUrl(url: URL, type: MimePermis, impose?: string | null): string {
  const ext = { "video/mp4": ".mp4", "video/quicktime": ".mov", "image/jpeg": ".jpg", "image/png": ".png" }[type];
  let base = (impose ?? "").split(/[\\/]/).pop()?.trim() ?? "";
  if (!base) {
    try {
      base = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
    } catch {
      base = "";
    }
  }
  base = base.replace(/[\0-\x1f]/g, "").slice(0, 180) || "fichier";
  return /\.[A-Za-z0-9]{2,5}$/.test(base) ? base : `${base}${ext}`;
}
