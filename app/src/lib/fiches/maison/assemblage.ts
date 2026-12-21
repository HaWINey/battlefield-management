/**
 * Plan de maison — assemblage des pièces sur un plan d'étage (plan mesures-reekon, § 8). PUR.
 *
 * Chaque pièce vient d'une fiche de mesures : son contour est tiré par lib/fiches/geometrie.ts
 * (calculerPlan), dans le repère de la fiche (origine = début du premier mur). Les murs d'une fiche sont
 * les FACES INTÉRIEURES de la pièce : l'épaisseur du mur part vers l'extérieur. Le placement d'une pièce
 * (x, y en mm, rotation en degrés, miroir) la pose sur l'étage SANS toucher à sa fiche.
 *
 * Ce module :
 *  - place les pièces (contour, murs, portes dans le repère de l'étage) ;
 *  - AIMANTE une pièce qu'on déplace : un mur amené près d'un mur parallèle d'une autre pièce s'y colle à
 *    l'épaisseur de mur commune, puis les coins s'alignent ;
 *  - trouve les MURS COMMUNS (segments partagés, longueur commune, épaisseur lue sur le plan) ;
 *  - vérifie les PORTES entre pièces : une porte sur un mur commun doit exister des deux côtés, à la même
 *    position et de la même largeur (constats avec l'écart en mm) ;
 *  - détecte les CHEVAUCHEMENTS de pièces ;
 *  - fait le bilan d'un étage : aire totale, périmètre extérieur, emprise.
 *
 * Murs courbes : traités par leur corde (l'aire, elle, compte l'arc).
 */

import { calculerPlan } from "../geometrie";
import { correctionCourbes } from "../forme";
import type { CoinMur, FicheSaisie, GenreMur, NatureMur, StatutMur, TypeElementPiece } from "../types";
import { mmEnTexte } from "../unites";
import {
  aireSignee, bornesDe, centroide, charniereDe, fois, longueur, moins, normeDeg, ouvreVersDe, plus, pointDansPolygone, scalaire, statutPropre, unitaire,
  MM2_PAR_PI2, type Bornes, type Point,
} from "./commun";

// ── Constantes nommées ─────────────────────────────────────────────────────────

/** Cloison intérieure courante : colombage 2 x 3 1/2 + gypse 1/2 po des deux côtés = 4 1/2 po. */
export const EPAISSEUR_CLOISON_MM = 114;
/** Mur extérieur courant : colombage 2 x 6 (5 1/2 po) + gypse et revêtement intérieur = 6 1/2 po (sans le parement). */
export const EPAISSEUR_EXTERIEUR_MM = 165;
/** Natures de mur qui prennent l'épaisseur extérieure par défaut. */
const NATURES_EPAISSES: ReadonlySet<NatureMur> = new Set(["EXTERIEUR", "FONDATION", "MITOYEN"]);
/** Distance sous laquelle un mur est attiré par un mur parallèle d'une autre pièce (mm). */
export const SEUIL_AIMANT_MM = 300;
/** Écart d'angle permis pour dire deux murs parallèles (degrés). */
export const TOLERANCE_PARALLELE_DEG = 2;
/** Un mur commun doit se partager sur au moins cette longueur (mm). */
export const LONGUEUR_COMMUNE_MIN_MM = 100;
/** Jeu permis entre deux pièces au-delà de l'épaisseur attendue pour parler encore d'un mur commun (mm). */
export const MARGE_MUR_COMMUN_MM = 150;
/** Écart d'épaisseur toléré sur un mur commun avant de le signaler (mm). */
export const TOLERANCE_EPAISSEUR_MM = 15;
/** Écart de position ou de largeur toléré entre les deux côtés d'une porte (mm, environ 1/2 po). */
export const TOLERANCE_PORTE_MM = 13;
/** Sous cette aire, deux pièces qui se touchent ne « chevauchent » pas (mm², 0,02 m²). */
export const AIRE_CHEVAUCHEMENT_MIN_MM2 = 20_000;

const TYPES_PASSAGE: ReadonlySet<TypeElementPiece> = new Set(["PORTE", "OUVERTURE"]);
const TYPES_DANS_MUR: ReadonlySet<TypeElementPiece> = new Set(["PORTE", "OUVERTURE", "FENETRE"]);

// ── Types ──────────────────────────────────────────────────────────────────────

/** Pose d'une pièce sur l'étage : la fiche est d'abord retournée (miroir gauche-droite), puis tournée, puis déplacée. */
export interface PlacementPiece {
  xMm: number;
  yMm: number;
  /** Degrés, sens horaire à l'écran (comme le cap d'un mur). */
  rotationDeg: number;
  /** Vrai = la pièce est vue en miroir gauche-droite (x → −x dans son propre repère). */
  miroir: boolean;
}

/** Arrondi au mm, sans « −0 ». */
const entier = (v: number): number => Math.round(v) || 0;

export const PLACEMENT_ORIGINE: PlacementPiece = { xMm: 0, yMm: 0, rotationDeg: 0, miroir: false };

export interface MurLocal {
  ref: string;
  index: number;
  nom: string;
  a: Point;
  b: Point;
  /** Épaisseur RELEVÉE sur la fiche (mm) ; null = pas relevée. */
  epaisseurReleveeMm: number | null;
  nature: NatureMur | null;
  statut: StatutMur;
  genre: GenreMur;
}

