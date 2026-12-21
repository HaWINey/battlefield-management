/**
 * Fiche de mesures (FichePiece : murs + éléments, en mm) → coquille du configurateur (po).
 * Le configurateur ne duplique pas la fiche : il en tire la coquille au départ. Les mesures « à confirmer »
 * (estimées ou manquantes) sont marquées `aConfirmer` (pointillé dans l'éditeur).
 * Module PUR (le chargement de la fiche se fait à côté).
 */

import { MOULURES_OFFERTES_DEFAUT } from "./scene/moulures-liste";
import { calculerPlan, type PlanCalcule } from "@/lib/fiches/geometrie";
import type { ElementSaisie, FicheSaisie, TypeElementPiece } from "@/lib/fiches/types";
import type { ConfigScene, Module, Mur, Ouverture, Point } from "./scene/schema";
import { vuesParDefaut } from "./scene/vues";

const MM = 25.4;
const po = (mm: number) => Math.round((mm / MM) * 10) / 10;

export const FINIS_DEFAUT: ConfigScene["finis"] = {
  armoiresHaut: { catalogue: "armoires", defaut: "blanc-pur" },
  armoiresBas: { catalogue: "armoires", defaut: "blanc-pur" },
  comptoir: { catalogue: "comptoirs", defaut: "quartz-blanc-pur" },
  dosseret: { catalogue: "dosserets", defaut: "metro-blanc-3-x-6" },
  poignees: { catalogue: "quincaillerie", defaut: "noir-mat" },
  plancher: { catalogue: "planchers", defaut: "chene-pale" },
  murs: { catalogue: "peinture", defaut: "blanc" },
};

const TYPE_OUVERTURE: Partial<Record<TypeElementPiece, Ouverture["type"]>> = { FENETRE: "fenetre", PORTE: "passage", OUVERTURE: "passage" };

export interface OptionsConversion {
  /** Reprendre aussi l'aménagement existant (armoires, électros…) comme éléments fixes. Défaut : non (coquille seule). */
  avecAmenagement?: boolean;
  titreClient?: string;
}

export interface ResultatConversion {
  scene: ConfigScene;
  /** Ce qui n'a pas pu être repris (à poser à la main ou par une note). */
  ignores: string[];
}

function idMur(ref: string) { return `m-${ref}`; }

export function sceneDepuisFiche(fiche: FicheSaisie, opts: OptionsConversion = {}, plan: PlanCalcule = calculerPlan(fiche)): ResultatConversion {
  const ignores: string[] = [];
  const plafond = fiche.hauteurPlafond.mm ? po(fiche.hauteurPlafond.mm) : 96;
  const saisie = new Map(fiche.elements.map((e) => [e.ref, e]));

  const murs: Mur[] = plan.murs.map((m) => ({
    id: idMur(m.ref),
    de: [po(m.debut[0]), po(m.debut[1])] as Point,
    a: [po(m.fin[0]), po(m.fin[1])] as Point,
    ...(m.etat !== "CONFIRMEE" ? { aConfirmer: true } : {}),
  }));
  const parRef = new Map(plan.murs.map((m, i) => [m.ref, murs[i]]));

  const elementsFixes: Module[] = [];
  for (const e of plan.elements) {
    const s: ElementSaisie | undefined = saisie.get(e.ref);
    const mur = e.murRef ? parRef.get(e.murRef) : undefined;
    const typeOuv = TYPE_OUVERTURE[e.type];
    if (typeOuv) {
      if (!mur) { ignores.push(`${e.libelle} sans mur`); continue; }
      const allegeMm = s?.hauteurSol.mm ?? (e.type === "FENETRE" ? 915 : 0);
      const hauteurMm = s?.hauteur.mm ?? (e.type === "FENETRE" ? 1220 : 2030);
      const o: Ouverture = { type: e.type === "PORTE" ? "passage" : typeOuv, debut: po(e.positionMm), largeur: po(e.largeurMm), allege: po(allegeMm), hauteur: Math.min(po(hauteurMm), plafond - po(allegeMm)) };
      (mur.ouvertures ??= []).push(o);
      continue;
    }
    if (!opts.avecAmenagement) continue;
    const m = moduleDe(e.type, e.ref, mur, e, s);
    if (m) elementsFixes.push(m); else ignores.push(e.libelle);
  }
  for (const e of plan.nonPlaces) ignores.push(`${e.nom ?? e.type} (non placé)`);

  // plancher : polygone des débuts de murs
  const poly = murs.map((m) => m.de);
  const pieces = poly.length >= 3 ? [{ id: "piece", nom: fiche.nom || "Pièce", polygone: poly, plancher: "plancher" as const }] : [];
  const base = { pieces, murs };
  const scene: ConfigScene = {
    version: 1,
    unite: "po",
    plafond,
    pieces,
    murs,
    elementsFixes,
    zones: [],
    finis: FINIS_DEFAUT,
    styles: { finitionPeinture: { defaut: "velours" }, formePoignees: { defaut: "barre" }, styleArmoires: { defaut: "shaker" }, poseDosseret: { defaut: "origine" }, posePlancher: { defaut: "origine" },
      formatDosseret: { defaut: "origine" }, jointDosseret: { defaut: "assorti" }, largeurJointDosseret: { defaut: "origine" }, hauteurDosseret: { defaut: "origine" },
      formatPlancher: { defaut: "origine" }, jointPlancher: { defaut: "assorti" }, largeurJointPlancher: { defaut: "origine" },
      styleLuminaires: { defaut: "globe" }, finiLuminaires: { defaut: "noir" }, nombreLuminaires: { defaut: "origine" }, encastres: { defaut: "non" },
      styleTabourets: { defaut: "classique" }, finiTabourets: { defaut: "naturel" }, nombreTabourets: { defaut: "origine" }, styleChaises: { defaut: "classique" }, finiChaises: { defaut: "naturel" },
      // éclairage des armoires (scene/eclairage-armoires.ts) : défauts = rendu d'avant
      lumiereSousHauts: { defaut: "ruban" }, temperatureDel: { defaut: "3000" }, lumiereCorniche: { defaut: "non" }, lumierePlinthe: { defaut: "non" }, lumiereInterieur: { defaut: "non" }, interrupteurDel: { defaut: "mural" },
      ...MOULURES_OFFERTES_DEFAUT,
      typeCoinBas: { defaut: "origine" }, typeCoinHaut: { defaut: "origine" },
      // fini du carreau, évier, robinet, électros (2026-12-04) : défauts = rendu du carreau, évier simple inox, col de cygne
      finiCarreauDosseret: { defaut: "origine" }, finiCarreauPlancher: { defaut: "origine" },
      typeEvier: { defaut: "simple" }, poseEvier: { defaut: "sousComptoir" }, couleurEvier: { defaut: "inox" },
      styleRobinet: { defaut: "colDeCygne" }, finiRobinet: { defaut: "poignees" }, finiElectros: { defaut: "inox" } },
    vues: vuesParDefaut(base),
    client: { titre: opts.titreClient ?? fiche.nom ?? "Votre projet", sousTitre: "Votre projet de rénovation" },
  };
  return { scene, ignores };
}

