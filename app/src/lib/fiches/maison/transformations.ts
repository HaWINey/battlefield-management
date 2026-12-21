/**
 * Plan de maison — transformations d'une SAISIE de pièce (plan mesures-reekon, § 8). PUR.
 *
 *  - dupliquer (nouveaux identifiants partout, liens internes refaits) ;
 *  - retourner en miroir, gauche-droite ou haut-bas ;
 *  - tourner par pas de 90° (exact) ou d'un angle libre (approché, voir tournerSaisie) ;
 *  - saisie → gabarit (sans notes ni rien de personnel) et gabarit → nouvelle saisie.
 *
 * Rappels (lib/fiches/types.ts) : murs en boucle, sens HORAIRE vu de dessus, intérieur à droite ; le
 * « début » d'un mur est à GAUCHE quand on le regarde de l'intérieur ; une position d'élément se mesure
 * depuis le début du mur ; un élément libre (îlot) a x / y depuis le début du premier mur.
 *
 * Miroir : retourner une pièce inverse le sens de parcours. Pour garder le sens horaire, l'ordre des murs
 * est INVERSÉ et chaque mur est parcouru dans l'autre sens : son début devient sa fin. Donc :
 *  - cap : gauche-droite θ → −θ, haut-bas θ → 180° − θ (E / O ou N / S échangés) ;
 *  - position d'un élément sur son mur : p → L − p − largeur (L = longueur du mur) ;
 *  - coin DEBUT ↔ FIN, « à gauche de » ↔ « à droite de », pentures d'une porte DEBUT ↔ FIN ;
 *  - diagonale : le coin d'un mur (son début) devient le début du mur qui le précédait ;
 *  - un mur courbe reste bombé du même côté (l'intérieur reste à droite).
 * Une position qu'on ne peut pas recalculer sans inventer (longueur du mur ou largeur pas mesurée) devient
 * « non mesurée », avec un avertissement : on n'invente jamais une mesure.
 */

import { calculerPlan } from "../geometrie";
import { capDuMur, directionDuCap, estEnBiais } from "../forme";
import type { ControleSaisie, DirectionMur, ElementSaisie, EtatMesure, FicheSaisie, Mesure, MurSaisie } from "../types";
import { bornesDe, normeDeg, uuid, type ElementEtendu, type Point } from "./commun";

export type AxeMiroir = "gauche-droite" | "haut-bas";

export interface ResultatTransformation {
  saisie: FicheSaisie;
  /** Ce qui n'a pas pu être transformé exactement (en français, pour l'écran). */
  avertissements: string[];
}

export interface OptionsDuplication {
  /** Fabrique d'identifiants (défaut : UUID v4). */
  nouvelleRef?: () => string;
  /** Nouveau nom de la pièce (défaut : le même). */
  nom?: string;
}

const RANG: Record<EtatMesure, number> = { CONFIRMEE: 0, ESTIMEE: 1, NON_MESUREE: 2 };
const pireEtat = (...e: EtatMesure[]): EtatMesure => e.reduce((a, b) => (RANG[b] > RANG[a] ? b : a), "CONFIRMEE" as EtatMesure);
const mesure = (mm: number | null, etat: EtatMesure): Mesure => (mm === null ? { mm: null, etat: "NON_MESUREE" } : { mm, etat: etat === "NON_MESUREE" ? "ESTIMEE" : etat });
const arrondiCap = (c: number) => Math.round(normeDeg(c) * 100) / 100;
const nomMur = (s: FicheSaisie, ref: string) => {
  const i = s.murs.findIndex((m) => m.ref === ref);
  return s.murs[i]?.nom || `mur ${i + 1}`;
};
const nomElement = (e: ElementSaisie) => e.nom || e.type.toLowerCase().replace(/_/g, " ");

// ── Duplication ───────────────────────────────────────────────────────────────