export interface OuvertureLocale {
  ref: string;
  type: TypeElementPiece;
  nom: string;
  murRef: string;
  /** Bords de l'ouverture sur la face du mur : a = côté début du mur, b = côté fin. */
  a: Point;
  b: Point;
  positionMm: number;
  largeurMm: number;
  /** Position ou largeur pas mesurée : dessinée à une valeur type. */
  incertaine: boolean;
  charniere: CoinMur | null;
  ouvreVers: "INTERIEUR" | "EXTERIEUR" | null;
  /** Statut propre de l'ouverture s'il est saisi ; sinon null (voir avant-apres.ts). */
  statut: StatutMur | null;
}

/** Pièce calculée une fois dans le repère de sa fiche (à garder en mémoire pendant qu'on la déplace). */
export interface PieceLocale {
  contour: Point[];
  murs: MurLocal[];
  ouvertures: OuvertureLocale[];
  aireMm2: number;
}

export interface PieceMaison {
  /** Identifiant de la pose (ligne PiecePlanMaison) ou, à défaut, de la fiche. */
  id: string;
  ficheId: string;
  nom: string;
  type: string;
  etageId: string;
  placement: PlacementPiece;
  locale: PieceLocale;
}

export interface MurPlace extends MurLocal {
  pieceId: string;
  longueurMm: number;
  /** Sens de parcours (de a vers b) et normale vers l'EXTÉRIEUR de la pièce, dans le repère de l'étage. */
  u: Point;
  nExt: Point;
  /** Épaisseur retenue pour dessiner et coller (relevée, sinon selon la nature, sinon selon le partage). */
  epaisseurMm: number;
  /** Longueur de ce mur partagée avec d'autres pièces (mm). */
  partageMm: number;
}

export interface OuverturePlacee extends OuvertureLocale {
  pieceId: string;
}

export interface PiecePlacee {
  id: string;
  ficheId: string;
  nom: string;
  type: string;
  etageId: string;
  placement: PlacementPiece;
  contour: Point[];
  aireMm2: number;
  murs: MurPlace[];
  ouvertures: OuverturePlacee[];
  bornes: Bornes;
  centre: Point;
}

export interface RefMurPiece { pieceId: string; murRef: string }

export interface MurCommun {
  a: RefMurPiece;
  b: RefMurPiece;
  /** Longueur partagée (mm). */
  longueurMm: number;
  /** Distance entre les deux faces sur le plan (mm) : l'épaisseur du mur telle que dessinée. */
  epaisseurPlanMm: number;
  /** Épaisseur attendue (relevée sur une des deux fiches, sinon la valeur courante). */
  epaisseurAttendueMm: number;
  ecartEpaisseurMm: number;
  /** Portion partagée, mesurée depuis le DÉBUT de chacun des deux murs (mm). */
  surA: [number, number];
  surB: [number, number];
  /** Milieu de la portion partagée, au centre du mur (repère de l'étage). */
  milieu: Point;
}

export interface PairePorte {
  commun: MurCommun;
  a: { pieceId: string; ref: string } | null;
  b: { pieceId: string; ref: string } | null;
  /** Décalage de position (mm, signé) et différence de largeur (mm, signée) entre les deux côtés. */
  ecartPositionMm: number | null;
  ecartLargeurMm: number | null;
  incertaine: boolean;
}

export type GenreConstat = "porte-absente" | "porte-decalee" | "porte-largeur" | "porte-type" | "epaisseur" | "chevauchement" | "statut-mur";
export type GraviteConstat = "erreur" | "avertissement" | "info";

export interface Constat {
  genre: GenreConstat;
  gravite: GraviteConstat;
  message: string;
  pieces: string[];
  murs?: RefMurPiece[];
  ecartMm?: number;
  /** Point du plan à montrer (repère de l'étage). */
  lieu?: Point;
}

export interface Chevauchement { a: string; b: string; aireMm2: number; lieu: Point }

export interface BilanEtage {
  nbPieces: number;
  /** Somme des aires intérieures des pièces (mm²). */
  aireMm2: number;
  aireM2: number;
  airePi2: number;
  /** Périmètre extérieur approximatif : faces des murs non partagés + retours aux coins (mm). */
  perimetreExterieurMm: number;
  /** Emprise approximative au sol, murs compris (mm²). */
  empriseMm2: number;
  /** Rectangle englobant, murs compris. */
  rectangle: Bornes & { largeurMm: number; profondeurMm: number };
}

export interface EtageAnalyse {
  pieces: PiecePlacee[];
  communs: MurCommun[];
  paires: PairePorte[];
  chevauchements: Chevauchement[];
  constats: Constat[];
  bilan: BilanEtage;
}

// ── Pièce : de la fiche au plan ───────────────────────────────────────────────

