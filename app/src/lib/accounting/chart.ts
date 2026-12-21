import type { AccountType, SoldeNormal } from "@prisma/client";

export interface ChartAccount {
  numero: string;
  nom: string;
  type: AccountType;
  sousType: string;
  soldeNormal: SoldeNormal;
  actif?: boolean; // défaut true
}

/**
 * Plan comptable de départ — PME de construction (société par actions, Québec).
 * Soldes normaux : ACTIF/CHARGES = DEBIT ; PASSIF/CAPITAUX/PRODUITS = CREDIT.
 * Comptes de contra-solde (amort. cumulé, provisions, escomptes, dividendes) inversés.
 */
export const CHART_ACCOUNTS: ChartAccount[] = [
  // ── ACTIF (1000–1999)
  { numero: "1000", nom: "Encaisse — compte courant", type: "ACTIF", sousType: "Trésorerie", soldeNormal: "DEBIT" },
  { numero: "1010", nom: "Petite caisse", type: "ACTIF", sousType: "Trésorerie", soldeNormal: "DEBIT" },
  { numero: "1050", nom: "Compte d'épargne / réserve", type: "ACTIF", sousType: "Trésorerie", soldeNormal: "DEBIT" },
  { numero: "1100", nom: "Comptes clients", type: "ACTIF", sousType: "Débiteurs", soldeNormal: "DEBIT" },
  { numero: "1190", nom: "Provision pour créances douteuses", type: "ACTIF", sousType: "Débiteurs (contra)", soldeNormal: "CREDIT" },
  { numero: "1200", nom: "Retenues contractuelles à recevoir", type: "ACTIF", sousType: "Débiteurs", soldeNormal: "DEBIT" },
  { numero: "1300", nom: "CTI — TPS à recevoir", type: "ACTIF", sousType: "Taxes à recevoir", soldeNormal: "DEBIT" },
  { numero: "1310", nom: "RTI — TVQ à recevoir", type: "ACTIF", sousType: "Taxes à recevoir", soldeNormal: "DEBIT" },
  { numero: "1400", nom: "Stock de matériaux", type: "ACTIF", sousType: "Stocks", soldeNormal: "DEBIT" },
  { numero: "1450", nom: "Travaux en cours (TEC)", type: "ACTIF", sousType: "Stocks", soldeNormal: "DEBIT" },
  { numero: "1480", nom: "Frais payés d'avance", type: "ACTIF", sousType: "Actif court terme", soldeNormal: "DEBIT" },
  { numero: "1500", nom: "Matériel roulant (camions)", type: "ACTIF", sousType: "Immobilisations", soldeNormal: "DEBIT" },
  { numero: "1505", nom: "Amortissement cumulé — Matériel roulant", type: "ACTIF", sousType: "Immobilisations (contra)", soldeNormal: "CREDIT" },
  { numero: "1520", nom: "Machinerie et équipement lourd", type: "ACTIF", sousType: "Immobilisations", soldeNormal: "DEBIT" },
  { numero: "1525", nom: "Amortissement cumulé — Machinerie", type: "ACTIF", sousType: "Immobilisations (contra)", soldeNormal: "CREDIT" },
  { numero: "1540", nom: "Outillage", type: "ACTIF", sousType: "Immobilisations", soldeNormal: "DEBIT" },
  { numero: "1545", nom: "Amortissement cumulé — Outillage", type: "ACTIF", sousType: "Immobilisations (contra)", soldeNormal: "CREDIT" },
  { numero: "1560", nom: "Mobilier et matériel de bureau", type: "ACTIF", sousType: "Immobilisations", soldeNormal: "DEBIT" },
  { numero: "1565", nom: "Amortissement cumulé — Mobilier de bureau", type: "ACTIF", sousType: "Immobilisations (contra)", soldeNormal: "CREDIT" },
  { numero: "1580", nom: "Matériel informatique", type: "ACTIF", sousType: "Immobilisations", soldeNormal: "DEBIT" },
  { numero: "1585", nom: "Amortissement cumulé — Informatique", type: "ACTIF", sousType: "Immobilisations (contra)", soldeNormal: "CREDIT" },

  // ── PASSIF (2000–2999)
  { numero: "2000", nom: "Comptes fournisseurs", type: "PASSIF", sousType: "Créditeurs", soldeNormal: "CREDIT" },
  { numero: "2050", nom: "Carte de crédit à payer", type: "PASSIF", sousType: "Court terme", soldeNormal: "CREDIT" },
  { numero: "2100", nom: "Retenues contractuelles à payer", type: "PASSIF", sousType: "Court terme", soldeNormal: "CREDIT" },
  { numero: "2150", nom: "Salaires à payer", type: "PASSIF", sousType: "Paie", soldeNormal: "CREDIT" },
  { numero: "2160", nom: "Vacances à payer", type: "PASSIF", sousType: "Paie", soldeNormal: "CREDIT" },
  { numero: "2200", nom: "TPS à percevoir (sur ventes)", type: "PASSIF", sousType: "Taxe de vente", soldeNormal: "CREDIT" },
  { numero: "2210", nom: "TVQ à percevoir (sur ventes)", type: "PASSIF", sousType: "Taxe de vente", soldeNormal: "CREDIT" },
  { numero: "2300", nom: "DAS fédérales à payer", type: "PASSIF", sousType: "Paie", soldeNormal: "CREDIT" },
  { numero: "2310", nom: "DAS provinciales à payer", type: "PASSIF", sousType: "Paie", soldeNormal: "CREDIT" },
  { numero: "2320", nom: "CNESST à payer", type: "PASSIF", sousType: "Paie", soldeNormal: "CREDIT" },
  { numero: "2500", nom: "Marge de crédit", type: "PASSIF", sousType: "Dette", soldeNormal: "CREDIT", actif: false },
  { numero: "2600", nom: "Emprunt — équipement (court terme)", type: "PASSIF", sousType: "Dette", soldeNormal: "CREDIT", actif: false },
  { numero: "2700", nom: "Dette à long terme", type: "PASSIF", sousType: "Dette", soldeNormal: "CREDIT", actif: false },
  { numero: "2750", nom: "Obligations locatives", type: "PASSIF", sousType: "Dette", soldeNormal: "CREDIT", actif: false },
  { numero: "2900", nom: "Impôts sur le revenu à payer", type: "PASSIF", sousType: "Dette fiscale", soldeNormal: "CREDIT" },

  // ── CAPITAUX PROPRES (3000–3999)
  { numero: "3000", nom: "Capital-actions", type: "CAPITAUX", sousType: "Capital", soldeNormal: "CREDIT" },
  { numero: "3100", nom: "Surplus d'apport", type: "CAPITAUX", sousType: "Capital", soldeNormal: "CREDIT" },
  { numero: "3200", nom: "Bénéfices non répartis", type: "CAPITAUX", sousType: "Résultats", soldeNormal: "CREDIT" },
  { numero: "3500", nom: "Dividendes déclarés", type: "CAPITAUX", sousType: "Distributions (contra)", soldeNormal: "DEBIT" },
  { numero: "3900", nom: "Résultat de l'exercice", type: "CAPITAUX", sousType: "Résultats", soldeNormal: "CREDIT" },

  // ── PRODUITS (4000–4999)
  { numero: "4000", nom: "Revenus — Aménagement paysager", type: "PRODUITS", sousType: "Ventes", soldeNormal: "CREDIT" },
  { numero: "4010", nom: "Revenus — Excavation", type: "PRODUITS", sousType: "Ventes", soldeNormal: "CREDIT" },
  { numero: "4020", nom: "Revenus — Pavage", type: "PRODUITS", sousType: "Ventes", soldeNormal: "CREDIT" },
  { numero: "4030", nom: "Revenus — Construction générale", type: "PRODUITS", sousType: "Ventes", soldeNormal: "CREDIT" },
  { numero: "4090", nom: "Revenus — Autres", type: "PRODUITS", sousType: "Ventes", soldeNormal: "CREDIT" },
  { numero: "4800", nom: "Escomptes sur ventes", type: "PRODUITS", sousType: "Ventes (contra)", soldeNormal: "DEBIT" },
  { numero: "4900", nom: "Autres produits (intérêts, gains)", type: "PRODUITS", sousType: "Autres produits", soldeNormal: "CREDIT" },

  // ── COÛT DES TRAVAUX (5000–5999) — coûts directs (job costing)
  { numero: "5000", nom: "Matériaux", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },
  { numero: "5050", nom: "Main-d'œuvre directe — chantier", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },
  { numero: "5060", nom: "Charges sociales sur M.O. directe", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },
  { numero: "5100", nom: "Sous-traitance", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },
  { numero: "5150", nom: "Location d'équipement et de machinerie", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },
  { numero: "5200", nom: "Carburant et lubrifiants — équipement", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },
  { numero: "5250", nom: "Disposition / conteneurs / site", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },
  { numero: "5300", nom: "Permis, cautionnements et frais de chantier", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },
  { numero: "5350", nom: "Petits outils et fournitures de chantier", type: "CHARGES", sousType: "Coût des travaux", soldeNormal: "DEBIT" },

  // ── CHARGES D'EXPLOITATION (6000–6999)
  { numero: "6000", nom: "Salaires — administration", type: "CHARGES", sousType: "Personnel", soldeNormal: "DEBIT" },
  { numero: "6010", nom: "Charges sociales — administration", type: "CHARGES", sousType: "Personnel", soldeNormal: "DEBIT" },
  { numero: "6100", nom: "Carburant — véhicules", type: "CHARGES", sousType: "Véhicules", soldeNormal: "DEBIT" },
  { numero: "6110", nom: "Entretien et réparations — véhicules", type: "CHARGES", sousType: "Véhicules", soldeNormal: "DEBIT" },
  { numero: "6120", nom: "Immatriculation et assurances — véhicules", type: "CHARGES", sousType: "Véhicules", soldeNormal: "DEBIT" },
  { numero: "6200", nom: "Loyer", type: "CHARGES", sousType: "Bureau et administration", soldeNormal: "DEBIT" },
  { numero: "6210", nom: "Électricité et chauffage", type: "CHARGES", sousType: "Bureau et administration", soldeNormal: "DEBIT" },
  { numero: "6220", nom: "Télécommunications et internet", type: "CHARGES", sousType: "Bureau et administration", soldeNormal: "DEBIT" },
  { numero: "6230", nom: "Fournitures de bureau", type: "CHARGES", sousType: "Bureau et administration", soldeNormal: "DEBIT" },
  { numero: "6240", nom: "Logiciels et abonnements", type: "CHARGES", sousType: "Bureau et administration", soldeNormal: "DEBIT" },
  { numero: "6250", nom: "Assurances — entreprise et responsabilité", type: "CHARGES", sousType: "Bureau et administration", soldeNormal: "DEBIT" },
  { numero: "6300", nom: "Honoraires professionnels", type: "CHARGES", sousType: "Services professionnels", soldeNormal: "DEBIT" },
  { numero: "6310", nom: "Frais bancaires et de carte", type: "CHARGES", sousType: "Frais financiers", soldeNormal: "DEBIT" },
  { numero: "6320", nom: "Intérêts et frais de financement", type: "CHARGES", sousType: "Frais financiers", soldeNormal: "DEBIT" },
  { numero: "6330", nom: "Publicité et marketing", type: "CHARGES", sousType: "Vente et marketing", soldeNormal: "DEBIT" },
  { numero: "6340", nom: "Frais de représentation (50 % déduct.)", type: "CHARGES", sousType: "Vente et marketing", soldeNormal: "DEBIT" },
  { numero: "6350", nom: "Formation et cotisations (RBQ, etc.)", type: "CHARGES", sousType: "Personnel", soldeNormal: "DEBIT" },
  { numero: "6400", nom: "Créances douteuses (dotation)", type: "CHARGES", sousType: "Autres charges", soldeNormal: "DEBIT" },
  { numero: "6500", nom: "Amortissement — immobilisations", type: "CHARGES", sousType: "Amortissement", soldeNormal: "DEBIT" },
  { numero: "6900", nom: "Frais divers", type: "CHARGES", sousType: "Autres charges", soldeNormal: "DEBIT" },

  // ── AUTRES (7000–7999)
  { numero: "7000", nom: "Impôts sur le revenu", type: "CHARGES", sousType: "Impôts", soldeNormal: "DEBIT" },
  { numero: "7100", nom: "Gain/perte sur disposition d'immobilisations", type: "CHARGES", sousType: "Autres", soldeNormal: "DEBIT" },
];

