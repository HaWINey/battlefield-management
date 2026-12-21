/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.6, §5 règles par ville, chantier F) — état d'un permis municipal de
 * sollicitation pour la fiche du vendeur : expiré, bientôt échu (14 jours, comme lib/pap/gardes.ts), ou valide. PUR.
 */
export const JOURS_ALERTE_PERMIS = 14;

export type EtatPermis = "expire" | "bientot" | "valide";

/** `fin` = AAAA-MM-JJ (dernier jour valide, heure de Québec) ; `aujourdhui` = AAAA-MM-JJ de Québec. */
export function etatPermis(fin: string, aujourdhui: string): { etat: EtatPermis; jours: number } {
  const j = Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${aujourdhui}T00:00:00Z`)) / 86_400_000);
  return { etat: j < 0 ? "expire" : j <= JOURS_ALERTE_PERMIS ? "bientot" : "valide", jours: j };
}
