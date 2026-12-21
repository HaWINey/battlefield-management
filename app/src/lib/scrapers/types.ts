import type { LeadEntrepriseSource } from "@prisma/client";

/** Résultat commun à tous les scrapers (RBQ, REQ, Google Places, sites web). */
export interface ScraperResult {
  companyName: string;
  legalName?: string | null;
  neq?: string | null;
  rbqLicense?: string | null;
  rbqSubcategories?: string[];
  /** Téléphone déjà normalisé en E.164 (+1…). */
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  address?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  source: LeadEntrepriseSource;
}

/** Compteurs d'un run de scraping (journalisés dans ScrapeRun). */
export interface ScrapeStats {
  /** Pages/rangées visitées ou lues. */
  visitees: number;
  /** Résultats retenus après filtres. */
  trouves: number;
  /** Nouveaux leads créés. */
  crees: number;
  /** Doublons fusionnés (champs manquants complétés). */
  fusionnes: number;
  /** Rangées ignorées (invalides, hors filtre). */
  ignores: number;
  erreurs: number;
}

export function statsVides(): ScrapeStats {
  return { visitees: 0, trouves: 0, crees: 0, fusionnes: 0, ignores: 0, erreurs: 0 };
}

/** Étape courante d'un run (pour la barre de progression live). */
export type ScrapePhase = "telechargement" | "analyse" | "import" | "termine" | "erreur";

/** Instantané de progression écrit dans ScrapeRun.stats pendant le run. */
export interface ScrapeProgress {
  phase: ScrapePhase;
  /** Rangées du registre analysées jusqu'ici. */
  visitees: number;
  /** Entreprises retenues (après filtres) jusqu'ici. */
  trouves: number;
  /** Leads importés durant la phase « import ». */
  importes?: number;
  /** Total à importer durant la phase « import ». */
  aImporter?: number;
  crees?: number;
  fusionnes?: number;
  ignores?: number;
  erreurs?: number;
}