export interface ChartTaxCode {
  code: string;
  nom: string;
  tauxTps: string;
  tauxTvq: string;
  compteTpsAPercevoir?: string;
  compteTpsCti?: string;
  compteTvqAPercevoir?: string;
  compteTvqRti?: string;
}

export const TAUX_TPS = "0.05000";
export const TAUX_TVQ = "0.09975";

/** Comptes « système » utilisés par les comptabilisations automatiques. */
export const COMPTES = {
  CLIENTS: "1100", // Comptes clients (AR)
  FOURNISSEURS: "2000", // Comptes fournisseurs (AP)
  BANQUE: "1000", // Encaisse — compte courant (banque par défaut)
} as const;

export const TAX_CODES: ChartTaxCode[] = [
  {
    code: "TPS_TVQ",
    nom: "TPS 5 % + TVQ 9,975 %",
    tauxTps: TAUX_TPS,
    tauxTvq: TAUX_TVQ,
    compteTpsAPercevoir: "2200",
    compteTpsCti: "1300",
    compteTvqAPercevoir: "2210",
    compteTvqRti: "1310",
  },
  {
    code: "TPS",
    nom: "TPS 5 % seulement",
    tauxTps: TAUX_TPS,
    tauxTvq: "0",
    compteTpsAPercevoir: "2200",
    compteTpsCti: "1300",
  },
  {
    code: "TVQ",
    nom: "TVQ 9,975 % seulement",
    tauxTps: "0",
    tauxTvq: TAUX_TVQ,
    compteTvqAPercevoir: "2210",
    compteTvqRti: "1310",
  },
  { code: "EXONERE", nom: "Exonéré (aucune taxe)", tauxTps: "0", tauxTvq: "0" },
  { code: "HORS_CHAMP", nom: "Hors champ (non taxable)", tauxTps: "0", tauxTvq: "0" },
];
