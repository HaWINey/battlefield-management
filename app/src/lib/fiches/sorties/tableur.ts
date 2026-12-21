/**
 * Exports tableur d'une fiche — module PUR. Plan mesures-reekon, § 12.
 *
 * CSV pour Excel en français : séparateur point-virgule, BOM UTF-8 (sinon Excel lit les accents de travers),
 * décimales à la virgule, fin de ligne CRLF. Tables : murs, ouvertures, autres éléments, journal des mesures.
 * Classeur .xlsx (une feuille par table, plus les quantités si on les donne) par la dépendance `xlsx` déjà présente.
 */

import * as XLSX from "xlsx";
import { calculerPlan, type PlanCalcule } from "../geometrie";
import { capDuMur } from "../forme";
import {
  CATALOGUE_ELEMENTS, LIBELLE_ETAT, LIBELLE_GENRE_MUR, LIBELLE_NATURE_MUR, LIBELLE_STATUT_MUR,
  type ElementSaisie, type FicheSaisie, type Mesure,
} from "../types";
import type { Quantite } from "../aval/quantites";

export type Cellule = string | number | null | undefined;
export type Table = Cellule[][];

export const BOM = "﻿";
const MM_PAR_PO = 25.4;

/** Nombre au format d'Excel en français : virgule décimale, aucun séparateur de milliers. */
export function nombreFr(n: number, decimales = 2): string {
  if (!Number.isFinite(n)) return "";
  const r = Math.round(n * 10 ** decimales) / 10 ** decimales;
  return String(r).replace(".", ",");
}

