/**
 * Scan de factures et de reçus — CONTRAT commun (lecture IA, file d'attente, suggestions, enregistrement, écrans).
 * Module neutre (aucun import serveur) : importable par les composants client.
 *
 * Parcours : un fichier (ou un texte collé) devient un `RecuScan` de la file (statut A_LIRE) ; le job SCAN_RECU le lit par
 * l'IA (`LectureRecu`), calcule les `ControleRecu` et les `SuggestionsRecu`, et le passe à LU ; le bureau valide
 * (→ dépense payée, ou facture fournisseur à payer) : ENREGISTRE, ou le rejette : REJETE.
 */

/** Une ligne lue sur la facture. Montants avant taxes. */
export interface LigneRecu {
  description: string;
  quantite: number | null;
  prixUnitaire: number | null;
  montant: number;
  /** Libellé de EXPENSE_CATEGORIES (lib/receipt-ai.ts) proposé pour cette ligne. */
  categorie: string | null;
}

/** Champs que l'IA peut marquer comme douteux (confiance par champ, 0-100). */
export type ChampRecu = "fournisseur" | "date" | "heure" | "sousTotal" | "tps" | "tvq" | "pourboire" | "total" | "categorie" | "numeroPiece" | "echeance";

/** Ce que l'IA a lu sur le document. Sur-ensemble de l'ancien `ReceiptData` (mêmes noms pour les champs d'origine). */
export interface LectureRecu {
  fournisseur: string | null;
  /** AAAA-MM-JJ */
  date: string | null;
  /** Heure d'achat imprimée sur le reçu, HH:MM (24 h), null si absente. */
  heure: string | null;
  sousTotal: number | null;
  tps: number | null;
  tvq: number | null;
  pourboire: number | null;
  total: number | null;
  /** Libellé de EXPENSE_CATEGORIES. */
  categorie: string | null;
  description: string | null;
  /** Confiance globale 0-100. */
  confiance: number | null;
  /** Confiance par champ 0-100 (absent = pas d'avis). */
  confiances: Partial<Record<ChampRecu, number>>;
  vehiculeSuggere: boolean;
  /** Numéro de facture, de reçu ou de transaction imprimé. */
  numeroPiece: string | null;
  /** Bon de commande / PO / référence client imprimé. */
  bonCommande: string | null;
  /** Nom de chantier, de projet ou adresse de livraison imprimé (sert à proposer le projet). */
  chantierIndique: string | null;
  /** Succursale ou adresse du commerce. */
  adresseFournisseur: string | null;
  /** Numéros de taxes du fournisseur (pour la validité de l'intrant). */
  numeroTps: string | null;
  numeroTvq: string | null;
  /** Mode de paiement imprimé : "DEBIT" | "CREDIT" | "COMPTANT" | "VIREMENT" | "CHEQUE" | "COMPTE" (porté au compte, à payer) | null. */
  modePaiement: string | null;
  /** 4 derniers chiffres de la carte, si imprimés. */
  carteFin: string | null;
  /**
   * Montant débité sur la carte, lu sur le coupon de paiement, s'il est imprimé (null sinon). Peut différer du total de la
   * facture (paiement partiel : facture 402,40 $, coupon 202,40 $) ; le TOTAL reste celui de la facture. Facultatif : les
   * lectures faites avant ce champ ne l'ont pas. Sert au contrôle PAIEMENT_CARTE et, plus tard, au rapprochement bancaire.
   */
  montantPayeCarte?: number | null;
  /** Vrai si le document est une facture À PAYER (solde dû, conditions net 30…) et non un reçu déjà payé. */
  aPayer: boolean;
  /** Échéance AAAA-MM-JJ (facture à payer). */
  echeance: string | null;
  /** Conditions imprimées (« Net 30 »…). */
  conditions: string | null;
  /** Litres (carburant). */
  litres: number | null;
  /** Lignes lues (vide si illisibles ou reçu sans détail). */
  lignes: LigneRecu[];
  /** Modèle qui a lu le document (identifiant OpenRouter). */
  modele: string | null;
}

export type GraviteControle = "erreur" | "avertissement";

/** Résultat d'un contrôle automatique sur la lecture (lib/scan/controles.ts, code PUR). */
export interface ControleRecu {
  /** Ex. "SOMME", "TAUX_TPS", "TAUX_TVQ", "DATE_FUTURE", "DATE_ANCIENNE", "PERIODE_FERMEE", "CONFIANCE", "LIGNES". */
  code: string;
  gravite: GraviteControle;
  /** Champs à surligner dans le formulaire. */
  champs: ChampRecu[];
  /** Phrase pour l'utilisateur, avec la solution quand il y en a une. */
  message: string;
}

export interface FournisseurSuggere {
  vendorId: string;
  nom: string;
  /** "EXACT" | "ALIAS" | "PROCHE" */
  correspondance: string;
  /** Habitudes tirées de l'historique du fournisseur (null = pas assez d'historique). */
  categorieHabituelle: string | null;
  compteBanqueHabituelId: string | null;
  projetHabituelId: string | null;
}

