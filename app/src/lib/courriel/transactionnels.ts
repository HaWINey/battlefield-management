/**
 * Exception à la convention « JAMAIS de prix dans un texto ou un courriel » (module 16, R18) : ces gabarits
 * transactionnels, envoyés au client à la suite de SA propre action (signature, facture, paiement), peuvent contenir
 * des montants. Tout autre courriel et TOUS les textos restent sans montant.
 */
export const COURRIELS_TRANSACTIONNELS_AVEC_MONTANTS = ["confirmation_signature", "facture", "recu_paiement"] as const;
export type CourrielTransactionnel = (typeof COURRIELS_TRANSACTIONNELS_AVEC_MONTANTS)[number];

export const peutContenirMontants = (gabarit: string): boolean => (COURRIELS_TRANSACTIONNELS_AVEC_MONTANTS as readonly string[]).includes(gabarit);

/** Vrai si le texte contient un montant d'argent (« 1 149,75 $ », « $500 », « 500 dollars », « 500$ »). */
export function contientMontant(texte: string): boolean {
  return /\d[\d\s  .,]*\s?(\$|dollars?\b|CAD\b)|\$\s?\d/i.test(texte);
}

/** Texto au client : refuse tout montant (lève une erreur plutôt que d'envoyer). */
export function textoSansMontant(texte: string): string {
  if (contientMontant(texte)) throw new Error("Texto refusé : il contient un montant (convention : jamais de prix dans un texto).");
  return texte;
}