/** Copie de la saisie avec de NOUVEAUX identifiants (murs, éléments, diagonales) et les liens refaits. */
export function dupliquerSaisie(s: FicheSaisie, options: OptionsDuplication = {}): FicheSaisie {
  const neuf = options.nouvelleRef ?? uuid;
  const murs = new Map(s.murs.map((m) => [m.ref, neuf()]));
  const elements = new Map(s.elements.map((e) => [e.ref, neuf()]));
  return {
    ...s,
    nom: (options.nom ?? s.nom).trim().slice(0, 120) || s.nom,
    murs: s.murs.map((m) => ({ ...m, ref: murs.get(m.ref)! })),
    elements: s.elements.map((e) => ({
      ...e,
      ref: elements.get(e.ref)!,
      murRef: e.murRef ? murs.get(e.murRef) ?? null : null,
      referenceRef: e.referenceRef ? elements.get(e.referenceRef) ?? null : e.referenceRef ?? null,
    })),
    ...(s.controles
      ? { controles: s.controles.filter((c) => murs.has(c.deMurRef) && murs.has(c.aMurRef)).map((c) => ({ ...c, ref: neuf(), deMurRef: murs.get(c.deMurRef)!, aMurRef: murs.get(c.aMurRef)! })) }
      : {}),
  };
}

// ── Outils géométriques ───────────────────────────────────────────────────────

interface RectLibre { ref: string; coins: Point[] }

/** Coins (début de chaque mur) et rectangles des éléments libres, dans le repère de la fiche. */
function geometrie(s: FicheSaisie): { coins: Point[]; libres: Map<string, RectLibre> } {
  const plan = calculerPlan(s);
  const coins = plan.murs.map((m) => m.debut);
  const libres = new Map<string, RectLibre>();
  for (const e of plan.elements) if (!e.murRef) libres.set(e.ref, { ref: e.ref, coins: e.coins });
  return { coins, libres };
}

/**
 * Choisit le premier mur pour que les éléments libres gardent des x / y positifs (la saisie les refuse
 * négatifs) : on garde `prefere` si possible, sinon le coin le plus en haut à gauche.
 */
function choisirDepart(coins: Point[], rects: Point[][], prefere: number): number {
  const n = coins.length;
  if (!n) return 0;
  const ok = (k: number) => rects.every((r) => r.every((p) => p[0] - coins[k][0] >= -0.5 && p[1] - coins[k][1] >= -0.5));
  if (ok(prefere)) return prefere;
  let meilleur = prefere, score = Infinity;
  for (let k = 0; k < n; k++) {
    if (ok(k)) return k;
    const s = coins[k][0] + coins[k][1];
    if (s < score) { score = s; meilleur = k; }
  }
  return meilleur;
}

/** Décale la liste des murs pour commencer au mur `k` (la géométrie ne change pas). */
const decaler = <T>(liste: T[], k: number): T[] => (k ? [...liste.slice(k), ...liste.slice(0, k)] : liste);

/** Rectangle transformé → coin haut-gauche relatif à `origine`, arrondi au mm ; négatif ramené à 0. */
function coinHautGauche(pts: Point[], origine: Point): { x: number; y: number; ramene: boolean } {
  const b = bornesDe(pts);
  const x = Math.round(b.minX - origine[0]), y = Math.round(b.minY - origine[1]);
  return { x: Math.max(0, x), y: Math.max(0, y), ramene: x < 0 || y < 0 };
}

// ── Miroir ────────────────────────────────────────────────────────────────────

const MIROIR_DIRECTION: Record<AxeMiroir, Record<DirectionMur, DirectionMur>> = {
  // Vecteur retourné puis parcouru à l'envers.
  "gauche-droite": { E: "E", O: "O", S: "N", N: "S" },
  "haut-bas": { E: "O", O: "E", S: "S", N: "N" },
};

