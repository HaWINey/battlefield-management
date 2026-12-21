/**
 * Validation STRICTE des options venues du navigateur ou du connecteur (quantités, liste de coupe, contrôle) — PUR.
 * Une valeur hors bornes est refusée avec un message, jamais corrigée en silence.
 */

import type { OptionsQuantites, ZoneCeramiqueMur } from "./quantites";
import type { OptionsCoupe, PieceDemandee } from "./liste-coupe";
import type { MesureControle } from "./controle-installation";
import { cibleValide } from "./controle-installation";
import { CATALOGUE_ELEMENTS, type TypeElementPiece } from "../types";
import type { Pose } from "./calepinage";

export class OptionInvalide extends Error {}

const objet = (v: unknown, nom: string): Record<string, unknown> => {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) throw new OptionInvalide(`${nom} : objet attendu.`);
  return v as Record<string, unknown>;
};
function nombre(v: unknown, nom: string, min: number, max: number): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw new OptionInvalide(`${nom} : nombre entre ${min} et ${max} attendu.`);
  return n;
}
const POSES: readonly Pose[] = ["DROITE", "DECALEE", "DIAGONALE"];

function ceramique(v: unknown, nom: string) {
  const o = objet(v, nom);
  const c = objet(o.carreau, `${nom}.carreau`);
  const largeurMm = nombre(c.largeurMm, `${nom}.carreau.largeurMm`, 10, 3000);
  const longueurMm = nombre(c.longueurMm, `${nom}.carreau.longueurMm`, 10, 3000);
  if (largeurMm === undefined || longueurMm === undefined) throw new OptionInvalide(`${nom} : dimensions du carreau obligatoires (mm).`);
  if (o.pose !== undefined && !POSES.includes(o.pose as Pose)) throw new OptionInvalide(`${nom}.pose : ${POSES.join(", ")}.`);
  if (o.origine !== undefined && o.origine !== "CENTRE" && o.origine !== "COIN") throw new OptionInvalide(`${nom}.origine : CENTRE ou COIN.`);
  return {
    carreau: { largeurMm, longueurMm },
    jointMm: nombre(o.jointMm, `${nom}.jointMm`, 0, 30),
    pose: o.pose as Pose | undefined,
    pertePct: nombre(o.pertePct, `${nom}.pertePct`, 0, 50),
    piCarresParBoite: nombre(o.piCarresParBoite, `${nom}.piCarresParBoite`, 0.1, 200),
    carreauxParBoite: nombre(o.carreauxParBoite, `${nom}.carreauxParBoite`, 1, 10000),
    origine: o.origine as "CENTRE" | "COIN" | undefined,
  };
}

const sansIndefinis = <T extends Record<string, unknown>>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function lireOptionsQuantites(v: unknown): OptionsQuantites {
  const o = objet(v, "options");
  const r: OptionsQuantites = {};
  if (o.peinture !== undefined) {
    const p = objet(o.peinture, "peinture");
    r.peinture = sansIndefinis({ couverturePi2: nombre(p.couverturePi2, "peinture.couverturePi2", 100, 1000), couches: nombre(p.couches, "peinture.couches", 1, 5), pertePct: nombre(p.pertePct, "peinture.pertePct", 0, 50) });
  }
  if (o.gypse !== undefined) {
    const g = objet(o.gypse, "gypse");
    const formats = g.formatsPi === undefined ? undefined : Array.isArray(g.formatsPi) ? g.formatsPi.map((x, i) => nombre(x, `gypse.formatsPi[${i}]`, 4, 16)!) : (() => { throw new OptionInvalide("gypse.formatsPi : liste de longueurs (pi)."); })();
    r.gypse = sansIndefinis({ formatsPi: formats, pertePct: nombre(g.pertePct, "gypse.pertePct", 0, 50), plafond: g.plafond === undefined ? undefined : g.plafond === true });
  }
  if (o.ceramiquePlancher !== undefined) {
    const c = objet(o.ceramiquePlancher, "ceramiquePlancher");
    const sansSous = c.sansSous === undefined ? undefined : Array.isArray(c.sansSous) && c.sansSous.every((t) => typeof t === "string" && t in CATALOGUE_ELEMENTS)
      ? (c.sansSous as TypeElementPiece[]) : (() => { throw new OptionInvalide("ceramiquePlancher.sansSous : types d'éléments."); })();
    r.ceramiquePlancher = sansIndefinis({ ...ceramique(c, "ceramiquePlancher"), sansSous });
  }
  if (o.ceramiqueMur !== undefined) {
    const c = objet(o.ceramiqueMur, "ceramiqueMur");
    if (!Array.isArray(c.zones) || c.zones.length === 0 || c.zones.length > 50) throw new OptionInvalide("ceramiqueMur.zones : 1 à 50 zones { murRef, basMm, hautMm }.");
    const zones: ZoneCeramiqueMur[] = c.zones.map((z, i) => {
      const x = objet(z, `zones[${i}]`);
      if (typeof x.murRef !== "string" || !x.murRef) throw new OptionInvalide(`zones[${i}].murRef obligatoire.`);
      return sansIndefinis({ murRef: x.murRef, basMm: nombre(x.basMm, `zones[${i}].basMm`, 0, 10000), hautMm: x.hautMm === null ? null : nombre(x.hautMm, `zones[${i}].hautMm`, 1, 10000) });
    });
    r.ceramiqueMur = sansIndefinis({ ...ceramique(c, "ceramiqueMur"), zones });
  }
  if (o.largeurCadrageMm !== undefined) r.largeurCadrageMm = nombre(o.largeurCadrageMm, "largeurCadrageMm", 0, 300);
  if (o.demolition !== undefined) {
    const d = objet(o.demolition, "demolition");
    r.demolition = sansIndefinis({ amenagement: d.amenagement === true, plancher: d.plancher === true, foisonnement: nombre(d.foisonnement, "demolition.foisonnement", 1, 3) });
  }
  return r;
}

