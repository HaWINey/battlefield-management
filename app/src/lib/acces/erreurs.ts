/**
 * Erreurs des quotas (module 13 §5) — module PUR (aucun import serveur) : reconnues par code dans action(),
 * les jobs et les routes, sans dépendance circulaire.
 */

/** Limite atteinte (IA, scraping, envois) : rien n'a été fait, rien n'a été facturé. */
export class QuotaDepasse extends Error {
  readonly code = "QUOTA_DEPASSE";
  readonly statut = 429;
  /** Quand la limite repart (jour ou mois suivant, heure de Québec) ; un job est reporté à ce moment. */
  constructor(message: string, readonly limite: string, readonly reprendreLe?: Date) {
    super(message);
    this.name = "QuotaDepasse";
  }
}

/** R9 : écriture refusée, l'espace de stockage de l'entreprise serait dépassé. */
export class EspacePlein extends Error {
  readonly code = "ESPACE_PLEIN";
  readonly statut = 413;
  constructor(message = "Espace plein : le stockage de votre entreprise est à sa limite. Supprimez des fichiers ou demandez plus d'espace.") {
    super(message);
    this.name = "EspacePlein";
  }
}

export const estQuotaDepasse = (e: unknown): e is QuotaDepasse => (e as { code?: string } | null)?.code === "QUOTA_DEPASSE";
export const estEspacePlein = (e: unknown): e is EspacePlein => (e as { code?: string } | null)?.code === "ESPACE_PLEIN";