/** Calcule la pièce dans le repère de sa fiche (contour, murs, portes et fenêtres). */
export function preparerPiece(saisie: FicheSaisie): PieceLocale {
  const plan = calculerPlan(saisie);
  const parRef = new Map(saisie.murs.map((m) => [m.ref, m]));
  const murs: MurLocal[] = plan.murs.map((m) => {
    const s = parRef.get(m.ref);
    return {
      ref: m.ref,
      index: m.index,
      nom: m.nom,
      a: m.debut,
      b: m.fin,
      epaisseurReleveeMm: s?.epaisseur?.mm ?? null,
      nature: s?.nature ?? null,
      statut: s?.statut ?? "EXISTANT",
      genre: s?.genre ?? "PLEIN",
    };
  });
  const elementsSaisie = new Map(saisie.elements.map((e) => [e.ref, e]));
  const ouvertures: OuvertureLocale[] = plan.elements
    .filter((e) => TYPES_DANS_MUR.has(e.type) && e.murRef)
    .map((e) => {
      const s = elementsSaisie.get(e.ref)!;
      return {
        ref: e.ref,
        type: e.type,
        nom: e.libelle,
        murRef: e.murRef!,
        a: e.coins[0],
        b: e.coins[1],
        positionMm: Math.round(e.positionMm),
        largeurMm: Math.round(e.largeurMm),
        incertaine: e.etatPosition === "SCHEMATIQUE" || e.etatPosition === "NON_MESUREE" || e.etatLargeur === "SCHEMATIQUE" || e.etatLargeur === "NON_MESUREE",
        charniere: charniereDe(s),
        ouvreVers: ouvreVersDe(s),
        statut: statutPropre(s),
      };
    });
  const contour = plan.murs.map((m) => m.debut);
  const aireMm2 = Math.abs(aireSignee(contour)) + correctionCourbes(saisie.murs).aireMm2;
  return { contour, murs, ouvertures, aireMm2: Math.max(0, aireMm2) };
}

/** Point du repère de la fiche → repère de l'étage. */
export function transformer(p: Point, pl: PlacementPiece): Point {
  const x = pl.miroir ? -p[0] : p[0];
  const y = p[1];
  const t = (pl.rotationDeg * Math.PI) / 180;
  const c = Math.cos(t), s = Math.sin(t);
  return [x * c - y * s + pl.xMm, x * s + y * c + pl.yMm];
}

/** Pose une pièce sur l'étage. */
export function placerPiece(p: PieceMaison): PiecePlacee {
  const T = (q: Point) => transformer(q, p.placement);
  const contour = p.locale.contour.map(T);
  const horaire = aireSignee(contour) >= 0;
  const murs: MurPlace[] = p.locale.murs.map((m) => {
    const a = T(m.a), b = T(m.b);
    const u = unitaire(moins(b, a));
    const nInt: Point = horaire ? [-u[1], u[0]] : [u[1], -u[0]];
    return {
      ...m, a, b, pieceId: p.id, longueurMm: longueur(moins(b, a)), u, nExt: [-nInt[0], -nInt[1]],
      epaisseurMm: epaisseurSeule(m, false), partageMm: 0,
    };
  });
  const ouvertures: OuverturePlacee[] = p.locale.ouvertures.map((o) => ({ ...o, a: T(o.a), b: T(o.b), pieceId: p.id }));
  return {
    id: p.id, ficheId: p.ficheId, nom: p.nom, type: p.type, etageId: p.etageId, placement: p.placement,
    contour, aireMm2: p.locale.aireMm2, murs, ouvertures, bornes: bornesDe(contour), centre: centroide(contour),
  };
}

// ── Épaisseurs ────────────────────────────────────────────────────────────────

type MurEpaisseur = Pick<MurLocal, "epaisseurReleveeMm" | "nature" | "genre">;

/** Épaisseur d'un mur seul : relevée, sinon selon sa nature, sinon cloison s'il est partagé, extérieur sinon. */
export function epaisseurSeule(m: MurEpaisseur, partage: boolean): number {
  if (m.genre === "OUVERT") return 0;
  if (m.epaisseurReleveeMm != null && m.epaisseurReleveeMm > 0) return m.epaisseurReleveeMm;
  if (m.nature) return NATURES_EPAISSES.has(m.nature) ? EPAISSEUR_EXTERIEUR_MM : EPAISSEUR_CLOISON_MM;
  return partage ? EPAISSEUR_CLOISON_MM : EPAISSEUR_EXTERIEUR_MM;
}

/**
 * Épaisseur commune de deux murs face à face : 0 si l'un est une limite ouverte (aire ouverte), la plus
 * grande épaisseur RELEVÉE s'il y en a, sinon l'extérieure si l'un est extérieur / fondation / mitoyen,
 * sinon une cloison de 4 1/2 po.
 */
export function epaisseurCommune(a: MurEpaisseur, b: MurEpaisseur): number {
  if (a.genre === "OUVERT" || b.genre === "OUVERT") return 0;
  const relevees = [a.epaisseurReleveeMm, b.epaisseurReleveeMm].filter((v): v is number => v != null && v > 0);
  if (relevees.length) return Math.max(...relevees);
  if ((a.nature && NATURES_EPAISSES.has(a.nature)) || (b.nature && NATURES_EPAISSES.has(b.nature))) return EPAISSEUR_EXTERIEUR_MM;
  return EPAISSEUR_CLOISON_MM;
}

// ── Géométrie de deux murs face à face ───────────────────────────────────────

