/**
 * Habitudes de soumission PROPRES à une organisation (gabarit accepté depuis l'historique, table
 * GabaritSoumissionOrganisation) — module PUR. Elles remplacent, champ par champ, les valeurs par défaut du brouillon
 * de soumission (lib/estimate/soumission-client.ts) ; un champ vide garde la valeur par défaut. Aucune ligne (Exemple) :
 * aucun changement.
 */
export interface HabitudesSoumission {
  hypotheses: string[];
  exclusions: string[];
  inclusions: string[];
  /** Titres d'options habituels (guide de rédaction, jamais imposés). */
  sections: string[];
  validite: string | null;
  garantie2ans: boolean | null;
}

export interface LigneGabaritSoumission {
  hypothesesParDefaut: string[];
  exclusionsParDefaut: string[];
  inclusionsParDefaut: string[];
  sectionsTypes: string[];
  validite: string | null;
  garantie2ans: boolean | null;
}

export function habitudesDepuis(g: LigneGabaritSoumission | null | undefined): HabitudesSoumission | null {
  if (!g) return null;
  return { hypotheses: g.hypothesesParDefaut, exclusions: g.exclusionsParDefaut, inclusions: g.inclusionsParDefaut, sections: g.sectionsTypes, validite: g.validite, garantie2ans: g.garantie2ans };
}