export interface OptionsListeCoupe extends OptionsCoupe {
  /** Quoi couper parmi les pièces du relevé. Défaut : plinthes et cadrages. */
  inclure: ("plinthes" | "cadrages")[];
  /** Pièces ajoutées à la main (moulures, comptoirs…). */
  piecesEnPlus: PieceDemandee[];
  largeurCadrageMm?: number;
}

export function lireOptionsCoupe(v: unknown): OptionsListeCoupe {
  const o = objet(v, "options");
  const stocksPi = o.stocksPi === undefined ? undefined : Array.isArray(o.stocksPi) && o.stocksPi.length > 0 && o.stocksPi.length <= 8
    ? o.stocksPi.map((x, i) => nombre(x, `stocksPi[${i}]`, 1, 24)!) : (() => { throw new OptionInvalide("stocksPi : 1 à 8 longueurs (pi)."); })();
  const inclure = o.inclure === undefined ? ["plinthes", "cadrages"] as OptionsListeCoupe["inclure"]
    : Array.isArray(o.inclure) && o.inclure.every((x) => x === "plinthes" || x === "cadrages") ? (o.inclure as OptionsListeCoupe["inclure"]) : (() => { throw new OptionInvalide("inclure : plinthes, cadrages."); })();
  const brut = o.piecesEnPlus === undefined ? [] : Array.isArray(o.piecesEnPlus) && o.piecesEnPlus.length <= 300 ? o.piecesEnPlus : (() => { throw new OptionInvalide("piecesEnPlus : 300 pièces au plus."); })();
  const piecesEnPlus: PieceDemandee[] = brut.map((p, i) => {
    const x = objet(p, `piecesEnPlus[${i}]`);
    const libelle = typeof x.libelle === "string" ? x.libelle.trim().slice(0, 120) : "";
    if (!libelle) throw new OptionInvalide(`piecesEnPlus[${i}].libelle obligatoire.`);
    const onglets = nombre(x.onglets, `piecesEnPlus[${i}].onglets`, 0, 2);
    return sansIndefinis({
      libelle,
      longueurMm: Math.round(nombre(x.longueurMm, `piecesEnPlus[${i}].longueurMm`, 1, 30000) ?? (() => { throw new OptionInvalide(`piecesEnPlus[${i}].longueurMm obligatoire.`); })()),
      quantite: nombre(x.quantite, `piecesEnPlus[${i}].quantite`, 1, 500),
      onglets: onglets === undefined ? undefined : (Math.round(onglets) as 0 | 1 | 2),
      jointPermis: x.jointPermis === undefined ? undefined : x.jointPermis === true,
    });
  });
  return sansIndefinis({
    inclure, piecesEnPlus,
    stocksMm: stocksPi?.map((p) => Math.round(p * 304.8)),
    traitMm: nombre(o.traitMm, "traitMm", 0, 10),
    margeBoutMm: nombre(o.margeBoutMm, "margeBoutMm", 0, 300),
    chuteUtileMinMm: nombre(o.chuteUtileMinMm, "chuteUtileMinMm", 0, 3000),
    largeurCadrageMm: nombre(o.largeurCadrageMm, "largeurCadrageMm", 0, 300),
  });
}

export function lireMesuresControle(v: unknown): MesureControle[] {
  if (!Array.isArray(v) || v.length > 500) throw new OptionInvalide("mesures : liste de 500 mesures au plus.");
  return v.map((m, i) => {
    const x = objet(m, `mesures[${i}]`);
    const cible = typeof x.cible === "string" ? x.cible.trim() : "";
    if (!cibleValide(cible)) throw new OptionInvalide(`mesures[${i}].cible invalide (mur:<ref>, hauteur:<ref>, plafond, element:<ref>:<champ>, diagonale:<ref>:<ref>).`);
    const mm = nombre(x.mm, `mesures[${i}].mm`, 0, 100000);
    if (mm === undefined) throw new OptionInvalide(`mesures[${i}].mm obligatoire.`);
    return { cible, mm: Math.round(mm) };
  });
}