interface FaceAFace {
  /** Distance de la face de A à la face de B, le long de la normale extérieure de A (mm). */
  ecart: number;
  /** Portion commune sur A (paramètre depuis a.a) ; peut être vide (fin < debut). */
  debut: number;
  fin: number;
}

function faceAFace(a: MurPlace, b: MurPlace, toleranceDeg = TOLERANCE_PARALLELE_DEG): FaceAFace | null {
  if (a.longueurMm < 1 || b.longueurMm < 1) return null;
  // Faces opposées : les normales extérieures pointent l'une vers l'autre.
  if (scalaire(a.nExt, b.nExt) > -Math.cos((toleranceDeg * Math.PI) / 180)) return null;
  const ecart = (scalaire(moins(b.a, a.a), a.nExt) + scalaire(moins(b.b, a.a), a.nExt)) / 2;
  const s1 = scalaire(moins(b.a, a.a), a.u), s2 = scalaire(moins(b.b, a.a), a.u);
  return { ecart, debut: Math.max(0, Math.min(s1, s2)), fin: Math.min(a.longueurMm, Math.max(s1, s2)) };
}

// ── Aimantation ───────────────────────────────────────────────────────────────

export interface Collage { murMobile: string; pieceFixe: string; murFixe: string; epaisseurMm: number }

export interface ResultatAimant {
  placement: PlacementPiece;
  /** Murs collés (vide = rien d'assez proche, placement inchangé). */
  colles: Collage[];
  /** Vrai = un coin a aussi été aligné. */
  coinAligne: boolean;
}

/**
 * Aimante la pièce `mobile` (déjà à sa position voulue) contre les pièces `fixes` du même étage.
 * 1) Le mur le plus proche d'un mur parallèle face à lui (à moins de `seuilMm` de l'épaisseur commune)
 *    s'y colle : l'écart entre les deux faces devient l'épaisseur commune.
 * 2) Puis, le long de ce mur, la pièce glisse pour aligner un coin (bout de mur) ou coller un mur
 *    perpendiculaire, si l'un ou l'autre est à moins de `seuilMm`.
 * La rotation n'est jamais changée. x et y sont arrondis au mm.
 */
export function aimanter(mobile: PieceMaison, fixes: readonly PiecePlacee[], seuilMm = SEUIL_AIMANT_MM): ResultatAimant {
  const autres = fixes.filter((f) => f.id !== mobile.id && f.etageId === mobile.etageId);
  const depart = placerPiece(mobile);
  let meilleur: { correction: number; a: MurPlace; b: MurPlace; pieceFixe: string; t: number } | null = null;
  for (const a of depart.murs) {
    for (const f of autres) {
      for (const b of f.murs) {
        const ff = faceAFace(a, b);
        if (!ff) continue;
        // Il faut que les deux murs se recouvrent (ou presque) le long de leur direction.
        if (ff.fin - ff.debut < -seuilMm) continue;
        const t = epaisseurCommune(a, b);
        const correction = ff.ecart - t;
        if (Math.abs(correction) > seuilMm) continue;
        if (!meilleur || Math.abs(correction) < Math.abs(meilleur.correction)) meilleur = { correction, a, b, pieceFixe: f.id, t };
      }
    }
  }
  if (!meilleur) return { placement: mobile.placement, colles: [], coinAligne: false };

  const d1 = fois(meilleur.a.nExt, meilleur.correction);
  let placement: PlacementPiece = { ...mobile.placement, xMm: mobile.placement.xMm + d1[0], yMm: mobile.placement.yMm + d1[1] };
  const colles: Collage[] = [{ murMobile: meilleur.a.ref, pieceFixe: meilleur.pieceFixe, murFixe: meilleur.b.ref, epaisseurMm: meilleur.t }];

  // 2) Glissement le long du mur collé.
  const u = meilleur.a.u;
  const apres = placerPiece({ ...mobile, placement });
  let glisse: { delta: number; collage: Collage | null } | null = null;
  const proposer = (delta: number, collage: Collage | null) => {
    if (Math.abs(delta) <= seuilMm && (!glisse || Math.abs(delta) < Math.abs(glisse.delta))) glisse = { delta, collage };
  };
  const a2 = apres.murs.find((m) => m.ref === meilleur!.a.ref)!;
  const b = meilleur.b;
  // a) Coins : un bout du mur mobile face à un bout du mur fixe.
  for (const pa of [a2.a, a2.b]) for (const pb of [b.a, b.b]) proposer(scalaire(moins(pb, pa), u), null);
  // b) Un mur perpendiculaire de la pièce mobile face à un mur d'une autre pièce, à l'épaisseur commune.
  for (const c of apres.murs) {
    if (Math.abs(scalaire(c.u, u)) > Math.sin((TOLERANCE_PARALLELE_DEG * Math.PI) / 180)) continue;
    for (const f of autres) {
      for (const d of f.murs) {
        const ff = faceAFace(c, d);
        if (!ff || ff.fin - ff.debut < -seuilMm) continue;
        const t = epaisseurCommune(c, d);
        // Correction le long de c.nExt, qui est ±u.
        const k = scalaire(c.nExt, u) >= 0 ? 1 : -1;
        proposer(k * (ff.ecart - t), { murMobile: c.ref, pieceFixe: f.id, murFixe: d.ref, epaisseurMm: t });
      }
    }
  }
  let coinAligne = false;
  const g = glisse as { delta: number; collage: Collage | null } | null;
  if (g) {
    const d2 = fois(u, g.delta);
    placement = { ...placement, xMm: placement.xMm + d2[0], yMm: placement.yMm + d2[1] };
    coinAligne = true;
    if (g.collage) colles.push(g.collage);
  }
  return { placement: { ...placement, xMm: entier(placement.xMm), yMm: entier(placement.yMm) }, colles, coinAligne };
}

