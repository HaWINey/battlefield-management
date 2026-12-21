/**
 * Relevé terminé → étape du lead (plan mesures-reekon § 10) — module PUR.
 *
 * Le relevé est fait : la suite, c'est la soumission. Le lead passe à « Soumission à faire » seulement s'il est AVANT
 * cette étape (nouveau, contacté, appel sans réponse, RDV booké). Jamais de recul : un lead déjà en proposition 3D, en
 * soumission, en pause, gagné ou perdu ne bouge pas. Le changement passe par l'action existante moveLeadStage
 * (journal, suivis, CAPI), appelée par fiches/sorties-actions.ts.
 */

export const ETAPE_APRES_RELEVE = "SOUMISSION_A_FAIRE" as const;
const AVANT_SOUMISSION: ReadonlySet<string> = new Set(["NOUVEAU", "CONTACTE", "APPEL_SANS_REPONSE", "RDV_BOOKE"]);

export function etapeApresReleve(stage: string | null | undefined): typeof ETAPE_APRES_RELEVE | null {
  return stage && AVANT_SOUMISSION.has(stage) ? ETAPE_APRES_RELEVE : null;
}
