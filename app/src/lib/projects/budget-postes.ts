/**
 * Budget INTERNE d'un projet : ce que l'entreprise pense réellement dépenser, poste par poste, séparé du prix de vente
 * de la soumission. Liste FIXE de postes, alignée sur les lignes de la carte « Prévu vs réel ». Module PUR.
 */
export const POSTES_BUDGET = ["HEURES", "MAIN_OEUVRE", "REPAS", "MATERIAUX", "LOCATION_CARBURANT", "SOUS_TRAITANCE", "AUTRES_FRAIS", "FRAIS_FIXES"] as const;
export type PosteBudget = (typeof POSTES_BUDGET)[number];

export const estPosteBudget = (v: unknown): v is PosteBudget => typeof v === "string" && (POSTES_BUDGET as readonly string[]).includes(v);

export const LIBELLE_POSTE: Record<PosteBudget, string> = {
  HEURES: "Heures-personnes",
  MAIN_OEUVRE: "Main-d'œuvre",
  REPAS: "Repas",
  MATERIAUX: "Matériaux",
  LOCATION_CARBURANT: "Location / carburant équipement",
  SOUS_TRAITANCE: "Sous-traitance",
  AUTRES_FRAIS: "Autres frais rattachés",
  FRAIS_FIXES: "Frais fixes",
};

/** Ligne de la carte « Prévu vs réel » de chaque poste. */
export const CLE_DU_POSTE = {
  HEURES: "heures",
  MAIN_OEUVRE: "mainOeuvre",
  REPAS: "repas",
  MATERIAUX: "materiaux",
  LOCATION_CARBURANT: "location",
  SOUS_TRAITANCE: "sousTraitance",
  AUTRES_FRAIS: "autres",
  FRAIS_FIXES: "fraisFixes",
} as const satisfies Record<PosteBudget, string>;

/** Une ligne du budget interne, montant RÉSOLU (matériaux = liste d'achat + ajustement déjà calculé). */
export interface LigneBudget {
  poste: PosteBudget;
  /** Montant en dollars (null pour HEURES). */
  montant: number | null;
  /** Poste HEURES : heures-personnes. */
  heures: number | null;
  depuisListeAchat: boolean;
  /** Matériaux liés à la liste d'achat : total de la liste (articles non annulés) et ajustement fixe. */
  totalListeAchat?: number | null;
  ajustement: number | null;
  note: string | null;
}
