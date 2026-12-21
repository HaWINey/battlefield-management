"use client";

import { createContext, useContext } from "react";

/**
 * Accueil du rôle connecté (L3-02) : `/dashboard` pour le bureau, `/m/jour` pour le terrain, `/projets` pour un chargé de
 * projet… Fourni par `app/(app)/layout.tsx` (valeur de `accueilDuRole(user.role)`, calculée côté serveur) et lu par les
 * pages d'erreur et « Introuvable » du CRM pour leur bouton « Retour à l'accueil ». Seule la chaîne voyage vers le navigateur.
 */
const ContexteAccueil = createContext<string>("/dashboard");

export function FournisseurAccueil({ accueil, children }: { accueil: string; children: React.ReactNode }) {
  return <ContexteAccueil.Provider value={accueil}>{children}</ContexteAccueil.Provider>;
}

/** Chemin de l'accueil du rôle ; `/dashboard` hors du fournisseur. */
export function useAccueil(): string {
  return useContext(ContexteAccueil);
}