// ── Murs communs, portes, chevauchements ─────────────────────────────────────

/** Murs partagés entre deux pièces du même étage (chaque paire une seule fois). */
export function trouverMursCommuns(pieces: readonly PiecePlacee[]): MurCommun[] {
  const res: MurCommun[] = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const P = pieces[i], Q = pieces[j];
      if (P.etageId !== Q.etageId) continue;
      for (const a of P.murs) {
        for (const b of Q.murs) {
          const ff = faceAFace(a, b);
          if (!ff) continue;
          const lg = ff.fin - ff.debut;
          if (lg < LONGUEUR_COMMUNE_MIN_MM) continue;
          const attendue = epaisseurCommune(a, b);
          if (ff.ecart < -25 || ff.ecart > attendue + MARGE_MUR_COMMUN_MM) continue;
          const pointSurB = (s: number): number => {
            const p = plus(plus(a.a, fois(a.u, s)), fois(a.nExt, ff.ecart));
            return scalaire(moins(p, b.a), b.u);
          };
          const tb = [pointSurB(ff.debut), pointSurB(ff.fin)].sort((x, y) => x - y) as [number, number];
          const milieuA = plus(a.a, fois(a.u, (ff.debut + ff.fin) / 2));
          res.push({
            a: { pieceId: P.id, murRef: a.ref },
            b: { pieceId: Q.id, murRef: b.ref },
            longueurMm: Math.round(lg),
            epaisseurPlanMm: Math.round(ff.ecart),
            epaisseurAttendueMm: attendue,
            ecartEpaisseurMm: Math.round(ff.ecart - attendue),
            surA: [Math.round(ff.debut), Math.round(ff.fin)],
            surB: [Math.round(Math.max(0, tb[0])), Math.round(Math.min(b.longueurMm, tb[1]))],
            milieu: plus(milieuA, fois(a.nExt, ff.ecart / 2)),
          });
        }
      }
    }
  }
  return res;
}

const po = (mm: number) => `${Math.round(Math.abs(mm))} mm (${mmEnTexte(Math.abs(mm), "po")})`;

/** Associe les portes et ouvertures des deux côtés de chaque mur commun. */
export function apparierPortes(pieces: readonly PiecePlacee[], communs: readonly MurCommun[]): PairePorte[] {
  const parId = new Map(pieces.map((p) => [p.id, p]));
  const res: PairePorte[] = [];
  for (const c of communs) {
    const P = parId.get(c.a.pieceId), Q = parId.get(c.b.pieceId);
    if (!P || !Q) continue;
    const murA = P.murs.find((m) => m.ref === c.a.murRef)!;
    const param = (p: Point) => scalaire(moins(p, murA.a), murA.u);
    const intervalle = (o: OuverturePlacee): [number, number] => { const s = [param(o.a), param(o.b)].sort((x, y) => x - y); return [s[0], s[1]]; };
    const dans = (iv: [number, number]) => iv[1] > c.surA[0] + 1 && iv[0] < c.surA[1] - 1;
    const cotesA = P.ouvertures.filter((o) => o.murRef === c.a.murRef && TYPES_PASSAGE.has(o.type)).map((o) => ({ o, iv: intervalle(o) })).filter((x) => dans(x.iv));
    const cotesB = Q.ouvertures.filter((o) => o.murRef === c.b.murRef && TYPES_PASSAGE.has(o.type)).map((o) => ({ o, iv: intervalle(o) })).filter((x) => dans(x.iv));
    const prisB = new Set<number>();
    for (const x of cotesA) {
      // Le vis-à-vis : celui qui recouvre le plus, sinon le plus proche à moins d'une largeur.
      let choix = -1, score = -Infinity;
      cotesB.forEach((y, k) => {
        if (prisB.has(k)) return;
        const recouvre = Math.min(x.iv[1], y.iv[1]) - Math.max(x.iv[0], y.iv[0]);
        const proche = -Math.abs(x.iv[0] - y.iv[0]);
        const s = recouvre > 0 ? recouvre : proche > -Math.max(x.o.largeurMm, y.o.largeurMm) ? proche : -Infinity;
        if (s > score) { score = s; choix = k; }
      });
      if (choix >= 0 && score > -Infinity) {
        prisB.add(choix);
        const y = cotesB[choix];
        res.push({
          commun: c, a: { pieceId: P.id, ref: x.o.ref }, b: { pieceId: Q.id, ref: y.o.ref },
          ecartPositionMm: Math.round(y.iv[0] - x.iv[0]),
          ecartLargeurMm: Math.round((y.iv[1] - y.iv[0]) - (x.iv[1] - x.iv[0])),
          incertaine: x.o.incertaine || y.o.incertaine,
        });
      } else {
        res.push({ commun: c, a: { pieceId: P.id, ref: x.o.ref }, b: null, ecartPositionMm: null, ecartLargeurMm: null, incertaine: x.o.incertaine });
      }
    }
    cotesB.forEach((y, k) => {
      if (!prisB.has(k)) res.push({ commun: c, a: null, b: { pieceId: Q.id, ref: y.o.ref }, ecartPositionMm: null, ecartLargeurMm: null, incertaine: y.o.incertaine });
    });
  }
  return res;
}

