/** Normalisation des données d'entreprises (téléphones, noms, codes postaux). */

/** Téléphone nord-américain → E.164 (+1XXXXXXXXXX), sinon null. */
export function toE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

/**
 * Nom d'entreprise normalisé pour le matching de doublons :
 * minuscules, sans accents, sans ponctuation, sans suffixes juridiques
 * (inc., enr., ltée…), espaces réduits.
 */
export function normalizeCompanyName(nom: string): string {
  return nom
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.,'’()\-/]/g, " ")
    .replace(/\b(inc|enr|ltee|ltd|llp|senc|sencrl|sec|corp|co|cie|limitee)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extrait un code postal canadien (A1A 1A1) d'une adresse libre. */
export function extractPostalCode(adresse: string | null | undefined): string | null {
  if (!adresse) return null;
  const m = /([A-Za-z]\d[A-Za-z])\s?(\d[A-Za-z]\d)/.exec(adresse);
  return m ? `${m[1].toUpperCase()} ${m[2].toUpperCase()}` : null;
}

/** Courriel plausible ou null (validation légère, pas de regex RFC complète). */
export function cleanEmail(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) return null;
  return v;
}

/** Chaîne vide → null, sinon trim. */
export function vide(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  return v.length > 0 ? v : null;
}
