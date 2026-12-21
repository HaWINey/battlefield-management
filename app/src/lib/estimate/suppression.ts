/**
 * Supprimer une estimation (brouillon de travail jamais envoyé). Règle PURE (testée) : on ne supprime jamais ce qui a
 * servi à une soumission envoyée ou signée, ni une estimation qui a des demandes de prix envoyées à des sous-traitants.
 */
export interface EstimationASupprimer {
  statut: string;
  quote: { numero: string; status: string; signedAt: Date | null } | null;
  nbDemandesPrix: number;
}

/** Raison du refus, ou null si la suppression est permise. */
export function refusSuppressionEstimation(e: EstimationASupprimer): string | null {
  if (e.statut === "VERROUILLE") return "Estimation verrouillée (soumission envoyée) : elle ne se supprime pas.";
  if (e.quote) {
    if (e.quote.signedAt || e.quote.status === "ACCEPTE") return `Sa soumission ${e.quote.numero} est signée : l'estimation ne se supprime pas.`;
    if (e.quote.status === "ENVOYE") return `Sa soumission ${e.quote.numero} est chez le client : l'estimation ne se supprime pas.`;
    if (e.quote.status === "BROUILLON") return `Sa soumission ${e.quote.numero} est encore un brouillon : l'annuler d'abord (devis_annuler_brouillon), puis supprimer l'estimation.`;
  }
  if (e.nbDemandesPrix > 0) return `Cette estimation a ${e.nbDemandesPrix} demande(s) de prix à des sous-traitants : elle ne se supprime pas.`;
  return null;
}
