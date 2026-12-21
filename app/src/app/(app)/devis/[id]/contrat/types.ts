/**
 * Plan 22 — onglet « Contrat » de la fiche soumission : formes des données passées du composant serveur aux
 * composants client (tout est sérialisable : aucune date, aucune fonction). Module neutre (ni "use client" ni
 * "use server").
 */
import type { SourceProposition } from "@/lib/contrat/types";

export type ResultatContrat = { ok: boolean; error?: string };

/** Suggestion IA d'une clause, telle que l'écran l'affiche. */
export interface SuggestionVue {
  code: string;
  titre: string;
  action: "activer" | "desactiver";
  justification: string;
  /** L'état actuel de la clause correspond déjà à la suggestion. */
  appliquee: boolean;
}

/** Clause du modèle avec sa proposition pour cette soumission. */
export interface ClauseVue {
  code: string;
  section: string;
  titre: string;
  obligatoire: boolean;
  inclure: boolean;
  raison: string;
  source: SourceProposition;
  /** Suggestion IA en attente (pas encore appliquée), s'il y en a une. */
  suggestion: SuggestionVue | null;
}

/** Valeurs détectées et corrections de l'équipe, pour le petit formulaire « Précisions ». */
export interface PrecisionsVue {
  detecte: {
    anneeConstruction: number | null;
    dureeJours: number | null;
    /** null : une correction de l'équipe s'applique déjà, la détection seule n'est pas connue de l'écran. */
    copropriete: { active: boolean; raison: string } | null;
    constructionNeuve: { active: boolean; raison: string } | null;
  };
  corrections: {
    anneeConstruction: number | null;
    copropriete: boolean | null;
    constructionNeuve: boolean | null;
    dureeJours: number | null;
  };
}
