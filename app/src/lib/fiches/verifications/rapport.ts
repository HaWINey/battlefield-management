/**
 * Rapport unique des vérifications d'une fiche (plan mesures-reekon § 7, lot F) — PUR.
 * Agrège géométrie, dégagements, cuisine, salle de bain et les passages évidents (le frigo par les portes d'une
 * cuisine, le bain par celles d'une salle de bain), trie par gravité, donne une note globale et la liste des
 * mesures manquantes qui empêchent une vérification. Les lignes proposées sont regroupées par code, SANS prix.
 */

import { calculerPlan } from "../geometrie";
import { estExterieur, type FicheSaisie } from "../types";
import { fusionnerLignes, RANG_GRAVITE, type Constat, type Domaine, type Gravite, type LigneProposee, type MesureManquante, type ResultatVerification } from "./commun";
import { verifierCuisine, type OptionsCuisine } from "./cuisine";
import { verifierDegagements, type OptionsDegagements } from "./degagements";
import { construireEspace } from "./espace";
import { verifierGeometrie, type OptionsGeometrie } from "./geometrie-piece";
import { OBJETS_COURANTS, passerPorte, portesDeLaFiche } from "./passage";
import { verifierSalleDeBain } from "./salle-de-bain";

/** Points retirés de la note : par constat à corriger, à surveiller, et par mesure manquante (plancher à 0). */
export const PENALITES = { corriger: 15, surveiller: 5, manquante: 3 } as const;

export interface Rapport {
  /** 0 à 100. */
  note: number;
  /** Ton global : le pire constat, ou « surveiller » s'il manque des mesures. */
  ton: Gravite;
  resume: string;
  constats: Constat[];
  manquantes: MesureManquante[];
  /** Toutes les lignes proposées, regroupées par code et unité. */
  lignes: LigneProposee[];
  compte: Record<Gravite, number>;
}

export interface OptionsRapport {
  geometrie?: OptionsGeometrie;
  degagements?: OptionsDegagements;
  cuisine?: OptionsCuisine;
  /** Faux = sans les passages automatiques par les portes de la pièce. */
  passages?: boolean;
}

const ORDRE_DOMAINE: Record<Domaine, number> = { geometrie: 0, degagements: 1, cuisine: 2, "salle-de-bain": 3, passage: 4 };

/** Passages évidents : le plus gros objet de la pièce par chacune de ses portes, porte retirée au besoin. */
function passagesEvidents(fiche: FicheSaisie): ResultatVerification {
  const cle = fiche.type === "CUISINE" ? "frigo-36" : fiche.type === "SALLE_DE_BAIN" ? "bain-60x30" : null;
  const objet = cle ? OBJETS_COURANTS.find((o) => o.cle === cle) : undefined;
  if (!objet) return { constats: [], manquantes: [] };
  const constats: Constat[] = [];
  for (const p of portesDeLaFiche(fiche)) {
    const enPlace = passerPorte(objet, p, false);
    const retiree = enPlace.verdict === "oui" ? enPlace : passerPorte(objet, p, true);
    const gravite: Gravite = retiree.verdict === "non" ? "corriger" : retiree.verdict === "justesse" || enPlace.verdict !== "oui" ? "surveiller" : "ok";
    const phrase = enPlace.verdict === "oui" ? enPlace.phrase : retiree.verdict === "non" ? retiree.phrase : `${retiree.phrase} Il faut retirer la porte.`;
    constats.push({
      id: `passage:${cle}:${p.ref}`, domaine: "passage", gravite,
      titre: `${objet.libelle} par ${p.nom}`,
      phrase,
      details: [
        `Taille type : ${objet.note ?? "à remplacer par le modèle choisi"}`,
        ...(p.hauteurSupposee ? ["Hauteur de la porte non mesurée : 80 po supposés."] : []),
        "Le trajet complet (couloirs, virages, autres portes) se vérifie avec l'outil « Est-ce que ça rentre ? ».",
      ],
      cible: p.cible, valeurMm: retiree.margeMm, lignes: [],
    });
  }
  return { constats, manquantes: [] };
}

export function rapportVerifications(fiche: FicheSaisie, options: OptionsRapport = {}): Rapport {
  if (estExterieur(fiche.type)) {
    return { note: 100, ton: "ok", resume: "Pièce extérieure : vérifications pas encore prévues.", constats: [], manquantes: [], lignes: [], compte: { ok: 0, surveiller: 0, corriger: 0 } };
  }
  const plan = calculerPlan(fiche);
  const espace = construireEspace(fiche, plan);
  const parties: ResultatVerification[] = [
    verifierGeometrie(fiche, options.geometrie),
    verifierDegagements(fiche, options.degagements, espace),
  ];
  if (fiche.type === "CUISINE") parties.push(verifierCuisine(fiche, options.cuisine, plan));
  if (fiche.type === "SALLE_DE_BAIN") parties.push(verifierSalleDeBain(fiche, espace));
  if (options.passages !== false) parties.push(passagesEvidents(fiche));

  const constats = parties.flatMap((p) => p.constats)
    .sort((a, b) => RANG_GRAVITE[a.gravite] - RANG_GRAVITE[b.gravite] || ORDRE_DOMAINE[a.domaine] - ORDRE_DOMAINE[b.domaine]);
  const vus = new Set<string>();
  const manquantes = parties.flatMap((p) => p.manquantes).filter((m) => (vus.has(m.id) ? false : (vus.add(m.id), true)));
  const compte: Record<Gravite, number> = { ok: 0, surveiller: 0, corriger: 0 };
  for (const c of constats) compte[c.gravite]++;
  const note = Math.max(0, 100 - compte.corriger * PENALITES.corriger - compte.surveiller * PENALITES.surveiller - manquantes.length * PENALITES.manquante);
  const ton: Gravite = compte.corriger ? "corriger" : compte.surveiller || manquantes.length ? "surveiller" : "ok";
  const morceaux = [
    compte.corriger ? `${compte.corriger} à corriger` : null,
    compte.surveiller ? `${compte.surveiller} à surveiller` : null,
    manquantes.length ? `${manquantes.length} mesure${manquantes.length > 1 ? "s" : ""} manquante${manquantes.length > 1 ? "s" : ""}` : null,
  ].filter(Boolean);
  const resume = morceaux.length ? morceaux.join(", ") + "." : constats.length ? "Tout est correct." : "Rien à vérifier encore : relevez les murs et les éléments.";
  return { note, ton, resume, constats, manquantes, lignes: fusionnerLignes(constats.flatMap((c) => c.lignes)), compte };
}
