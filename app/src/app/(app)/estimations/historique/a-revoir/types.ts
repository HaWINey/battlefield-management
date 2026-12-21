/** Valeur à revoir telle qu'affichée (module neutre : importé par la page serveur et le composant client). */
export interface ValeurARevoirAffichee {
  id: string;
  titre: string;
  section: string;
  raison: string;
  depuis: string | null;
  accepteeLe: string | null;
  valeur: string;
  sourceSupprimee: boolean;
  /** Proposition de même clé dans l'analyse courante (« Remplacer ») : sa valeur et son lien. */
  remplacante: { id: string; valeur: string; indicative: boolean } | null;
}
