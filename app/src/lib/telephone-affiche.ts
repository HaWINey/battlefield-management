/**
 * Affichage d'un numéro dans les fiches du CRM : toujours « 1-418-555-0177 ».
 * Accepte 4185550177, 14185550177, (418) 555-0177, +1 418 555-0177… Un numéro qui n'est pas
 * nord-américain (pas 10 chiffres, ou 11 commençant par 1) est rendu tel quel.
 */
export function telephoneAffiche(t: string | null | undefined): string {
  if (!t) return "";
  const c = t.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return c.length === 10 ? `1-${c.slice(0, 3)}-${c.slice(3, 6)}-${c.slice(6)}` : t;
}
