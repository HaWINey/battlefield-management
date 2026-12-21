/** Mention obligatoire sous les rendus IA d'une soumission (PDF et Word) : une image IA n'engage pas l'entreprise. Module PUR. */
export function mentionRendus(entreprise: string): string {
  return `Images d'inspiration générées par IA : le résultat final peut différer. Seule la description écrite de la soumission engage ${entreprise}.`;
}

/** Au plus 4 rendus par soumission (sélection de l'estimateur, page du PDF). */
export const MAX_RENDUS_SOUMISSION = 4;
