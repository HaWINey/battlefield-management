/**
 * Types du moteur d'estimation V2 (plan 12). Le catalogue est chargé AVANT le calcul (lib/estimate/charger.ts)
 * et passé au moteur (engine.ts), une fonction pure : même entrée → même résultat au cent (R20).
 * Montants en dollars (nombre), arrondis au cent « half-up » une seule fois, à la ligne (DECISIONS.md).
 */

export type TypeSoumission = "EXTERIEUR" | "RENOVATION_INTERIEURE";

export type Parametre =
  | { cle: string; type: "nombre"; libelle?: string; unite?: string; requis?: boolean; defaut?: number }
  | { cle: string; type: "booleen"; libelle?: string; defaut?: boolean }
  | { cle: string; type: "choix"; libelle?: string; options: string[]; defaut?: string }
  | { cle: string; type: "materiau"; libelle?: string; categorie?: string; defaut?: string };

export interface TacheCatalogue {
  code: string;
  nom: string;
  categorie: string;
  unite: string;
  /** Unités par heure-personne. */
  tauxProduction: number;
  tauxSource: "DEPART_A_CALIBRER" | "CALIBRE" | "MANUEL";
  equipeMin: number;
  equipeOptimale: number;
  heuresMinimum: number;
  prerequisCodes: string[];
  ordre: number;
  /** Attente non travaillée après la tâche (joints, peinture, béton). */
  tempsSechageH?: number | null;
  equipements: { equipmentTypeId: string; quantite: number; pourcentageDuree: number }[];
}

export interface EquipementCatalogue {
  id: string;
  nom: string;
  /** Possédé par Exemple (étape 2) : coût interne/jour ; sinon location. */
  possede: boolean;
  tauxInterneJour?: number | null;
  locationJour?: number | null;
  locationSemaine?: number | null;
  locationMois?: number | null;
  fraisLivraisonLocation?: number | null;
  transportableParOperatrice: boolean;
  /** Couvert par les frais fixes : listé, non chiffré. */
  petitOutil: boolean;
}

/** Prix d'un matériau chez un fournisseur, ramené à l'unité du catalogue (R50). */
export interface PrixMateriau {
  vendorId: string;
  vendorNom: string;
  prixUnitaire: number;
  /** AAAA-MM-JJ */
  date: string;
  /** 1 FACTURE, 2 LISTE (soumission/liste fournisseur), 3 IMPORT_COMPTE_PRO, 4 WEB_PUBLIC, 5 MANUEL (R49). */
  rangSource: number;
  source: string;
}

export interface MateriauCatalogue {
  id: string;
  nom: string;
  categorie: string;
  /** Unité du catalogue (unité des formules) : pi², tonne, sac, feuille… */
  unite: string;
  uniteAchat: string;
  /** Pas d'achat dans l'unité du catalogue (0,5 t ; 1 sac ; 100 pi² si vendu à la palette). */
  incrementAchat: number;
  /** Pour les livraisons (tonnes = quantité × poids / 1000) ; une unité « tonne » pèse 1000 kg. */
  poidsKgParUnite?: number | null;
  prix: PrixMateriau[];
}

export interface RegleLivraison {
  vendorId: string;
  /** Frais par voyage. */
  fraisFixe: number;
  fraisParTonne?: number | null;
  capaciteTonnes?: number | null;
  gratuitAuDela?: number | null;
}

/** Prix de sous-traitance retenu pour une clé d'article (PrixSousTraitant validé — DECISIONS.md). */
export interface PrixSousTraitance {
  cle: string;
  sousTraitantId: string;
  sousTraitantNom: string;
  prix: number;
  unite: string;
  minimum?: number | null;
  /** AAAA-MM-JJ */
  date: string;
  /** « prix à confirmer » (fourchette), etc. */
  avertissement?: string | null;
}

export type TypeLigneAssemblage = "TACHE" | "MATERIAU" | "EQUIPEMENT" | "SOUS_TRAITANCE" | "FORFAIT";

export interface LigneAssemblage {
  type: TypeLigneAssemblage;
  /** Code de tâche, id de matériau, id de type d'équipement, clé d'article de sous-traitance ; libre pour FORFAIT. */
  ref: string;
  quantiteFormule: string;
  perteFormule?: string | null;
  condition?: string | null;
  libelle?: string | null;
  /** FORFAIT : montant unitaire au coûtant. */
  montantUnitaire?: number | null;
  ordre: number;
}

export interface AssemblageCatalogue {
  code: string;
  version: number;
  nom: string;
  typeSoumission: TypeSoumission;
  uniteMesure: string;
  parametres: Parametre[];
  lignes: LigneAssemblage[];
  etapesClient: string[];
  description?: string | null;
}

