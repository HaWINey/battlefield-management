/**
 * Plan 22 — contrat d'entreprise et garantie par soumission. Types partagés (code PUR, aucun accès à la base).
 */

/** Étiquettes d'application de l'annexe A (docs/contrat/bibliotheque-clauses-v1.md). */
export const ETIQUETTES = ["BASE", "EXT", "PAVE", "BOIS_EXT", "RENO", "DEMO_RENO", "ETANCH_EXCL", "COPRO", "NEUF", "LONG"] as const;
export type Etiquette = (typeof ETIQUETTES)[number];

export type FormeClause = "TEXTE" | "ARTICLE" | "PUCE" | "ENTETE" | "TABLEAU" | "SOUS_SECTION";

/** Une clause du modèle (ligne ContratClause, ou entrée de la bibliothèque générée). */
export interface ClauseModele {
  code: string;
  section: string;
  ordre: number;
  titre: string | null;
  corpsMarkdown: string;
  obligatoire: boolean;
  tags: string[];
  forme: string;
}

/** D'où vient une proposition : règle déterministe, obligation du modèle, choix de l'équipe. */
export type SourceProposition = "obligatoire" | "regle" | "manuel";

export interface Proposition {
  code: string;
  inclure: boolean;
  raison: string;
  source: SourceProposition;
}

/** Types de travaux d'une soumission : une ligne de garantie par type. */
export const TYPES_TRAVAUX = {
  HARDSCAPE: { libelle: "Pavé-uni et maçonnerie paysagère", exterieur: true },
  TERRASSEMENT: { libelle: "Terrassement et aménagement paysager", exterieur: true },
  BOIS_EXT: { libelle: "Ouvrages en bois extérieurs", exterieur: true },
  RENO_CUISINE: { libelle: "Rénovation de cuisine", exterieur: false },
  RENO_SALLE_DE_BAIN: { libelle: "Rénovation de salle de bain", exterieur: false },
  RENO_SOUS_SOL: { libelle: "Aménagement de sous-sol", exterieur: false },
  RENOVATION: { libelle: "Rénovation intérieure", exterieur: false },
  CONSTRUCTION_NEUVE: { libelle: "Construction neuve", exterieur: false },
  AUTRE: { libelle: "Travaux", exterieur: false },
} as const;
export type TypeTravaux = keyof typeof TYPES_TRAVAUX;
export const estTypeTravaux = (v: string): v is TypeTravaux => v in TYPES_TRAVAUX;

/** Codes d'une ligne (une ligne fusionnée porte plusieurs codes joints par « + »). */
export const codesDeLigne = (typeTravaux: string): string[] => typeTravaux.split("+").map((c) => c.trim()).filter(Boolean);
export const ligneExterieure = (typeTravaux: string): boolean => codesDeLigne(typeTravaux).some((c) => estTypeTravaux(c) && TYPES_TRAVAUX[c].exterieur);

/** Corrections de l'équipe dans l'onglet Contrat (ContratSoumission.corrections). */
export interface CorrectionsContrat {
  anneeConstruction?: number | null;
  copropriete?: boolean | null;
  constructionNeuve?: boolean | null;
  /** Durée prévue en jours ouvrables. */
  dureeJours?: number | null;
  /** Types de travaux dont l'équipe a retiré la ligne de garantie (ne pas la recréer). */
  typesRetires?: string[];
}

/** Ce que les règles regardent — construit côté serveur (lib/contrat/contexte.ts), jamais saisi. */
export interface ContexteContrat {
  typeSoumission: "EXTERIEUR" | "RENOVATION_INTERIEURE" | null;
  codesAssemblages: string[];
  /** Descriptions des lignes du devis et des options (ce que le client lit). */
  lignes: string[];
  /** Catégorie de travaux du lead : code et libellé. */
  categorie: { code: string; libelle: string } | null;
  anneeConstruction: number | null;
  nbLogements: number | null;
  unite: string | null;
  montant: number;
  dureeJours: number | null;
  corrections?: CorrectionsContrat;
}

export interface EtatEtiquette {
  active: boolean;
  raison: string;
}

export interface AnalyseContrat {
  etiquettes: Record<Etiquette, EtatEtiquette>;
  typesTravaux: TypeTravaux[];
  /** Démolition intérieure dans un bâtiment d'avant 1990 ou d'année inconnue : clause amiante en encadré. */
  amianteEnEvidence: boolean;
  /** L'étanchéité fait partie des travaux : l'exclusion est retirée (à signaler à l'équipe). */
  etancheiteIncluse: boolean;
  propositions: Proposition[];
}

/** Ligne de garantie (GarantieContrat) telle que le code pur la manipule. */
export interface LigneGarantie {
  typeTravaux: string;
  libelle: string;
  dureeMois: number;
  couverture: string;
  /** Exclusions personnalisées, une par ligne. */
  exclusions: string;
  visitesMax: number;
  ordre: number;
  confirmee: boolean;
}

export interface VersementContrat {
  libelle: string;
  pct: number;
  montant: string;
}

/** Toutes les variables du contrat, résolues côté serveur en un seul objet. */
export interface ContratDonnees {
  entreprise: { raisonSociale: string; nomCommercial: string; licenceRbq: string; neq: string; adresseComplete: string; telephone: string; courriel: string; siteWeb: string; representant: string };
  client: { noms: string; adresseComplete: string; telephone: string; courriel: string };
  travaux: { adresseComplete: string; typesCoches: { libelle: string; coche: boolean }[] };
  soumission: { numero: string; sousTotal: string; tps: string; tvq: string; total: string; acompte: string; validite: string; versements: VersementContrat[] };
  dates: { debutPrevue: string; finPrevue: string };
  entretien: { elements: string };
  /** Vide tant que le client n'a pas signé. */
  signature: { nom: string; date: string; ip: string };
}

/** Bloc de rendu : la même structure produit le HTML (page publique, gel) et le PDF. */
export type Bloc =
  | { type: "entete"; titre: string; lignes: string[] }
  | { type: "tableau"; lignes: { etiquette: string; valeur: string; cases?: { libelle: string; coche: boolean }[] }[] }
  | { type: "section"; titre: string }
  | { type: "sousTitre"; texte: string }
  | { type: "p"; texte: string; numero?: number }
  | { type: "liste"; ordonnee: boolean; debut?: number; items: string[] }
  | { type: "encadre"; texte: string }
  | { type: "versements"; lignes: VersementContrat[] };
