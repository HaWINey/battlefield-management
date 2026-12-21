/**
 * Colonnes supplémentaires du tableau de la flotte (module NEUTRE, Server Components).
 * Chaque étape du module ajoute ici SON chargeur, sans toucher au tableau :
 *  - étape b : « vérification manquante » (semaine courante) ;
 *  - étape c : « accidents ouverts ».
 * Un chargeur reçoit les ids des véhicules affichés et rend une colonne (une valeur par véhicule ; absent = « — »).
 */
export interface ValeurColonne {
  texte: string;
  /** alerte = rouge, attention = orange, ok = vert, neutre = texte ordinaire. */
  ton?: "alerte" | "attention" | "ok" | "neutre";
  href?: string;
}

export interface ColonneFlotte {
  cle: string;
  titre: string;
  valeurs: Map<string, ValeurColonne>;
}

export type ChargeurColonne = (vehicleIds: string[]) => Promise<ColonneFlotte>;

export const CHARGEURS_COLONNES: ChargeurColonne[] = [
  // étape b : vérification manquante
  // étape c : accidents ouverts
];
