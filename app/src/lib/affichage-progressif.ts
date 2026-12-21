"use client";

import { useEffect, useState } from "react";

/**
 * Affichage progressif d'une longue liste (vitesse, 2026-11-20). Les tableaux de Référencement (1 100 partenaires),
 * Sous-traitants (700), Prospection (1 000) et Ventes rendaient TOUTES leurs lignes d'un coup : 5 à 10 Mo de HTML et
 * 3 à 6 s avant que la page réponde. Seules les `pas` premières lignes (après filtres et recherche, qui portent
 * toujours sur la liste complète) sont rendues ; « Afficher plus » ajoute les suivantes. Changer de filtre revient
 * au premier lot.
 */
export const PAS_AFFICHAGE = 100;

export function lotVisible<T>(liste: readonly T[], limite: number): { visibles: readonly T[]; reste: number } {
  const n = Math.max(0, limite);
  return { visibles: liste.length > n ? liste.slice(0, n) : liste, reste: Math.max(0, liste.length - n) };
}

export function useAffichageProgressif<T>(liste: readonly T[], pas: number = PAS_AFFICHAGE, cleFiltres = "") {
  const [limite, setLimite] = useState(pas);
  useEffect(() => setLimite(pas), [cleFiltres, pas]);
  const { visibles, reste } = lotVisible(liste, limite);
  return {
    visibles,
    reste,
    plus: () => setLimite((l) => l + pas),
    tout: () => setLimite(Number.MAX_SAFE_INTEGER),
  };
}