function cellule(v: Cellule): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? nombreFr(v) : v;
  // Guillemets si séparateur, guillemet ou saut de ligne ; une formule (=, +, -, @) est neutralisée par une apostrophe.
  const sur = typeof v === "string" && /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[;"\r\n]/.test(sur) ? `"${sur.replace(/"/g, '""')}"` : sur;
}

/** Table → texte CSV (BOM compris). */
export function versCsv(t: Table): string {
  return BOM + t.map((l) => l.map(cellule).join(";")).join("\r\n") + "\r\n";
}

const po = (mm: number | null) => (mm === null ? null : Math.round((mm / MM_PAR_PO) * 100) / 100);
const etat = (m: Mesure | undefined) => (m ? LIBELLE_ETAT[m.etat] : "");

// ── Tables ───────────────────────────────────────────────────────────────────

export function tableMurs(f: FicheSaisie): Table {
  const t: Table = [["No", "Nom", "Direction / cap (°)", "Longueur (mm)", "Longueur (po)", "État", "Sorte", "Statut", "Nature", "Hauteur propre (mm)", "Épaisseur (mm)", "Hors d'aplomb (mm)", "Flèche (mm)", "Rampant (mm)", "Note"]];
  f.murs.forEach((m, i) => t.push([
    i + 1, m.nom ?? "", `${m.direction} (${Math.round(capDuMur(m) * 10) / 10})`, m.longueur.mm, po(m.longueur.mm), etat(m.longueur),
    LIBELLE_GENRE_MUR[m.genre ?? "PLEIN"], LIBELLE_STATUT_MUR[m.statut ?? "EXISTANT"], m.nature ? LIBELLE_NATURE_MUR[m.nature] : "",
    m.hauteur?.mm ?? null, m.epaisseur?.mm ?? null, m.aplombMm ?? null, m.flecheMm ?? null, m.rampantMm ?? null, m.note ?? "",
  ]));
  return t;
}

const OUVERTURES = new Set(["PORTE", "FENETRE", "OUVERTURE"]);
const nomMur = (f: FicheSaisie, ref: string | null) => {
  const i = ref ? f.murs.findIndex((m) => m.ref === ref) : -1;
  return i < 0 ? "non placé" : `Mur ${i + 1}`;
};

function lignesElements(f: FicheSaisie, filtre: (e: ElementSaisie) => boolean, plan: PlanCalcule): Table {
  const t: Table = [["Type", "Nom", "Mur", "Position (mm)", "Position calculée (mm)", "Largeur (mm)", "Hauteur (mm)", "Profondeur (mm)", "Hauteur du sol (mm)", "État largeur", "État hauteur", "Note"]];
  for (const e of f.elements.filter(filtre)) {
    const p = plan.elements.find((x) => x.ref === e.ref);
    t.push([
      CATALOGUE_ELEMENTS[e.type].libelle, e.nom ?? "", nomMur(f, e.murRef), e.position.mm,
      p && p.murRef && p.etatPosition !== "SCHEMATIQUE" ? Math.round(p.positionMm) : null,
      e.largeur.mm, e.hauteur.mm, e.profondeur.mm, e.hauteurSol.mm, etat(e.largeur), etat(e.hauteur), e.note ?? "",
    ]);
  }
  return t;
}

export const tableOuvertures = (f: FicheSaisie, plan: PlanCalcule = calculerPlan(f)) => lignesElements(f, (e) => OUVERTURES.has(e.type), plan);
export const tableElements = (f: FicheSaisie, plan: PlanCalcule = calculerPlan(f)) => lignesElements(f, (e) => !OUVERTURES.has(e.type), plan);

/** Une prise du journal brut des mesures (MesurePrise). */
export interface LigneJournal {
  cible: string;
  mm: number | null;
  texteBrut?: string | null;
  source: string;
  suite: string;
  appareil?: string | null;
  prisLe: Date | string;
  prisPar?: string | null;
}

/** « mur:<ref> » → « Mur 3 », « element:<ref>:largeur » → « Fenêtre : largeur ». */
export function libelleCible(f: FicheSaisie, cible: string): string {
  const [type, a, b] = cible.split(":");
  if (type === "mur") return nomMur(f, a);
  if (type === "plafond") return "Plafond";
  if (type === "element") {
    const e = f.elements.find((x) => x.ref === a);
    return `${e ? e.nom?.trim() || CATALOGUE_ELEMENTS[e.type].libelle : "Élément retiré"} : ${b ?? ""}`;
  }
  return cible;
}

const dateQuebec = (d: Date | string) => {
  const x = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(x.getTime()) ? "" : new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "short", timeStyle: "medium" }).format(x);
};

export function tableJournal(f: FicheSaisie, journal: LigneJournal[], o: { avecPersonnes?: boolean } = {}): Table {
  const t: Table = [["Quand", "Cible", "Mesure (mm)", "Mesure (po)", "Texte reçu", "Source", "Suite", "Appareil", ...(o.avecPersonnes === false ? [] : ["Par"])]];
  for (const j of journal) t.push([
    dateQuebec(j.prisLe), libelleCible(f, j.cible), j.mm, po(j.mm), j.texteBrut ?? "", j.source, j.suite, j.appareil ?? "",
    ...(o.avecPersonnes === false ? [] : [j.prisPar ?? ""]),
  ]);
  return t;
}

export function tableQuantites(q: Quantite[]): Table {
  return [["Quantité", "Valeur", "Unité", "État", "Confiance (%)", "Détail"], ...q.map((x) => [x.libelle, x.valeur, x.unite, x.etat === "MESUREE" ? "Mesurée" : "Estimée", x.confiance, x.detail ?? ""])];
}

export const csvMurs = (f: FicheSaisie) => versCsv(tableMurs(f));
export const csvOuvertures = (f: FicheSaisie) => versCsv(tableOuvertures(f));
export const csvElements = (f: FicheSaisie) => versCsv(tableElements(f));
export const csvJournal = (f: FicheSaisie, journal: LigneJournal[], o: { avecPersonnes?: boolean } = {}) => versCsv(tableJournal(f, journal, o));

export type TableExport = "murs" | "ouvertures" | "elements" | "journal";
export const TABLES_EXPORT: readonly TableExport[] = ["murs", "ouvertures", "elements", "journal"];

/** Classeur .xlsx (Buffer) : une feuille par table ; les nombres restent des nombres. */
export function classeurReleve(f: FicheSaisie, journal: LigneJournal[], quantites: Quantite[] = [], o: { avecPersonnes?: boolean } = {}): Buffer {
  const plan = calculerPlan(f);
  const wb = XLSX.utils.book_new();
  const feuille = (t: Table) => XLSX.utils.aoa_to_sheet(t.map((l) => l.map((c) => (c === undefined ? null : c))));
  XLSX.utils.book_append_sheet(wb, feuille(tableMurs(f)), "Murs");
  XLSX.utils.book_append_sheet(wb, feuille(tableOuvertures(f, plan)), "Ouvertures");
  XLSX.utils.book_append_sheet(wb, feuille(tableElements(f, plan)), "Éléments");
  XLSX.utils.book_append_sheet(wb, feuille(tableJournal(f, journal, o)), "Journal des mesures");
  if (quantites.length) XLSX.utils.book_append_sheet(wb, feuille(tableQuantites(quantites)), "Quantités");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
