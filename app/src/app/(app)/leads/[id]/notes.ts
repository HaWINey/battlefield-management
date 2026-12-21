/**
 * L10-07 — Fiche lead : notes / activités lues par lots (les plus récentes d'abord). Module PUR (notes.test.ts).
 * `?notes=N` (lien « Voir plus » de l'onglet Activité, même principe que « Afficher plus » des Fournisseurs) agrandit
 * le lot ; la page lit N + 1 lignes pour savoir s'il en reste.
 */
export const NOTES_PAR_LOT = 100;
export const NOTES_MAXIMUM = 2000;

/** Valeur de ?notes= → nombre de notes à afficher : défaut 100, multiple de 100, au plus 2 000, jamais d'erreur. */
export function limiteNotes(brut: string | string[] | null | undefined): number {
  const v = Number(Array.isArray(brut) ? brut[0] : brut);
  if (!Number.isFinite(v) || v <= NOTES_PAR_LOT) return NOTES_PAR_LOT;
  return Math.min(NOTES_MAXIMUM, Math.ceil(v / NOTES_PAR_LOT) * NOTES_PAR_LOT);
}

/** Lot suivant (null : déjà au maximum). */
export function lotSuivant(limite: number): number | null {
  return limite >= NOTES_MAXIMUM ? null : Math.min(NOTES_MAXIMUM, limite + NOTES_PAR_LOT);
}