/** Aire (approximative, sur une grille fine) de la partie commune de deux contours (mm²). */
export function aireChevauchement(A: readonly Point[], B: readonly Point[]): { aireMm2: number; lieu: Point } {
  const ba = bornesDe(A), bb = bornesDe(B);
  const minX = Math.max(ba.minX, bb.minX), maxX = Math.min(ba.maxX, bb.maxX);
  const minY = Math.max(ba.minY, bb.minY), maxY = Math.min(ba.maxY, bb.maxY);
  const w = maxX - minX, h = maxY - minY;
  if (w <= 1 || h <= 1) return { aireMm2: 0, lieu: [0, 0] };
  const nx = Math.min(120, Math.max(8, Math.ceil(w / 20))), ny = Math.min(120, Math.max(8, Math.ceil(h / 20)));
  const dx = w / nx, dy = h / ny;
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const p: Point = [minX + (i + 0.5) * dx, minY + (j + 0.5) * dy];
      if (pointDansPolygone(p, A) && pointDansPolygone(p, B)) { n++; sx += p[0]; sy += p[1]; }
    }
  }
  return { aireMm2: n * dx * dy, lieu: n ? [sx / n, sy / n] : [0, 0] };
}

export function trouverChevauchements(pieces: readonly PiecePlacee[]): Chevauchement[] {
  const res: Chevauchement[] = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const P = pieces[i], Q = pieces[j];
      if (P.etageId !== Q.etageId) continue;
      if (P.bornes.maxX <= Q.bornes.minX || Q.bornes.maxX <= P.bornes.minX || P.bornes.maxY <= Q.bornes.minY || Q.bornes.maxY <= P.bornes.minY) continue;
      const { aireMm2, lieu } = aireChevauchement(P.contour, Q.contour);
      if (aireMm2 >= AIRE_CHEVAUCHEMENT_MIN_MM2) res.push({ a: P.id, b: Q.id, aireMm2: Math.round(aireMm2), lieu });
    }
  }
  return res;
}

// ── Bilan et analyse d'un étage ──────────────────────────────────────────────

function cross(a: Point, b: Point): number { return a[0] * b[1] - a[1] * b[0]; }

/** Bilan d'un étage (pièces déjà placées, `partageMm` et `epaisseurMm` des murs déjà calculés). */
export function bilanEtage(pieces: readonly PiecePlacee[], communs: readonly MurCommun[]): BilanEtage {
  let aire = 0, perimetre = 0, emprise = 0;
  const pts: Point[] = [];
  for (const p of pieces) {
    aire += p.aireMm2;
    emprise += p.aireMm2;
    const sens = Math.sign(aireSignee(p.contour)) || 1;
    const n = p.murs.length;
    p.murs.forEach((m, i) => {
      const libre = Math.max(0, m.longueurMm - m.partageMm);
      if (m.genre !== "OUVERT") perimetre += libre;
      emprise += libre * m.epaisseurMm;
      pts.push(m.a, m.b);
      if (m.partageMm < m.longueurMm - 1) pts.push(plus(m.a, fois(m.nExt, m.epaisseurMm)), plus(m.b, fois(m.nExt, m.epaisseurMm)));
      // Coin au début de ce mur, entre le mur précédent et celui-ci, quand ni l'un ni l'autre n'est partagé.
      const prec = p.murs[(i - 1 + n) % n];
      if (n >= 3 && prec.partageMm < 1 && m.partageMm < 1) {
        const convexe = Math.sign(cross(prec.u, m.u)) === sens;
        const t1 = prec.epaisseurMm, t2 = m.epaisseurMm;
        if (Math.abs(cross(prec.u, m.u)) > 1e-6) {
          if (m.genre !== "OUVERT" && prec.genre !== "OUVERT") perimetre += convexe ? t1 + t2 : -(t1 + t2);
          emprise += convexe ? t1 * t2 : -t1 * t2;
        }
      }
    });
  }
  // Murs communs : leur propre surface, et le bout du mur qui débouche sur l'extérieur (les deux pièces y
  // ont un mur non partagé dans le prolongement l'un de l'autre) : la face extérieure passe devant.
  const parId = new Map(pieces.map((p) => [p.id, p]));
  const cosTol = Math.cos((TOLERANCE_PARALLELE_DEG * Math.PI) / 180);
  for (const c of communs) {
    const gap = Math.max(0, c.epaisseurPlanMm);
    emprise += c.longueurMm * gap;
    const P = parId.get(c.a.pieceId), Q = parId.get(c.b.pieceId);
    if (!P || !Q || gap === 0) continue;
    const ia = P.murs.findIndex((m) => m.ref === c.a.murRef), ib = Q.murs.findIndex((m) => m.ref === c.b.murRef);
    if (ia < 0 || ib < 0) continue;
    const A = P.murs[ia], B = Q.murs[ib];
    const voisin = (piece: PiecePlacee, i: number, auDebut: boolean) => piece.murs[(i + (auDebut ? -1 : 1) + piece.murs.length) % piece.murs.length];
    // Le début de la portion sur A fait face à la fin de la portion sur B (murs en sens contraires), et inversement.
    const bouts: [number, number][] = [[c.surA[0], c.surB[1]], [c.surA[1], c.surB[0]]];
    for (const [sa, sb] of bouts) {
      const aDebut = sa < 2, aFin = sa > A.longueurMm - 2, bDebut = sb < 2, bFin = sb > B.longueurMm - 2;
      if (!(aDebut || aFin) || !(bDebut || bFin)) continue;
      const va = voisin(P, ia, aDebut), vb = voisin(Q, ib, bDebut);
      if (va.partageMm >= 1 || vb.partageMm >= 1 || Math.abs(scalaire(va.u, vb.u)) < cosTol) continue;
      if (va.genre !== "OUVERT" && vb.genre !== "OUVERT") perimetre += gap;
      emprise += gap * (va.epaisseurMm + vb.epaisseurMm) / 2;
    }
  }
  const b = bornesDe(pts);
  return {
    nbPieces: pieces.length,
    aireMm2: Math.round(aire),
    aireM2: Math.round(aire / 1e4) / 100,
    airePi2: Math.round(aire / MM2_PAR_PI2),
    perimetreExterieurMm: Math.round(Math.max(0, perimetre)),
    empriseMm2: Math.round(Math.max(0, emprise)),
    rectangle: { ...b, largeurMm: Math.round(b.maxX - b.minX), profondeurMm: Math.round(b.maxY - b.minY) },
  };
}

