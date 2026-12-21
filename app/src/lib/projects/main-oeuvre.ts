/**
 * L2B-11 — Coût de la main-d'œuvre d'un chantier : DEUX règles coexistent et l'onglet Argent les montre toutes les deux.
 * La question Q-1 (une seule règle : coût horaire de chaque employé, 65 $/h s'il manque ?) attend la décision de l'admin ;
 * en attendant, AUCUN chiffre ne change : cette page dit seulement laquelle est laquelle.
 *  - Coûts réels du projet / carte « Coût de main-d'œuvre » : heures × coût horaire de la fiche de chaque employé
 *    (0 $ si le coût horaire n'est pas renseigné) — la même règle que le grand livre (postLaborTx).
 *  - Suivi du coût au fil des jours et Prévu vs réel : heures × 65 $/h (taux de l'estimation), pour tout le monde.
 */
import { TAUX_HORAIRE } from "@/lib/soumission-pricing";

/** Taux de l'estimation (65 $/h, lib/soumission-pricing.ts), celui du suivi des coûts et du prévu vs réel. */
export const TAUX_MO_ESTIMATION = TAUX_HORAIRE;

export const LIBELLE_MO_EMPLOYES = "Heures × coût horaire de chaque employé (0 $ si son coût horaire n'est pas inscrit dans sa fiche).";
export const LIBELLE_MO_FORFAIT = `Main-d'œuvre comptée à ${TAUX_MO_ESTIMATION} $/h pour tout le monde (taux de l'estimation), pas au coût de chaque employé.`;

/** Coût d'heures pointées au coût horaire de l'employé (règle des coûts réels : 0 $ si inconnu). */
export function coutHeuresEmploye(heures: number, coutHoraire: number | null | undefined): number {
  return heures * (coutHoraire != null && Number.isFinite(coutHoraire) ? coutHoraire : 0);
}