export interface FacteurCatalogue {
  code: string;
  nom: string;
  choix: { valeur: string; multiplicateur: number }[];
  /** Catégories de tâches touchées (vide = toutes). */
  categoriesTaches: string[];
}

export interface Politique {
  id: string;
  typeSoumission: TypeSoumission;
  tauxHoraireCout: number;
  /** null → coût × markupMainOeuvre. */
  tauxHoraireVendu: number | null;
  repasParPersonneJour: number;
  fraisFixesParJour: { nom: string; parJour: number }[];
  heuresParJour: number;
  tailleEquipeMax: number;
  markupMateriaux: number;
  markupEquipement: number;
  markupSousTraitance: number;
  markupMainOeuvre: number;
  /** Frais fixes, mobilisation et trajet vendus avec le markup de main-d'œuvre (comme la grille actuelle). */
  fraisFixesAvecMarkup: boolean;
  margeBruteMinPct: number;
  contingenceDefautPct: number;
  mobilisationForfait: number;
  prixMinimumProjet: number;
  /** Arrondi du prix d'option avant taxes (ex. 5 $). */
  arrondi: number;
  acomptePct: number;
  rayonInclusKm: number;
  coutKmCamion: number;
  tps: number;
  tvq: number;
}

export interface Catalogue {
  taches: Record<string, TacheCatalogue>;
  equipements: Record<string, EquipementCatalogue>;
  materiaux: Record<string, MateriauCatalogue>;
  livraisons: Record<string, RegleLivraison>;
  sousTraitance: Record<string, PrixSousTraitance>;
  assemblages: Record<string, AssemblageCatalogue>;
  facteurs: Record<string, FacteurCatalogue>;
  constantes: Record<string, number>;
  politique: Politique;
}

export interface LigneEstimation {
  assemblyCode: string;
  mesures: Record<string, number | string | boolean>;
  /** Surcharge des facteurs globaux pour cette ligne. */
  facteursLigne?: Record<string, string>;
  /** R25 — mesures proposées par l'IA, pas encore confirmées : bloque le verrouillage. */
  aConfirmer?: boolean;
  /** R21 — mesures tirées du relevé dont certaines ne sont qu'estimées : « à mesurer sur place » (avertissement). */
  aMesurer?: string[];
  /** R22 — mesures prises sur la carte satellite : à confirmer sur place (avertissement). */
  mesureCarte?: boolean;
  /** Corrections manuelles traçables (plan 12 §R : motif obligatoire, affichées en orange). */
  ajustements?: AjustementLigne[];
}

/**
 * Ajustement manuel d'une valeur calculée PAR CETTE LIGNE : heures-personne d'une tâche, quantité nette ou prix
 * unitaire d'un matériau, ou montant (+/−) sur le prix de vente. `valeur` remplace le calcul (sauf « montant », ajouté).
 */
export type ChampAjustement = "heures" | "quantite" | "prixUnitaire" | "montant";

/**
 * Cibles possibles :
 *   TACHE / heures            heures-personne de la tâche (remplace le calcul) ;
 *   MATERIAU / quantite       quantité nette du matériau ;
 *   MATERIAU / prixUnitaire   prix coûtant unitaire ($ par unité d'achat) — remplace le prix du catalogue pour ce matériau ;
 *   PRIX / montant            montant ajouté (+) ou retiré (−) au prix de vente avant taxes (ref « LIGNE »).
 */
export interface AjustementLigne {
  type: "TACHE" | "MATERIAU" | "PRIX";
  /** Code de tâche, id de matériau, ou « LIGNE » (PRIX). */
  ref: string;
  champ: ChampAjustement;
  valeur: number;
  motif: string;
  par?: string | null;
  /** ISO */
  le?: string | null;
}

/**
 * Ajustement manuel au niveau de l'OPTION (éditeur « tout se modifie sur place ») :
 *   PRIX_CIBLE      (ref « OPTION »)            prix de vente avant taxes imposé (remplace calcul, arrondi et ajustements de prix) ;
 *   EQUIPE          (ref « OPTION »)            nombre de personnes sur le chantier (replanifie les jours) ;
 *   EQUIPEMENT      (ref = id d'équipement)     champ « jours » (durée) ou « cout » (coût total, remplace location/taux interne) ;
 *   SOUS_TRAITANCE  (ref = clé de sous-traitance) champ « cout » (coût total du sous-traitant, avant markup).
 * Le motif est facultatif (« Ajusté à l'écran » par défaut).
 */
export interface AjustementOption {
  type: "PRIX_CIBLE" | "EQUIPE" | "EQUIPEMENT" | "SOUS_TRAITANCE";
  ref: string;
  champ?: "jours" | "cout";
  valeur: number;
  motif?: string;
  par?: string | null;
  /** ISO */
  le?: string | null;
  /** SOUS_TRAITANCE « projet:… » (prix d'un sous-traitant pour ce projet) : nom affiché et fiche du sous-traitant. */
  nom?: string;
  sousTraitantId?: string | null;
}