const LIBELLE_STATUT_COURT: Record<StatutMur, string> = { EXISTANT: "existant", A_DEMOLIR: "à démolir", A_CONSTRUIRE: "à construire" };

/**
 * Analyse complète d'un étage : pièces placées, murs communs (avec l'épaisseur retenue pour chaque mur),
 * portes appariées, chevauchements, constats d'incohérence et bilan.
 */
export function analyserEtage(entree: readonly PieceMaison[]): EtageAnalyse {
  const pieces = entree.map(placerPiece);
  const communs = trouverMursCommuns(pieces);
  const parId = new Map(pieces.map((p) => [p.id, p]));
  const mur = (r: RefMurPiece) => parId.get(r.pieceId)?.murs.find((m) => m.ref === r.murRef);
  for (const c of communs) {
    for (const r of [c.a, c.b]) { const m = mur(r); if (m) m.partageMm += c.longueurMm; }
  }
  for (const p of pieces) {
    for (const m of p.murs) {
      m.partageMm = Math.min(m.partageMm, m.longueurMm);
      m.epaisseurMm = epaisseurSeule(m, m.partageMm > 0);
    }
  }
  const paires = apparierPortes(pieces, communs);
  const chevauchements = trouverChevauchements(pieces);
  const constats: Constat[] = [];
  const nomPiece = (id: string) => parId.get(id)?.nom ?? "Pièce";
  const nomOuv = (pieceId: string, ref: string) => parId.get(pieceId)?.ouvertures.find((o) => o.ref === ref);

  for (const c of communs) {
    const ma = mur(c.a)!, mb = mur(c.b)!;
    if (Math.abs(c.ecartEpaisseurMm) > TOLERANCE_EPAISSEUR_MM && c.epaisseurAttendueMm > 0) {
      constats.push({
        genre: "epaisseur", gravite: c.ecartEpaisseurMm < 0 ? "erreur" : "avertissement",
        message: `Mur commun ${nomPiece(c.a.pieceId)} / ${nomPiece(c.b.pieceId)} : ${c.epaisseurPlanMm} mm entre les deux faces, ${c.epaisseurAttendueMm} mm attendus (${c.ecartEpaisseurMm < 0 ? "pièces trop rapprochées" : "jeu en trop"} de ${po(c.ecartEpaisseurMm)}).`,
        pieces: [c.a.pieceId, c.b.pieceId], murs: [c.a, c.b], ecartMm: c.ecartEpaisseurMm, lieu: c.milieu,
      });
    }
    if (ma.statut !== mb.statut) {
      constats.push({
        genre: "statut-mur", gravite: "avertissement",
        message: `Mur commun ${nomPiece(c.a.pieceId)} / ${nomPiece(c.b.pieceId)} : « ${LIBELLE_STATUT_COURT[ma.statut]} » d'un côté, « ${LIBELLE_STATUT_COURT[mb.statut]} » de l'autre.`,
        pieces: [c.a.pieceId, c.b.pieceId], murs: [c.a, c.b], lieu: c.milieu,
      });
    }
  }
  for (const p of paires) {
    const gravite: GraviteConstat = p.incertaine ? "info" : "erreur";
    const suffixe = p.incertaine ? " (position ou largeur pas encore mesurée)" : "";
    if (!p.a || !p.b) {
      const cote = (p.a ?? p.b)!;
      const autre = p.a ? p.commun.b.pieceId : p.commun.a.pieceId;
      const o = nomOuv(cote.pieceId, cote.ref);
      constats.push({
        genre: "porte-absente", gravite,
        message: `${o?.nom ?? "Porte"} de « ${nomPiece(cote.pieceId)} » sur le mur commun : elle manque du côté « ${nomPiece(autre)} »${suffixe}.`,
        pieces: [cote.pieceId, autre], murs: [p.commun.a, p.commun.b], lieu: p.commun.milieu,
      });
      continue;
    }
    const oa = nomOuv(p.a.pieceId, p.a.ref), ob = nomOuv(p.b.pieceId, p.b.ref);
    const entre = `« ${nomPiece(p.a.pieceId)} » / « ${nomPiece(p.b.pieceId)} »`;
    if (p.ecartPositionMm !== null && Math.abs(p.ecartPositionMm) > TOLERANCE_PORTE_MM) {
      constats.push({ genre: "porte-decalee", gravite, message: `Porte entre ${entre} : décalée de ${po(p.ecartPositionMm)} d'un côté à l'autre${suffixe}.`, pieces: [p.a.pieceId, p.b.pieceId], murs: [p.commun.a, p.commun.b], ecartMm: p.ecartPositionMm, lieu: p.commun.milieu });
    }
    if (p.ecartLargeurMm !== null && Math.abs(p.ecartLargeurMm) > TOLERANCE_PORTE_MM) {
      constats.push({ genre: "porte-largeur", gravite, message: `Porte entre ${entre} : ${po(p.ecartLargeurMm)} de différence de largeur d'un côté à l'autre${suffixe}.`, pieces: [p.a.pieceId, p.b.pieceId], murs: [p.commun.a, p.commun.b], ecartMm: p.ecartLargeurMm, lieu: p.commun.milieu });
    }
    if (oa && ob && oa.type !== ob.type) {
      constats.push({ genre: "porte-type", gravite: "info", message: `Passage entre ${entre} : « porte » d'un côté, « ouverture » de l'autre.`, pieces: [p.a.pieceId, p.b.pieceId], murs: [p.commun.a, p.commun.b], lieu: p.commun.milieu });
    }
  }
  for (const ch of chevauchements) {
    constats.push({
      genre: "chevauchement", gravite: "erreur",
      message: `« ${nomPiece(ch.a)} » et « ${nomPiece(ch.b)} » se chevauchent sur environ ${(ch.aireMm2 / 1e6).toLocaleString("fr-CA", { maximumFractionDigits: 2 })} m².`,
      pieces: [ch.a, ch.b], lieu: ch.lieu,
    });
  }
  const rang: Record<GraviteConstat, number> = { erreur: 0, avertissement: 1, info: 2 };
  constats.sort((x, y) => rang[x.gravite] - rang[y.gravite]);
  return { pieces, communs, paires, chevauchements, constats, bilan: bilanEtage(pieces, communs) };
}

