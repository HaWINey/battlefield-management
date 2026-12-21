/** Étapes possibles d'un client déjà servi remis dans le tableau des leads pour un nouveau projet (2026-12-03). */
export const ETAPES_RETOUR_CLIENT = ["NOUVEAU", "CONTACTE", "SOUMISSION_A_FAIRE", "PROPOSITION_3D"] as const;
export type EtapeRetourClient = (typeof ETAPES_RETOUR_CLIENT)[number];
