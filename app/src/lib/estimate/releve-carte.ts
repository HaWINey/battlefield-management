/**
 * Paramètre d'assemblage ← quantité du relevé : carte COMPLÈTE (module neutre, sans calcul : lisible côté client).
 * = PARAMETRES_DEPUIS_RELEVE (inchangée : les travaux déjà reliés gardent exactement la même quantité) + les travaux
 * reliés aux quantités du lot H (lib/fiches/aval/quantites.ts, 2026-12-15). Codes et paramètres : seed-donnees.ts.
 */
import { PARAMETRES_DEPUIS_RELEVE } from "./releve";

export const PARAMETRES_DU_RELEVE: Record<string, Record<string, string>> = {
  /** Murs À DÉMOLIR (gypse des 2 faces) et revêtement de plancher à arracher. Plafond à démolir : jamais déduit, à saisir. */
  DEMOLITION_INTERIEURE: { surfaceMurs: "demolitionGypse", surfacePlancher: "demolitionPlancher" },
  /** Zones de céramique murale relevées (douche, dosseret) : absent si aucune zone n'est décrite. */
  CERAMIQUE_DOUCHE: { surface: "ceramiqueMurSurface" },
  PLAFOND_GYPSE: { surface: "surfacePlafond" },
  ...PARAMETRES_DEPUIS_RELEVE,
};
