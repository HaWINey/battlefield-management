/**
 * L4-05 — Teinte d'une carte du tableau des leads selon le temps passé dans sa colonne.
 *
 * Fonction pure, sans base : le niveau (ok / bientôt / retard) vient de `etatEtape` (lib/tableau-bord/regles.ts), calculé
 * avec les délais réglables de l'organisation (réglage `tableau-bord:seuils`) ; ici on choisit seulement la teinte de la
 * carte entière et le libellé qui l'accompagne (jamais la couleur seule). Couleurs en jetons (globals.css) : lisibles
 * en clair et en sombre.
 */
import type { LeadStage } from "@prisma/client";
import { SEUILS_DEFAUT, type EtatEtape } from "@/lib/tableau-bord/regles";

export interface StyleCarte {
  niveau: "retard" | "bientot" | null;
  /** Classes à ajouter à la carte (fond + liseré) ; "" = carte inchangée. */
  classe: string;
  /** Libellé court montré sur la carte avec une icône (« En retard de 3 j ») ; null = rien à dire. */
  libelle: string | null;
}

const AUCUN: StyleCarte = { niveau: null, classe: "", libelle: null };

/** Carte en retard : fond rouge pâle + liseré ; bientôt : liseré orange seulement (teinte graduelle). */
export const CLASSE_RETARD = "bg-destructive-doux ring-1 ring-destructive-bord";
export const CLASSE_BIENTOT = "ring-1 ring-warning-bord";

export function styleCarte(
  stage: LeadStage,
  etape: Pick<EtatEtape, "niveau" | "jours" | "raison"> | null | undefined,
  seuils: Partial<Record<LeadStage, number>> = SEUILS_DEFAUT,
): StyleCarte {
  if (!etape?.niveau || etape.niveau === "ok") return AUCUN;
  if (etape.niveau === "bientot") return { niveau: "bientot", classe: CLASSE_BIENTOT, libelle: null };
  const seuil = seuils[stage];
  let libelle: string;
  if (seuil != null) {
    const depasse = Math.max(0, etape.jours - seuil);
    libelle = depasse > 0 ? `En retard de ${depasse} j` : "En retard (délai atteint)";
  } else {
    // RDV booké, Pas sûr, Plus tard : règle par date (RDV passé, rappel dû…), la raison le dit déjà.
    libelle = etape.raison ? `En retard : ${etape.raison}` : "En retard";
  }
  return { niveau: "retard", classe: CLASSE_RETARD, libelle };
}
