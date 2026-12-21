/**
 * Plan de maison — avant / après des travaux (plan mesures-reekon, § 8). PUR.
 *
 * À partir du STATUT des murs (EXISTANT, À DÉMOLIR, À CONSTRUIRE) :
 *  - vue « avant »     = existants + à démolir (ce qu'on trouve en arrivant) ;
 *  - vue « après »     = existants + à construire (ce qu'on livre) ;
 *  - vue « superposé » = tout, chacun dans son style (à démolir en rouge, à construire en vert).
 * Et le bilan : pieds linéaires démolis et construits, ouvertures créées et fermées.
 *
 * Ouvertures : une porte, fenêtre ou ouverture prend son statut PROPRE s'il est saisi (champ facultatif,
 * voir ElementEtendu dans commun.ts) ; sinon celui de son mur quand le mur est à construire (une ouverture
 * dans un mur neuf est créée). Une ouverture dans un mur à démolir part avec le mur : elle n'est pas
 * « fermée », elle est comptée à part.
 */

import { arcDeMur } from "../forme";
import type { ElementSaisie, FicheSaisie, StatutMur, TypeElementPiece } from "../types";
import { MM_PAR_PI, statutPropre } from "./commun";
import type { MurCommun, PairePorte } from "./assemblage";

export type ModeVue = "avant" | "apres" | "superpose";
export type StyleTrait = "existant" | "demolir" | "construire";

export const LIBELLE_MODE_VUE: Record<ModeVue, string> = { avant: "Avant", apres: "Après", superpose: "Superposé" };

const OUVERTURES: ReadonlySet<TypeElementPiece> = new Set(["PORTE", "FENETRE", "OUVERTURE"]);
export const estOuvertureDeMur = (t: TypeElementPiece): boolean => OUVERTURES.has(t);

/** Style d'un mur (ou d'une ouverture) de ce statut dans cette vue ; null = absent de la vue. */
export function styleDansVue(statut: StatutMur | null | undefined, mode: ModeVue): StyleTrait | null {
  const s = statut ?? "EXISTANT";
  if (s === "EXISTANT") return "existant";
  if (s === "A_DEMOLIR") return mode === "apres" ? null : "demolir";
  return mode === "avant" ? null : "construire";
}

/** Statut effectif d'un élément : le sien s'il est saisi, sinon « à construire » s'il est dans un mur neuf. */
export function statutElement(e: ElementSaisie, statutMur: StatutMur | null | undefined): StatutMur {
  const propre = statutPropre(e);
  if (propre) return propre;
  return statutMur === "A_CONSTRUIRE" ? "A_CONSTRUIRE" : "EXISTANT";
}

export interface VueSaisie {
  /** ref du mur → style (null = pas dans cette vue). */
  murs: Map<string, StyleTrait | null>;
  /** ref de l'élément → style (null = pas dans cette vue). */
  elements: Map<string, StyleTrait | null>;
}

/** Ce qui paraît, et comment, dans une vue d'une pièce. */
export function vueSaisie(s: FicheSaisie, mode: ModeVue): VueSaisie {
  const statutMur = new Map(s.murs.map((m) => [m.ref, m.statut ?? "EXISTANT"] as const));
  const murs = new Map<string, StyleTrait | null>();
  for (const m of s.murs) murs.set(m.ref, styleDansVue(m.statut, mode));
  const elements = new Map<string, StyleTrait | null>();
  for (const e of s.elements) {
    const sm = e.murRef ? statutMur.get(e.murRef) : undefined;
    // Un élément suit son mur : absent si le mur est absent de la vue.
    if (e.murRef && murs.get(e.murRef) === null) { elements.set(e.ref, null); continue; }
    const st = statutElement(e, sm);
    // Ce qui est posé dans un mur à démolir part avec lui.
    elements.set(e.ref, styleDansVue(sm === "A_DEMOLIR" && st === "EXISTANT" ? "A_DEMOLIR" : st, mode));
  }
  return { murs, elements };
}