/**
 * Place une nouvelle pièce à droite de celles de l'étage (1 m plus loin), sans chevauchement ;
 * en haut à gauche si l'étage est vide.
 */
export function placementLibre(pieces: readonly PiecePlacee[], etageId: string, locale: PieceLocale): PlacementPiece {
  const etage = pieces.filter((p) => p.etageId === etageId);
  const b = bornesDe(locale.contour);
  if (!etage.length) return { xMm: entier(-b.minX), yMm: entier(-b.minY), rotationDeg: 0, miroir: false };
  const maxX = Math.max(...etage.map((p) => p.bornes.maxX));
  const minY = Math.min(...etage.map((p) => p.bornes.minY));
  return { xMm: entier(maxX + 1000 - b.minX), yMm: entier(minY - b.minY), rotationDeg: 0, miroir: false };
}

/** Rotation suivante par pas de 90° (sens horaire). */
export const tournerDe90 = (p: PlacementPiece, sens: 1 | -1 = 1): PlacementPiece => ({ ...p, rotationDeg: normeDeg(entier(p.rotationDeg / 90) * 90 + 90 * sens) });

/**
 * Tourne une pièce posée autour de son centre (et non de l'origine de sa fiche), pour qu'elle reste
 * sous le doigt : le centre de la pièce ne bouge pas.
 */
export function tournerAutourDuCentre(p: PieceMaison, nouvelleRotationDeg: number): PlacementPiece {
  const avant = centroide(p.locale.contour.map((q) => transformer(q, p.placement)));
  const tourne: PlacementPiece = { ...p.placement, rotationDeg: normeDeg(nouvelleRotationDeg) };
  const apres = centroide(p.locale.contour.map((q) => transformer(q, tourne)));
  return { ...tourne, xMm: entier(tourne.xMm + avant[0] - apres[0]), yMm: entier(tourne.yMm + avant[1] - apres[1]) };
}

/** Bascule le miroir d'une pièce posée, sans la déplacer (son centre reste en place). */
export function basculerMiroir(p: PieceMaison): PlacementPiece {
  const avant = centroide(p.locale.contour.map((q) => transformer(q, p.placement)));
  const miroir: PlacementPiece = { ...p.placement, miroir: !p.placement.miroir };
  const apres = centroide(p.locale.contour.map((q) => transformer(q, miroir)));
  return { ...miroir, xMm: entier(miroir.xMm + avant[0] - apres[0]), yMm: entier(miroir.yMm + avant[1] - apres[1]) };
}
