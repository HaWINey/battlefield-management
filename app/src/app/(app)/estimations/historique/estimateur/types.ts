/** Valeur proposée telle qu'affichée (module neutre : importé par la page serveur et le composant client). */
export interface ValeurAffichee {
  id: string;
  cle: string;
  section: string;
  titre: string;
  explication: string;
  origine: string;
  confiance: number | null;
  indicative: boolean;
  statut: string;
  nbSources: number;
  periode: string | null;
  actuel: string | number | null;
  propose: string | number | null;
  /** Gabarit de soumission : les lignes de texte proposées (affichées en liste). */
  lignes?: string[];
}