export interface LigneBilanMur {
  ref: string;
  nom: string;
  statut: "A_DEMOLIR" | "A_CONSTRUIRE";
  /** Longueur (mm) ; null = pas mesurée. Mur courbe : longueur de l'arc. */
  longueurMm: number | null;
}

export interface LigneBilanOuverture {
  ref: string;
  type: TypeElementPiece;
  nom: string;
  murRef: string | null;
  largeurMm: number | null;
}

export interface BilanAvantApres {
  demoliMm: number;
  construitMm: number;
  demoliPiLin: number;
  construitPiLin: number;
  /** Murs à démolir ou à construire dont la longueur manque (pas comptés dans les totaux). */
  longueursInconnues: number;
  murs: LigneBilanMur[];
  ouverturesCreees: LigneBilanOuverture[];
  ouverturesFermees: LigneBilanOuverture[];
  /** Ouvertures qui disparaissent avec leur mur démoli. */
  ouverturesRetireesAvecMur: LigneBilanOuverture[];
}

const piLin = (mm: number) => Math.round((mm / MM_PAR_PI) * 10) / 10;

function longueurMur(m: FicheSaisie["murs"][number]): number | null {
  if (m.longueur.mm === null) return null;
  return m.flecheMm ? Math.round(arcDeMur(m.longueur.mm, m.flecheMm).longueurMm) : m.longueur.mm;
}

/** Bilan d'une pièce. */
export function bilanAvantApres(s: FicheSaisie): BilanAvantApres {
  const b: BilanAvantApres = {
    demoliMm: 0, construitMm: 0, demoliPiLin: 0, construitPiLin: 0, longueursInconnues: 0,
    murs: [], ouverturesCreees: [], ouverturesFermees: [], ouverturesRetireesAvecMur: [],
  };
  s.murs.forEach((m, i) => {
    if (m.statut !== "A_DEMOLIR" && m.statut !== "A_CONSTRUIRE") return;
    if (m.genre === "OUVERT") return; // une limite ouverte n'a rien à démolir ni à bâtir
    const L = longueurMur(m);
    b.murs.push({ ref: m.ref, nom: m.nom || `Mur ${i + 1}`, statut: m.statut, longueurMm: L });
    if (L === null) { b.longueursInconnues++; return; }
    if (m.statut === "A_DEMOLIR") b.demoliMm += L;
    else b.construitMm += L;
  });
  const statutMur = new Map(s.murs.map((m) => [m.ref, m.statut ?? "EXISTANT"] as const));
  for (const e of s.elements) {
    if (!OUVERTURES.has(e.type)) continue;
    const sm = e.murRef ? statutMur.get(e.murRef) : undefined;
    const ligne: LigneBilanOuverture = { ref: e.ref, type: e.type, nom: e.nom || (e.type === "PORTE" ? "Porte" : e.type === "FENETRE" ? "Fenêtre" : "Ouverture"), murRef: e.murRef, largeurMm: e.largeur.mm };
    if (sm === "A_DEMOLIR") { b.ouverturesRetireesAvecMur.push(ligne); continue; }
    const st = statutElement(e, sm);
    if (st === "A_CONSTRUIRE") b.ouverturesCreees.push(ligne);
    else if (st === "A_DEMOLIR") b.ouverturesFermees.push(ligne);
  }
  b.demoliPiLin = piLin(b.demoliMm);
  b.construitPiLin = piLin(b.construitMm);
  return b;
}

export interface PieceBilan { pieceId: string; saisie: FicheSaisie }

export interface BilanAvantApresEtage extends BilanAvantApres {
  parPiece: { pieceId: string; bilan: BilanAvantApres }[];
  /** Longueur retirée des totaux parce qu'un même mur commun est compté par les deux pièces (mm). */
  doublonsRetiresMm: number;
}

