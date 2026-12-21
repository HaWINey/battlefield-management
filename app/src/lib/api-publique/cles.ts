/**
 * Clés de l'API publique /api/v1 — calculs PURS (aucune base), testés par cles.test.ts.
 *
 * Forme : « bm_ » + 43 caractères base64url (32 octets aléatoires, 256 bits). Seule l'empreinte SHA-256 (hex) est
 * gardée en base (CleApi.empreinte) ; la clé en clair n'est montrée qu'une fois, à la création, et n'est JAMAIS
 * journalisée. Une recherche par empreinte n'a pas besoin de comparaison à temps constant (l'empreinte d'une clé
 * devinée ne dit rien de la vraie), mais les essais ratés sont limités par IP (lib/api-publique/rest.ts).
 */
import { createHash, randomBytes } from "node:crypto";

export const PREFIXE_CLE = "bm_";
/** Caractères gardés pour reconnaître une clé à l'écran (« bm_ » + 8). */
export const LONGUEUR_PREFIXE_AFFICHE = PREFIXE_CLE.length + 8;
const FORME_CLE = /^bm_[A-Za-z0-9_-]{43}$/;

export const NOM_CLE_MAX = 80;
/** Expiration choisie à la création : 1 jour à 2 ans (ou jamais). */
export const EXPIRATION_MAX_JOURS = 730;

export interface CleGeneree {
  cle: string;
  prefixe: string;
  empreinte: string;
}

export function empreinteCle(cle: string): string {
  return createHash("sha256").update(cle, "utf8").digest("hex");
}

export function formeCleValide(cle: unknown): cle is string {
  return typeof cle === "string" && FORME_CLE.test(cle);
}

export function genererCle(): CleGeneree {
  const cle = `${PREFIXE_CLE}${randomBytes(32).toString("base64url")}`;
  return { cle, prefixe: cle.slice(0, LONGUEUR_PREFIXE_AFFICHE), empreinte: empreinteCle(cle) };
}

/** Clé du jeton « Authorization: Bearer … » (vide si absent ou d'un autre schéma). */
export function cleDeLEntete(authorization: string | null | undefined): string {
  const a = (authorization ?? "").trim();
  return /^bearer\s+/i.test(a) ? a.replace(/^bearer\s+/i, "").trim() : "";
}

export type RefusCle = "revoquee" | "expiree";

/** État d'une clé trouvée : null = utilisable. */
export function refusCle(c: { revoqueeAt: Date | null; expireAt: Date | null }, maintenant: Date): RefusCle | null {
  if (c.revoqueeAt) return "revoquee";
  if (c.expireAt && c.expireAt.getTime() <= maintenant.getTime()) return "expiree";
  return null;
}

/** Nom saisi : nettoyé (pas de caractères de contrôle ni de chevrons), borné ; vide = refus. */
export function nomCleValide(n: unknown): string | null {
  const s = typeof n === "string" ? n.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, NOM_CLE_MAX) : "";
  return s || null;
}

/** Expiration en jours (vide/0 = jamais) → date, ou « invalide ». */
export function expirationDe(jours: unknown, maintenant: Date): Date | null | "invalide" {
  if (jours === undefined || jours === null || jours === "" || jours === 0 || jours === "0") return null;
  const n = typeof jours === "number" ? jours : Number(jours);
  if (!Number.isInteger(n) || n < 1 || n > EXPIRATION_MAX_JOURS) return "invalide";
  return new Date(maintenant.getTime() + n * 24 * 60 * 60 * 1000);
}