export interface DoublonPossible {
  type: "EXPENSE" | "BILL" | "RECU_SCAN";
  id: string;
  numero: string | null;
  /** AAAA-MM-JJ */
  date: string | null;
  total: number | null;
  fournisseur: string | null;
  /** Pourquoi on le croit (même numéro de pièce, même total à 3 jours près…). */
  raison: string;
  /** Vrai = même fournisseur, même total ET même numéro de pièce ou même jour : enregistrement bloqué sans confirmation. */
  certain: boolean;
}

export interface TransactionBanqueCandidate {
  transactionId: string;
  /** AAAA-MM-JJ */
  date: string;
  description: string;
  montant: number;
  /** Compte du grand livre du compte bancaire (= « Payé par »). */
  compteBanqueId: string;
  compteNom: string;
  /** Vrai si c'est la seule correspondance (montant exact) : proposée d'office. */
  unique: boolean;
}

export interface ProjetSuggere {
  projectId: string;
  nom: string;
  /** Pourquoi (adresse du chantier sur la facture, bon de commande, projet habituel du fournisseur, chantier en cours ce jour-là…). */
  raison: string;
}

/** Suggestions calculées côté serveur après la lecture (lib/scan/suggestions.ts). */
export interface SuggestionsRecu {
  fournisseur: FournisseurSuggere | null;
  doublons: DoublonPossible[];
  /** Vide si l'utilisateur n'a pas accès à la banque ou si rien ne correspond. */
  transactions: TransactionBanqueCandidate[];
  /** « Payé par » proposé : compte de la transaction unique, sinon compte déjà vu pour `carteFin`, sinon compte habituel du fournisseur. */
  compteBanqueId: string | null;
  projets: ProjetSuggere[];
}

export type StatutRecuScan = "A_LIRE" | "LU" | "ERREUR" | "ENREGISTRE" | "REJETE";
export type OrigineRecuScan = "BUREAU" | "TERRAIN" | "CONNECTEUR" | "COURRIEL";

/** Un élément de la file, tel que les écrans et le connecteur le reçoivent. */
export interface RecuScanVue {
  id: string;
  statut: StatutRecuScan;
  origine: OrigineRecuScan;
  /** Reçu archivé (Document) ; null pour un texte collé. */
  documentId: string | null;
  nomFichier: string | null;
  estImage: boolean;
  /** Qui l'a soumis et quand (ISO). */
  soumisParNom: string | null;
  creeLe: string;
  /** Saisis par l'employé de terrain au dépôt. */
  projetIndiqueId: string | null;
  noteTerrain: string | null;
  lecture: LectureRecu | null;
  controles: ControleRecu[];
  suggestions: SuggestionsRecu | null;
  /** Message d'erreur de lecture (statut ERREUR). */
  erreur: string | null;
  /** Ce qui a été créé (statut ENREGISTRE). */
  expenseId: string | null;
  billId: string | null;
  numeroCree: string | null;
  /** Vrai si la lecture est sûre : aucun contrôle en erreur ni avertissement, aucun doublon, fournisseur connu, confiance ≥ 85. */
  sur: boolean;
}

/** Une part de la répartition d'une facture (plusieurs catégories ou plusieurs chantiers). Montant avant taxes. */
export interface PartRepartition {
  /** Libellé de EXPENSE_CATEGORIES. */
  categorie: string;
  projectId: string | null;
  montant: number;
  description: string | null;
}

/** Ce que le bureau valide. `mode` : PAYEE = dépense déjà payée ; A_PAYER = facture fournisseur avec échéance. */
export interface ValidationRecu {
  /** Élément de la file validé (null = saisie sans file, ex. connecteur). */
  recuScanId: string | null;
  mode: "PAYEE" | "A_PAYER";
  date: string;
  heure: string | null;
  fournisseur: string;
  categorie: string;
  description: string | null;
  sousTotal: number;
  tps: number;
  tvq: number;
  pourboire: number;
  /** Requis en mode PAYEE. */
  compteBanqueId: string | null;
  /** null + `fraisGeneraux: true` = volontairement sans projet. */
  projectId: string | null;
  fraisGeneraux: boolean;
  vehicleId: string | null;
  odometre: number | null;
  litres: number | null;
  numeroPiece: string | null;
  /** Mode A_PAYER. */
  echeance: string | null;
  /** Deux parts ou plus = facture répartie (somme des parts = sousTotal + pourboire). Vide = une seule catégorie. */
  repartition: PartRepartition[];
  /** Transaction du relevé à relier (mode PAYEE). */
  transactionId: string | null;
  /** Enregistrer malgré un doublon certain. */
  confirmerDoublon: boolean;
  /** Reçu archivé quand il n'y a pas d'élément de file. */
  documentId: string | null;
}

export interface ResultatValidation {
  ok: boolean;
  error?: string;
  /** Renvoyé avec ok:false quand un doublon certain bloque : l'écran propose « Enregistrer quand même ». */
  doublons?: DoublonPossible[];
  expenseId?: string;
  billId?: string;
  numero?: string;
  /** Vrai si la transaction du relevé a été reliée. */
  relie?: boolean;
}

/** Seuil de confiance globale sous lequel un reçu n'est jamais « sûr ». */
export const CONFIANCE_SURE = 85;
/** Fenêtre de recherche d'un doublon probable (même fournisseur, même total), en jours. */
export const JOURS_DOUBLON = 3;