/**
 * Bilan d'un étage : somme des pièces, SANS compter deux fois un mur commun (même statut des deux côtés :
 * la portion partagée n'est comptée qu'une fois) ni une porte vue des deux côtés.
 */
export function bilanAvantApresEtage(pieces: readonly PieceBilan[], communs: readonly MurCommun[] = [], paires: readonly PairePorte[] = []): BilanAvantApresEtage {
  const parPiece = pieces.map((p) => ({ pieceId: p.pieceId, bilan: bilanAvantApres(p.saisie) }));
  const statutDe = new Map<string, StatutMur>();
  const mesure = new Set<string>();
  for (const p of pieces) for (const m of p.saisie.murs) {
    statutDe.set(`${p.pieceId}|${m.ref}`, m.statut ?? "EXISTANT");
    if (m.longueur.mm !== null && m.genre !== "OUVERT") mesure.add(`${p.pieceId}|${m.ref}`);
  }
  const total: BilanAvantApresEtage = {
    demoliMm: 0, construitMm: 0, demoliPiLin: 0, construitPiLin: 0, longueursInconnues: 0,
    murs: [], ouverturesCreees: [], ouverturesFermees: [], ouverturesRetireesAvecMur: [], parPiece, doublonsRetiresMm: 0,
  };
  for (const { bilan } of parPiece) {
    total.demoliMm += bilan.demoliMm;
    total.construitMm += bilan.construitMm;
    total.longueursInconnues += bilan.longueursInconnues;
    total.murs.push(...bilan.murs);
    total.ouverturesCreees.push(...bilan.ouverturesCreees);
    total.ouverturesFermees.push(...bilan.ouverturesFermees);
    total.ouverturesRetireesAvecMur.push(...bilan.ouverturesRetireesAvecMur);
  }
  for (const c of communs) {
    const sa = statutDe.get(`${c.a.pieceId}|${c.a.murRef}`), sb = statutDe.get(`${c.b.pieceId}|${c.b.murRef}`);
    // Comptée des deux côtés seulement si les deux murs sont mesurés (sinon un seul l'a compté).
    if (sa !== sb || !mesure.has(`${c.a.pieceId}|${c.a.murRef}`) || !mesure.has(`${c.b.pieceId}|${c.b.murRef}`)) continue;
    if (sa === "A_DEMOLIR") { total.demoliMm -= c.longueurMm; total.doublonsRetiresMm += c.longueurMm; }
    else if (sa === "A_CONSTRUIRE") { total.construitMm -= c.longueurMm; total.doublonsRetiresMm += c.longueurMm; }
  }
  // Une porte appariée des deux côtés n'est comptée qu'une fois (on retire celle du côté B).
  const cotesB = new Set(paires.filter((p) => p.a && p.b).map((p) => `${p.b!.pieceId}|${p.b!.ref}`));
  const refsParPiece = new Map(parPiece.map((x) => [x.pieceId, x.bilan]));
  const enDouble = (liste: LigneBilanOuverture[]) => {
    const retirer = new Set<LigneBilanOuverture>();
    for (const [pid, bilan] of refsParPiece) {
      for (const o of [...bilan.ouverturesCreees, ...bilan.ouverturesFermees, ...bilan.ouverturesRetireesAvecMur]) if (cotesB.has(`${pid}|${o.ref}`)) retirer.add(o);
    }
    return liste.filter((o) => !retirer.has(o));
  };
  total.ouverturesCreees = enDouble(total.ouverturesCreees);
  total.ouverturesFermees = enDouble(total.ouverturesFermees);
  total.ouverturesRetireesAvecMur = enDouble(total.ouverturesRetireesAvecMur);
  total.demoliMm = Math.max(0, total.demoliMm);
  total.construitMm = Math.max(0, total.construitMm);
  total.demoliPiLin = piLin(total.demoliMm);
  total.construitPiLin = piLin(total.construitMm);
  return total;
}
