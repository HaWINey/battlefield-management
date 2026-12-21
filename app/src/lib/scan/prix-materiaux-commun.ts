/**
 * Scanner de factures — prix des matériaux depuis une facture : types et règles communs au serveur
 * (lib/scan/prix-materiaux.ts) et à l'écran (scanner/prix-recu.tsx). Module neutre (aucun import serveur).
 */
import type { LigneRecu } from "./types";

/** Écart (en %) au-delà duquel le prix de la facture est signalé et la case décochée. */
export const ECART_ALERTE_PCT = 30;

export type ConfiancePrix = "sure" | "probable";

export interface PrixPropose {
  ligne: LigneRecu;
  materialId: string;
  materialNom: string;
  /** Unité du matériau (le prix est PAR unité du matériau, après le facteur de conversion du produit). */
  unite: string;
  /** Prix de la facture par unité du matériau, avant taxes. */
  prixUnitaire: number;
  /** Prix retenu aujourd'hui pour ce matériau chez ce fournisseur (sinon tous fournisseurs) ; null = aucun prix. */
  prixActuel: number | null;
  /** (prixUnitaire − prixActuel) ÷ prixActuel × 100, arrondi à 0,1 ; null sans prix actuel. */
  ecartPct: number | null;
  confiance: ConfiancePrix;
  /** Pourquoi cette correspondance (code produit, déjà associée, nom identique). */
  raison: string;
  /** Vrai si ce prix de cette facture est déjà enregistré (rien à faire). */
  dejaEnregistre: boolean;
}

/** Vrai si la proposition est cochée d'office : sûre, pas déjà enregistrée, écart ≤ 30 %. */
export function cocheeParDefaut(p: Pick<PrixPropose, "confiance" | "ecartPct" | "dejaEnregistre">): boolean {
  return p.confiance === "sure" && !p.dejaEnregistre && !(p.ecartPct != null && Math.abs(p.ecartPct) > ECART_ALERTE_PCT);
}
