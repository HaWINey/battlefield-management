/**
 * Dossier de plans — résumé des mesures d'une pièce. Module PUR (testé seul).
 * Aucune notion de prix ici : uniquement des mesures et leur état.
 *
 * Les textes évitent les symboles absents de la police Helvetica standard du PDF
 * (flèches, ≈, ◇…) : ils s'afficheraient en carrés vides.
 */

import { CATALOGUE_ELEMENTS, libelleTypePiece, type DirectionMur, type FicheSaisie, type Mesure } from "./types";
import { calculerPlan } from "./geometrie";
import { mmEnTexte, type UniteAffichage } from "./unites";

const DIRECTION: Record<DirectionMur, string> = { E: "vers l'est", S: "vers le sud", O: "vers l'ouest", N: "vers le nord" };

export interface ResumePiece {
  titre: string;
  /** Dimensions hors tout, ou la raison pour laquelle on ne peut pas les donner. */
  dimensions: string;
  plafond: string;
  murs: { total: number; confirmes: number; estimes: number; nonMesures: number };
  lignesMurs: string[];
  elements: number;
  /** Faux si aucun mur n'est mesuré : la pièce n'a PAS de page de plan (jamais un plan tout en « ? »). */
  planPossible: boolean;
}

export function texteMesure(m: Mesure, unite: UniteAffichage): string {
  if (m.mm === null) return "non mesurée";
  return m.etat === "CONFIRMEE" ? `${mmEnTexte(m.mm, unite)} (confirmée)` : `~${mmEnTexte(m.mm, unite)} (estimée)`;
}

export function resumePiece(f: FicheSaisie, unite: UniteAffichage): ResumePiece {
  const etats = f.murs.map((m) => m.longueur.etat);
  const murs = {
    total: f.murs.length,
    confirmes: etats.filter((e) => e === "CONFIRMEE").length,
    estimes: etats.filter((e) => e === "ESTIMEE").length,
    nonMesures: f.murs.filter((m) => m.longueur.mm === null).length,
  };
  const planPossible = f.murs.some((m) => m.longueur.mm !== null);

  let dimensions: string;
  if (!planPossible) dimensions = "Mesures non relevées — aucun plan joint pour cette pièce.";
  else if (murs.nonMesures > 0) dimensions = `Incomplètes : ${murs.nonMesures} mur${murs.nonMesures > 1 ? "s" : ""} sur ${murs.total} non mesuré${murs.nonMesures > 1 ? "s" : ""}.`;
  else {
    const { minX, minY, maxX, maxY } = calculerPlan(f).bornes;
    const txt = `${mmEnTexte(Math.round(maxX - minX), unite)} × ${mmEnTexte(Math.round(maxY - minY), unite)} (hors tout)`;
    dimensions = murs.estimes > 0 ? `~${txt} — en partie estimées` : txt;
  }

  return {
    titre: `${f.nom}${f.nom.trim().toLowerCase() === libelleTypePiece(f.type).toLowerCase() ? "" : ` — ${libelleTypePiece(f.type)}`}`,
    dimensions,
    plafond: f.hauteurPlafond.mm === null ? "non mesurée" : texteMesure(f.hauteurPlafond, unite),
    murs,
    lignesMurs: f.murs.map((m, i) => `Mur ${i + 1}${m.nom?.trim() ? ` « ${m.nom.trim()} »` : ""} (${DIRECTION[m.direction]}) : ${texteMesure(m.longueur, unite)}`),
    elements: f.elements.length,
    planPossible,
  };
}

/** Nom lisible d'un élément (pour les listes du dossier). */
export const nomElement = (e: { nom?: string | null; type: keyof typeof CATALOGUE_ELEMENTS }) => e.nom?.trim() || CATALOGUE_ELEMENTS[e.type].libelle;