export interface OptionEstimation {
  numero: number;
  titre: string;
  inclusDansForfait: boolean;
  lignes: LigneEstimation[];
  ajustements?: AjustementOption[];
  /** 3 gammes : ECONOMIQUE | STANDARD | HAUT_DE_GAMME, et le groupe commun (options au choix, jamais additionnées). */
  gamme?: string | null;
  groupeGamme?: string | null;
}

export interface EntreeEstimation {
  options: OptionEstimation[];
  facteurs: Record<string, string>;
  contingencePct?: number | null;
  distanceKm?: number | null;
  tempsTrajetMin?: number | null;
  /** Date du calcul (ISO) — passée en entrée pour rester déterministe. */
  maintenant: string;
}

export interface ResultatOption {
  numero: number;
  titre: string;
  gamme?: string | null;
  groupeGamme?: string | null;
  taches: { code: string; nom: string; quantite: number; unite: string; tauxProduction: number; tauxSource: string; facteur: number; heuresPersonne: number; equipe: number; joursIndex: number[]; ajuste?: boolean }[];
  materiaux: { materialId: string; nom: string; categorie?: string; quantiteNette: number; quantiteBrute: number; quantiteAchat: number; unite: string; uniteAchat: string; vendorId: string | null; vendorNom: string | null; prixUnitaire: number | null; prixDate: string | null; rangSource: number | null; montant: number; avertissements: string[]; ajuste?: boolean }[];
  livraisons: { vendorId: string; vendorNom: string; voyages: number; tonnes: number; frais: number }[];
  fournisseurs: { retenu: string; total: number; alternative: string | null; ecart: number | null };
  equipement: { equipmentTypeId: string; nom: string; jours: number; mode: "POSSEDE" | "LOCATION" | "PETIT_OUTIL"; tarifRetenu: string | null; cout: number; joursCalcules?: number; coutCalcule?: number | null; ajuste?: boolean }[];
  sousTraitance: { cle: string; sousTraitantId: string | null; sousTraitantNom: string | null; quantite: number; unite: string; prix: number | null; cout: number; prixVendu: number; avertissement: string | null; coutCalcule?: number | null; ajuste?: boolean }[];
  forfaits: { libelle: string; quantite: number; montantUnitaire: number; cout: number }[];
  planification: { jours: number; joursAttente: number; equipe: number; equipeCalculee?: number; heuresPersonne: number; calendrier: { jour: number; attente: boolean; taches: { code: string; heures: number }[] }[] };
  couts: { mainOeuvre: number; repas: number; fraisFixes: number; mobilisation: number; trajet: number; materiaux: number; livraisons: number; equipement: number; sousTraitance: number; forfaits: number; contingence: number; total: number };
  /** `calcule` : prix avant taxes sans prix cible ; `cible` : prix imposé à la main (s'il y en a un). */
  prix: { avantTaxes: number; tps: number; tvq: number; total: number; acompte: number; margeBrutePct: number; calcule?: number; cible?: number };
  etapesClient: string[];
  avertissements: string[];
  /**
   * 11d.1 — Indice de confiance (0–100) : mesures confirmées, prix récents et sûrs, heures à taux calibrés, moins les
   * ajustements manuels. Sous 70 : « soumission à risque ».
   */
  confiance?: { indice: number; mesures: number; prix: number; heures: number; ajustements: number };
  /** Valeurs calculées par chaque ligne AVANT ajustement (cibles possibles d'un ajustement manuel). */
  detailLignes?: { ligne: number; taches: { code: string; nom: string; heures: number; unite: string; quantite: number }[]; materiaux: { ref: string; nom: string; quantite: number; unite: string }[] }[];
  /** Ajustements manuels appliqués (valeur calculée → valeur retenue). */
  ajustements?: { ligne: number; assemblage: string; type: "TACHE" | "MATERIAU" | "PRIX"; ref: string; nom: string; champ: ChampAjustement; calcule: number; valeur: number; motif: string }[];
  /** Ajustements manuels de l'option appliqués (prix cible, équipe, équipement, sous-traitance). */
  ajustementsOption?: { type: AjustementOption["type"]; ref: string; champ?: "jours" | "cout"; nom: string; calcule: number | null; valeur: number; motif: string }[];
  /** Raisons qui empêchent de verrouiller (envoyer) la soumission (R14, R17). */
  bloquants: string[];
}

export interface ResultatEstimation {
  options: ResultatOption[];
  forfait: { options: number[]; jours: number; prixSepares: number; prixForfait: number; economie: number; tps: number; tvq: number; total: number } | null;
  versions: { assemblies: Record<string, number>; pricingPolicyId: string; calculeLe: string };
  verrouillable: boolean;
}
