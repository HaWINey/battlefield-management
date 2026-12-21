/**
 * Onglets de la section Clients et leur clé dans l'adresse (?tab=…). Module PUR,
 * utilisé par les onglets (onglets-clients.tsx) et testé seul (onglets.test.ts).
 *
 * SANS ?tab= → « Clients acquis » (défaut). Le pipeline ne s'affiche que si
 * l'adresse le demande (?tab=leads) : c'est ce que fait le lien du menu.
 */

// L4-06 : l'onglet « conversations » est devenu la page /messages (boîte « À répondre ») ; ?tab=conversations y est
// redirigé par next.config.mjs (et, à défaut, retombe ici sur le défaut).
export const ONGLETS = ["leads", "clients", "devis", "estimations"] as const;
export type Onglet = (typeof ONGLETS)[number];

export const ONGLET_DEFAUT: Onglet = "clients";

/** Synonymes acceptés (anciennes clés, liens existants). */
const SYNONYMES: Record<string, Onglet> = { pipeline: "leads" };

/** Valeur de ?tab= → onglet ; absent ou inconnu → défaut (jamais d'erreur). */
export function ongletDepuis(valeur: string | string[] | null | undefined): Onglet {
  const v = (Array.isArray(valeur) ? valeur[0] : valeur)?.trim().toLowerCase() ?? "";
  if ((ONGLETS as readonly string[]).includes(v)) return v as Onglet;
  return SYNONYMES[v] ?? ONGLET_DEFAUT;
}