/** Retourne la pièce en miroir. Les identifiants sont gardés (dupliquerSaisie ensuite pour une copie). */
export function miroirSaisie(s: FicheSaisie, axe: AxeMiroir): ResultatTransformation {
  const avertissements: string[] = [];
  const n = s.murs.length;
  const M = (p: Point): Point => (axe === "gauche-droite" ? [-p[0], p[1]] : [p[0], -p[1]]);
  const { coins, libres } = geometrie(s);

  // Murs : ordre inversé, chacun parcouru dans l'autre sens.
  const murs: MurSaisie[] = [...s.murs].reverse().map((m) => {
    const sansCap = m.cap == null;
    const cap = sansCap ? null : arrondiCap(axe === "gauche-droite" ? -m.cap! : 180 - m.cap!);
    return {
      ...m,
      direction: cap === null ? MIROIR_DIRECTION[axe][m.direction] : directionDuCap(cap),
      ...(m.cap !== undefined ? { cap } : {}),
    };
  });
  // Coin de départ du nouveau mur k = ancien coin (n − k) mod n, retourné.
  const coinsNeufs: Point[] = murs.map((_, k) => M(coins[(n - k) % n] ?? [0, 0]));

  // Éléments.
  const parRef = new Map(s.murs.map((m) => [m.ref, m]));
  const rectsLibres = new Map<string, Point[]>();
  for (const [ref, r] of libres) rectsLibres.set(ref, r.coins.map(M));
  const depart = choisirDepart(coinsNeufs, [...rectsLibres.values()], 0);
  const origine = coinsNeufs[depart] ?? [0, 0];

  const elements: ElementSaisie[] = s.elements.map((e0) => {
    const e = e0 as ElementEtendu;
    const r: ElementEtendu = { ...e };
    if (e.coin) r.coin = e.coin === "DEBUT" ? "FIN" : "DEBUT";
    if (e.relation === "A_GAUCHE_DE") r.relation = "A_DROITE_DE";
    else if (e.relation === "A_DROITE_DE") r.relation = "A_GAUCHE_DE";
    if (e.charniere) r.charniere = e.charniere === "DEBUT" ? "FIN" : "DEBUT";
    const rect = rectsLibres.get(e.ref);
    if (rect && !e.murRef) {
      const hg = coinHautGauche(rect, origine);
      // Étendue du meuble le long de l'axe retourné : si elle n'est pas mesurée, sa nouvelle place est estimée.
      const tourne = e.rotation === 90 || e.rotation === 270;
      const etendue = axe === "gauche-droite" ? (tourne ? e.profondeur : e.largeur) : (tourne ? e.largeur : e.profondeur);
      const dimInconnue = etendue.mm === null;
      r.x = mesure(hg.x, dimInconnue && axe === "gauche-droite" ? "ESTIMEE" : e.x?.etat ?? "ESTIMEE");
      r.y = mesure(hg.y, dimInconnue && axe === "haut-bas" ? "ESTIMEE" : e.y?.etat ?? "ESTIMEE");
      if (dimInconnue) avertissements.push(`« ${nomElement(e)} » : taille pas mesurée, sa place après le miroir est estimée.`);
      if (hg.ramene) avertissements.push(`« ${nomElement(e)} » : il dépassait du coin de départ, ramené contre lui.`);
      const rot = e.rotation ?? 0;
      const rotNeuve = normeDeg(axe === "gauche-droite" ? 180 - rot : 360 - rot) as 0 | 90 | 180 | 270;
      r.rotation = e.rotation == null && rotNeuve % 180 === 0 ? e.rotation : rotNeuve;
      return r;
    }
    const mur = e.murRef ? parRef.get(e.murRef) : undefined;
    if (mur && e.position.mm !== null) {
      const L = mur.longueur.mm, w = e.largeur.mm;
      if (L !== null && w !== null) {
        const p = L - e.position.mm - w;
        if (p < 0) avertissements.push(`« ${nomElement(e)} » dépasse du ${nomMur(s, mur.ref)} : remis au début du mur.`);
        r.position = mesure(Math.max(0, Math.round(p)), pireEtat(e.position.etat, mur.longueur.etat, e.largeur.etat));
      } else {
        r.position = { mm: null, etat: "NON_MESUREE" };
        avertissements.push(`« ${nomElement(e)} » : ${L === null ? `le ${nomMur(s, mur.ref)} n'est pas mesuré` : "sa largeur n'est pas mesurée"}, sa position est à reprendre.`);
      }
    }
    return r;
  });

  // Diagonales : le coin d'un mur (son début) = la fin du mur précédent, devenue le début de ce dernier.
  const rangs = new Map(s.murs.map((m, i) => [m.ref, i]));
  const coinRetourne = (ref: string) => {
    const i = rangs.get(ref);
    return i === undefined ? ref : s.murs[(i - 1 + n) % n].ref;
  };
  const controles: ControleSaisie[] | undefined = s.controles?.map((c) => ({ ...c, deMurRef: coinRetourne(c.deMurRef), aMurRef: coinRetourne(c.aMurRef) }));

  return {
    saisie: { ...s, murs: decaler(murs, depart), elements, ...(controles ? { controles } : {}) },
    avertissements: [...new Set(avertissements)],
  };
}

// ── Rotation ──────────────────────────────────────────────────────────────────

const SUIVANTE: Record<DirectionMur, DirectionMur> = { E: "S", S: "O", O: "N", N: "E" };

/**
 * Tourne la pièce de `deg` degrés (sens horaire vu de dessus).
 * Par pas de 90° : exact (caps, directions, éléments libres ; les positions sur les murs ne changent pas).
 * Angle libre : APPROCHÉ — chaque mur reçoit un cap ; les murs d'équerre deviennent des angles connus
 * (capFixe) pour garder la forme, et les éléments libres gardent seulement leur boîte englobante. Pour
 * poser une pièce de biais dans un plan de maison, mieux vaut tourner son PLACEMENT (la fiche ne change pas).
 */
export function tournerSaisie(s: FicheSaisie, deg: number): ResultatTransformation {
  const avertissements: string[] = [];
  const angle = normeDeg(deg);
  if (angle < 1e-9) return { saisie: s, avertissements };
  const pas = Math.abs(angle / 90 - Math.round(angle / 90)) < 1e-9 ? Math.round(angle / 90) % 4 : null;
  const t = (angle * Math.PI) / 180, c = Math.cos(t), si = Math.sin(t);
  const R = (p: Point): Point => [Math.round((p[0] * c - p[1] * si) * 1000) / 1000, Math.round((p[0] * si + p[1] * c) * 1000) / 1000];
  const { coins, libres } = geometrie(s);

  const murs: MurSaisie[] = s.murs.map((m) => {
    if (pas !== null) {
      let d = m.direction;
      for (let k = 0; k < pas; k++) d = SUIVANTE[d];
      return m.cap == null ? { ...m, direction: d } : { ...m, cap: arrondiCap(m.cap + angle), direction: directionDuCap(m.cap + angle) };
    }
    const cap = arrondiCap(capDuMur(m) + angle);
    const libre = estEnBiais(m) && !m.capFixe;
    return { ...m, cap, capFixe: !libre, direction: directionDuCap(cap) };
  });
  if (pas === null && s.murs.some((m) => !estEnBiais(m) || m.capFixe)) {
    avertissements.push("Rotation libre : les angles des murs sont gardés comme angles connus. Pour une pièce de biais dans un plan de maison, tournez plutôt la pièce sur le plan.");
  }
  const coinsNeufs = coins.map(R);
  const rects = new Map<string, Point[]>();
  for (const [ref, r] of libres) rects.set(ref, r.coins.map(R));
  const depart = choisirDepart(coinsNeufs, [...rects.values()], 0);
  const origine = coinsNeufs[depart] ?? [0, 0];

  const elements: ElementSaisie[] = s.elements.map((e) => {
    const rect = rects.get(e.ref);
    if (!rect || e.murRef) return e;
    const hg = coinHautGauche(rect, origine);
    if (hg.ramene) avertissements.push(`« ${nomElement(e)} » : il dépassait du coin de départ, ramené contre lui.`);
    if (pas === null) {
      avertissements.push(`« ${nomElement(e)} » : rotation libre, sa place est approchée par sa boîte englobante.`);
      return { ...e, x: mesure(hg.x, "ESTIMEE"), y: mesure(hg.y, "ESTIMEE") };
    }
    const rot = normeDeg((e.rotation ?? 0) + 90 * pas) as 0 | 90 | 180 | 270;
    return { ...e, x: mesure(hg.x, e.x?.etat ?? "ESTIMEE"), y: mesure(hg.y, e.y?.etat ?? "ESTIMEE"), rotation: rot };
  });

  return { saisie: { ...s, murs: decaler(murs, depart), elements }, avertissements: [...new Set(avertissements)] };
}

// ── Gabarits ──────────────────────────────────────────────────────────────────

/** Contenu JSON d'un gabarit de pièce (GabaritPiece.contenu). */
export interface ContenuGabarit {
  version: 1;
  saisie: FicheSaisie;
}

/**
 * Saisie → gabarit : la forme, les mesures, les sortes de murs et les éléments restent ; les NOTES (de la
 * pièce, des murs, des éléments, des diagonales) partent, et les identifiants deviennent neutres
 * (m1, e1, c1…). Une saisie ne porte ni client, ni lead, ni photo : rien d'autre à retirer.
 */
export function saisieVersGabarit(s: FicheSaisie, nom?: string): ContenuGabarit {
  let k = 0;
  const copie = dupliquerSaisie(s, { nom: nom ?? s.nom, nouvelleRef: () => `r${++k}` });
  // Refs neutres lisibles : m pour les murs, e pour les éléments, c pour les diagonales.
  const renommer = new Map<string, string>();
  copie.murs.forEach((m, i) => renommer.set(m.ref, `m${i + 1}`));
  copie.elements.forEach((e, i) => renommer.set(e.ref, `e${i + 1}`));
  const r = (ref: string | null | undefined) => (ref ? renommer.get(ref) ?? null : null);
  return {
    version: 1,
    saisie: {
      ...copie,
      notes: null,
      murs: copie.murs.map((m) => ({ ...m, ref: r(m.ref)!, note: null })),
      elements: copie.elements.map((e) => ({ ...e, ref: r(e.ref)!, murRef: r(e.murRef), referenceRef: r(e.referenceRef), note: null })),
      ...(copie.controles ? { controles: copie.controles.map((c, i) => ({ ...c, ref: `c${i + 1}`, deMurRef: r(c.deMurRef)!, aMurRef: r(c.aMurRef)!, note: null })) } : {}),
    },
  };
}

/** Gabarit → nouvelle saisie prête à enregistrer (identifiants neufs). */
export function gabaritVersSaisie(g: ContenuGabarit, options: OptionsDuplication = {}): FicheSaisie {
  return dupliquerSaisie(g.saisie, options);
}

/** Lecture prudente d'un contenu de gabarit venu de la base (forme générale seulement ; la validation complète est faite par ficheSaisieSchema). */
export function lireContenuGabarit(json: unknown): ContenuGabarit | null {
  if (!json || typeof json !== "object") return null;
  const o = json as { version?: unknown; saisie?: unknown };
  if (o.version !== 1 || !o.saisie || typeof o.saisie !== "object") return null;
  const s = o.saisie as Partial<FicheSaisie>;
  if (typeof s.type !== "string" || typeof s.nom !== "string" || !Array.isArray(s.murs) || !Array.isArray(s.elements) || !s.hauteurPlafond) return null;
  return { version: 1, saisie: s as FicheSaisie };
}

