/**
 * Fiche de mesures pour le portail : lignes des vues portail.* → saisie → plan SVG (générateur du CRM,
 * pur). Aucune note interne : les vues n'exposent pas les champs de texte libre.
 */
import { rendrePlanSvg } from "@/lib/fiches/plan-svg";
import { vueVariante, type VarianteSaisie } from "@/lib/fiches/variantes";
import type { ElementSaisie, EtatMesure, FicheSaisie, Mesure, MurSaisie } from "@/lib/fiches/types";
import type { UniteAffichage } from "@/lib/fiches/unites";
import type { DonneesFiche, LigneElement } from "./lecture";

const m = (mm: number | null, etat: string): Mesure => ({ mm, etat: mm === null ? "NON_MESUREE" : (etat as EtatMesure) });

function element(e: LigneElement, murs: ReadonlySet<string>): ElementSaisie {
  const libre = e.x_mm !== null || e.y_mm !== null;
  return {
    ref: e.id,
    type: e.type as ElementSaisie["type"],
    nom: e.nom,
    murRef: e.mur_id && murs.has(e.mur_id) ? e.mur_id : null,
    position: m(e.position_mm, e.position_etat),
    coin: e.coin as ElementSaisie["coin"],
    relation: e.relation as ElementSaisie["relation"],
    referenceRef: e.reference_id,
    x: libre ? m(e.x_mm, e.xy_etat) : undefined,
    y: libre ? m(e.y_mm, e.xy_etat) : undefined,
    rotation: (e.rotation as 0 | 90 | 180 | 270 | null) ?? null,
    largeur: m(e.largeur_mm, e.largeur_etat),
    profondeur: m(e.profondeur_mm, e.profondeur_etat),
    hauteur: m(e.hauteur_mm, e.hauteur_etat),
    hauteurSol: m(e.hauteur_sol_mm, e.hauteur_sol_etat),
    note: null,
  };
}

export interface VuePortail {
  id: string;
  titre: string;
  svg: string;
  /** Variante seulement. */
  finis?: { armoires: string | null; comptoir: string | null; plancher: string | null };
  partirDeZero?: boolean;
  nbProposes?: number;
  nbRetires?: number;
}

export interface FichePortail {
  piece: FicheSaisie;
  vues: VuePortail[];
}

export function construireFiche(d: DonneesFiche, unite: UniteAffichage = "cm"): FichePortail {
  const murs: MurSaisie[] = d.murs.map((x) => ({
    ref: x.id,
    direction: x.direction as MurSaisie["direction"],
    longueur: m(x.longueur_mm, x.longueur_etat),
    nom: x.nom,
    note: null,
  }));
  const refsMurs = new Set(murs.map((x) => x.ref));
  const piece: FicheSaisie = {
    type: d.fiche.type as FicheSaisie["type"],
    nom: d.fiche.nom,
    hauteurPlafond: m(d.fiche.hauteur_plafond_mm, d.fiche.hauteur_plafond_etat),
    notes: null,
    murs,
    elements: d.elements.filter((e) => e.variante_id === null).map((e) => element(e, refsMurs)),
  };
  const vues: VuePortail[] = [{ id: "piece", titre: "Pièce — mesures", svg: rendrePlanSvg(piece, { unite }) }];
  for (const v of d.variantes) {
    const saisie: VarianteSaisie = {
      id: v.id,
      nom: v.nom,
      ordre: v.ordre,
      partirDeZero: v.partir_de_zero,
      finiArmoires: v.fini_armoires,
      finiComptoir: v.fini_comptoir,
      finiPlancher: v.fini_plancher,
      notes: null,
      mursRetires: d.mursRetires.filter((r) => r.variante_id === v.id).map((r) => r.mur_id),
      elementsRetires: d.elementsRetires.filter((r) => r.variante_id === v.id).map((r) => r.element_id),
      elements: d.elements.filter((e) => e.variante_id === v.id).map((e) => element(e, refsMurs)),
    };
    const vue = vueVariante(piece, saisie);
    vues.push({
      id: v.id,
      titre: v.nom,
      svg: rendrePlanSvg(vue.saisie, { unite, mursRetires: vue.mursRetires, elementsProposes: vue.proposes }),
      finis: { armoires: v.fini_armoires, comptoir: v.fini_comptoir, plancher: v.fini_plancher },
      partirDeZero: v.partir_de_zero,
      nbProposes: vue.proposes.size,
      nbRetires: vue.mursRetires.size + vue.masques.size,
    });
  }
  return { piece, vues };
}

export const LIBELLE_ETAT: Record<EtatMesure, string> = {
  CONFIRMEE: "confirmée",
  ESTIMEE: "estimée",
  NON_MESUREE: "non mesurée",
};