/** Aménagement existant → module (approximation : à corriger par notes). */
function moduleDe(type: TypeElementPiece, ref: string, mur: Mur | undefined, e: PlanCalcule["elements"][number], s?: ElementSaisie): Module | null {
  const id = `exist-${ref}`;
  const de = po(e.positionMm), a = po(e.positionMm + e.largeurMm), profondeur = po(e.profondeurMm);
  const surMur = mur ? { mur: mur.id, de, a } : null;
  const xs = e.coins.map((c) => c[0]), ys = e.coins.map((c) => c[1]);
  const libre = { x: po(Math.min(...xs)), y: po(Math.min(...ys)), w: po(Math.max(...xs) - Math.min(...xs)), d: po(Math.max(...ys) - Math.min(...ys)) };
  switch (type) {
    case "ARMOIRE_BASSE": return surMur ? { type: "armoireBas", id, ...surMur, profondeur } : null;
    case "ARMOIRE_HAUTE": return surMur ? { type: "armoireHaut", id, ...surMur, profondeur, ...(s?.hauteurSol.mm ? { z: po(s.hauteurSol.mm) } : {}) } : null;
    case "GARDE_MANGER": return surMur ? { type: "colonne", id, ...surMur, profondeur } : null;
    case "EVIER": return surMur ? { type: "evier", id, ...surMur, profondeur } : null;
    case "LAVE_VAISSELLE": return surMur ? { type: "laveVaisselle", id, ...surMur, profondeur } : null;
    case "CUISINIERE": return surMur ? { type: "cuisiniere", id, ...surMur, profondeur } : null;
    case "HOTTE": return surMur ? { type: "hotteCheminee", id, ...surMur, profondeur: Math.min(profondeur || 20, 21) } : null;
    case "REFRIGERATEUR": return { type: "boite", id, ...libre, h: s?.hauteur.mm ? po(s.hauteur.mm) : 70, materiau: "inox" };
    case "VANITE": return surMur ? { type: "vanite", id, ...surMur, profondeur } : null;
    case "TOILETTE": return surMur ? { type: "toilette", id, ...surMur, profondeur } : null;
    case "BAIN": return { type: "boite", id, ...libre, h: 20, materiau: "blanc" };
    case "DOUCHE": return { type: "boite", id, ...libre, h: 2, materiau: "ceramique" };
    case "ILOT": return { type: "ilot", id, ...libre, face: "y-" };
    case "PENINSULE": return { type: "peninsule", id, ...libre, face: "y-" };
    default: return null;
  }
}
