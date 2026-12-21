/**
 * Relevé par DEUX STATIONS (laser) — module PUR. Plan mesures-reekon, § 4.3.
 *
 * On pose deux stations A et B dans la pièce (deux marques au sol) et on mesure la distance A–B. Puis,
 * pour chaque coin, dans l'ordre du contour, la distance depuis A et depuis B : le coin est à
 * l'intersection des deux cercles. Aucun angle n'est supposé : la méthode des pièces bizarres.
 *
 * Deux cercles se croisent en deux points, un de chaque côté de la ligne A → B. Le côté du PREMIER coin
 * est dit par l'utilisateur (gauche / droite en regardant de A vers B) ; ensuite il est déduit : par une
 * troisième distance s'il y en a une (station C, distance de contrôle), sinon par la continuité du tour
 * (les coins tournent autour des stations toujours dans le même sens). L'utilisateur peut corriger.
 *
 * Les mesures en surplus (station C, distances de contrôle entre coins) sont ajustées aux moindres
 * carrés : écart de chaque mesure, mesure suspecte, coin douteux. Un coin presque aligné avec deux
 * stations est mal placé (les cercles se coupent en biais) : avertissement « déplace une station ».
 *
 * Repère du calcul : A = (0, 0), B sur l'axe des x (vers l'est), y vers le sud ; « droite » = côté sud.
 */

import { TOLERANCE_ECART_MM } from "../moteur";
import { distance, mursDepuisCoins, resoudre, type MursDepuisCoins, type OptionsMurs, type Point } from "./commun";

export type IdStation = "A" | "B" | "C";
/** Côté de la ligne A → B, en regardant de A vers B. */
export type Cote = "gauche" | "droite";

export interface CoinStations {
  /** Distances mesurées depuis chaque station (mm) ; null ou absente = pas mesurée. */
  distances: Partial<Record<IdStation, number | null>>;
  /** Côté imposé par l'utilisateur ; absent = déduit. */
  cote?: Cote | null;
}

export interface ControleStations {
  /** Coins reliés (rangs dans `coins`). */
  de: number;
  a: number;
  mm: number;
}

export interface ReleveDeuxStations {
  /** Distance A–B (mm). */
  baseMm: number | null;
  /** Troisième station facultative : ses distances à A et à B, et son côté. */
  stationC?: { depuisA: number | null; depuisB: number | null; cote: Cote } | null;
  /** Coins dans l'ordre du contour (sens horaire ou non : le résultat est remis en sens horaire). */
  coins: CoinStations[];
  /** Distances de contrôle entre deux coins (ex. un mur mesuré au ruban). */
  controles?: ControleStations[];
}

export type RefObservation =
  | { genre: "base" }
  | { genre: "stationC"; depuis: "A" | "B" }
  | { genre: "coin"; coin: number; station: IdStation }
  | { genre: "controle"; index: number };

export type GenreAvertissement = "aligne" | "sans-croisement" | "incomplet" | "station-c-alignee" | "sans-base";

export interface AvertissementStations {
  /** Coin concerné (rang), ou null (stations). */
  coin: number | null;
  genre: GenreAvertissement;
  message: string;
}

export interface ResultatDeuxStations {
  stations: Partial<Record<IdStation, Point>>;
  /** Position de chaque coin (null = pas encore assez de distances). */
  coins: (Point | null)[];
  /** Côté retenu pour chaque coin (null = coin non placé ou sur la ligne). */
  cotes: (Cote | null)[];
  /** Vrai = le côté a été déduit (pas imposé par l'utilisateur). */
  coteDeduite: boolean[];
  /** Écart (mm) de chaque mesure avec le relevé ajusté ; positif = la mesure est plus longue. */
  ecarts: { ref: RefObservation; mm: number }[];
  pireEcart: number;
  /** Mesures en surplus (0 = rien ne vérifie rien). */
  surplus: number;
  /** La mesure qui, retirée, fait tout concorder (seulement si elle est seule à le faire). */
  suspecte: { ref: RefObservation; ecartMm: number } | null;
  /** Coin dont les mesures concordent le moins (quand ça ne concorde pas). */
  coinDouteux: number | null;
  avertissements: AvertissementStations[];
  /** Vrai = au moins 3 coins et tous placés. */
  complet: boolean;
}

/** Sous cet angle (degrés) entre les deux visées d'un coin, les cercles se coupent trop en biais. */
export const ANGLE_MIN_CROISEMENT = 15;
/** Deux cercles qui manquent de se toucher de moins que ceci (mm) sont dits tangents (erreur de mesure). */
export const TOLERANCE_TANGENCE_MM = 15;
/** Précision d'une distance au laser ou au ruban (mm, un écart type). */
export const SIGMA_DISTANCE_MM = 1.5;

const ORDRE_STATIONS: IdStation[] = ["A", "B", "C"];
const nomCoin = (i: number) => `coin ${i + 1}`;
const valide = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** Les deux intersections de deux cercles ; null s'ils ne se touchent pas (au-delà de la tolérance). */
export function intersectionCercles(c1: Point, r1: number, c2: Point, r2: number, tolerance = TOLERANCE_TANGENCE_MM): { p: [Point, Point]; tangent: boolean; manqueMm: number } | null {
  const d = distance(c1, c2);
  if (d < 1e-6) return null;
  const ux = (c2[0] - c1[0]) / d, uy = (c2[1] - c1[1]) / d;
  let manque = 0;
  if (r1 + r2 < d) manque = d - (r1 + r2);
  else if (Math.abs(r1 - r2) > d) manque = Math.abs(r1 - r2) - d;
  if (manque > tolerance) return null;
  const a = manque > 0 ? (r1 + r2 < d ? r1 + manque / 2 : r1 > r2 ? r1 - manque / 2 : -(r1 + manque / 2)) : (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = manque > 0 ? 0 : Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const m: Point = [c1[0] + a * ux, c1[1] + a * uy];
  // (−uy, ux) = à droite du sens c1 → c2 à l'écran (y vers le bas).
  return { p: [[m[0] - h * uy, m[1] + h * ux], [m[0] + h * uy, m[1] - h * ux]], tangent: manque > 0 || h < 1, manqueMm: manque };
}

/** Côté d'un point par rapport à la ligne A → B (null = sur la ligne, à 1 mm près). */
export function coteDe(A: Point, B: Point, p: Point): Cote | null {
  const L = distance(A, B) || 1;
  const c = ((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0])) / L;
  return Math.abs(c) < 1 ? null : c > 0 ? "droite" : "gauche";
}

/** Angle (degrés, 0–90) entre les visées d'un point vers deux stations : petit = croisement en biais. */
export function angleCroisement(p: Point, s1: Point, s2: Point): number {
  const a = [s1[0] - p[0], s1[1] - p[1]], b = [s2[0] - p[0], s2[1] - p[1]];
  const sin = Math.abs(a[0] * b[1] - a[1] * b[0]) / ((Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1])) || 1);
  return (Math.asin(Math.min(1, sin)) * 180) / Math.PI;
}

const angleAutour = (o: Point, p: Point) => Math.atan2(p[1] - o[1], p[0] - o[0]);
const pas = (a: number, b: number) => { let d = b - a; while (d <= -Math.PI) d += 2 * Math.PI; while (d > Math.PI) d -= 2 * Math.PI; return d; };

// ── Ajustement aux moindres carrés ────────────────────────────────────────────────────────────────

/** Point inconnu : B n'a que x (A fixe, B sur l'axe des x) ; C et les coins ont x et y. */
type CleP = IdStation | number;
interface Observation { ref: RefObservation; p: CleP; q: CleP; mm: number; sigma: number }
interface Ajuste { pos: Map<CleP, Point>; cout: number; residus: number[] }

function ajuster(init: Map<CleP, Point>, obs: Observation[]): Ajuste | null {
  // Inconnues : xB, puis (x, y) de chaque autre point (C, coins).
  const libres = [...init.keys()].filter((k) => k !== "A" && k !== "B");
  const idx = new Map<CleP, number>();
  libres.forEach((k, i) => idx.set(k, 1 + 2 * i));
  const m = 1 + 2 * libres.length;
  const versU = (pos: Map<CleP, Point>) => {
    const u = new Array<number>(m).fill(0);
    u[0] = pos.get("B")![0];
    for (const k of libres) { const p = pos.get(k)!; u[idx.get(k)!] = p[0]; u[idx.get(k)! + 1] = p[1]; }
    return u;
  };
  const deU = (u: number[]) => {
    const pos = new Map<CleP, Point>([["A", [0, 0]], ["B", [u[0], 0]]]);
    for (const k of libres) pos.set(k, [u[idx.get(k)!], u[idx.get(k)! + 1]]);
    return pos;
  };
  const residus = (pos: Map<CleP, Point>) => obs.map((o) => (distance(pos.get(o.p)!, pos.get(o.q)!) - o.mm) / o.sigma);
  const cout = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
  let u = versU(init);
  let pos = deU(u);
  let r = residus(pos);
  let c = cout(r);
  let lambda = 1e-6;
  for (let it = 0; it < 50; it++) {
    const J: number[][] = obs.map(() => new Array<number>(m).fill(0));
    obs.forEach((o, k) => {
      const P = pos.get(o.p)!, Q = pos.get(o.q)!;
      const d = distance(P, Q) || 1e-9;
      const gx = (P[0] - Q[0]) / d / o.sigma, gy = (P[1] - Q[1]) / d / o.sigma;
      const poser = (cle: CleP, sx: number, sy: number) => {
        if (cle === "A") return;
        if (cle === "B") { J[k][0] += sx; return; }
        const j = idx.get(cle)!;
        J[k][j] += sx; J[k][j + 1] += sy;
      };
      poser(o.p, gx, gy);
      poser(o.q, -gx, -gy);
    });
    const JtJ = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const Jtr = new Array<number>(m).fill(0);
    for (let k = 0; k < obs.length; k++) for (let a = 0; a < m; a++) {
      const ja = J[k][a];
      if (!ja) continue;
      Jtr[a] += ja * r[k];
      for (let b = 0; b < m; b++) JtJ[a][b] += ja * J[k][b];
    }
    // Sans amortissement : une inconnue que rien ne tient rend le système singulier (refusé).
    if (it === 0) {
      const unite = new Array<number>(m).fill(0);
      unite[0] = 1;
      if (!resoudre(JtJ, unite)) return null;
    }
    let mieux = false;
    for (let essai = 0; essai < 8; essai++) {
      const A = JtJ.map((l, a) => l.map((v, b) => (a === b ? v * (1 + lambda) + 1e-12 : v)));
      const d = resoudre(A, Jtr.map((v) => -v));
      if (d) {
        const v = u.map((x, j) => x + d[j]);
        const pv = deU(v);
        const rv = residus(pv);
        const cv = cout(rv);
        if (cv <= c) {
          const gain = c - cv;
          u = v; pos = pv; r = rv; c = cv; lambda = Math.max(lambda / 4, 1e-12); mieux = true;
          if (gain < 1e-10 * (1 + c)) it = 1e9;
          break;
        }
      }
      lambda *= 8;
    }
    if (!mieux) break;
  }
  return { pos, cout: c, residus: r };
}

// ── Choix des côtés laissés à la continuité ───────────────────────────────────────────────────────

/** Deux segments se croisent-ils franchement (hors bouts) ? */
function seCroisent(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

function dedans(p: Point, c: Point[]): boolean {
  let d = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    if ((c[i][1] > p[1]) !== (c[j][1] > p[1]) && p[0] < ((c[j][0] - c[i][0]) * (p[1] - c[i][1])) / (c[j][1] - c[i][1]) + c[i][0]) d = !d;
  }
  return d;
}

/** Angles intérieurs courants d'une pièce : d'équerre, rentrant, pan coupé. */
const ANGLES_COURANTS = [90, 270, 135, 225, 45, 315];

/**
 * Note d'un contour (plus bas = plus plausible) : murs qui se croisent (très improbable), stations hors de
 * la pièce (improbable : on les pose dedans), puis angles intérieurs loin des angles courants.
 */
export function noteContour(c: Point[], stations: Point[]): number {
  const n = c.length;
  let note = 0;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (seCroisent(c[i], c[(i + 1) % n], c[j], c[(j + 1) % n])) note += 1000;
  }
  for (const s of stations) if (!dedans(s, c)) note += 100;
  let aire = 0;
  for (let i = 0; i < n; i++) aire += c[i][0] * c[(i + 1) % n][1] - c[(i + 1) % n][0] * c[i][1];
  const signe = aire >= 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const p = c[(i - 1 + n) % n], q = c[i], s = c[(i + 1) % n];
    const e1 = [q[0] - p[0], q[1] - p[1]], e2 = [s[0] - q[0], s[1] - q[1]];
    const tour = (Math.atan2(e1[0] * e2[1] - e1[1] * e2[0], e1[0] * e2[0] + e1[1] * e2[1]) * 180) / Math.PI;
    const interieur = 180 - signe * tour;
    note += Math.min(...ANGLES_COURANTS.map((t) => Math.abs(interieur - t))) / 10;
  }
  return note;
}

/**
 * Choix des côtés laissés libres : la combinaison au contour le plus plausible (toutes les combinaisons
 * jusqu'à 12 coins libres, sinon on retourne un coin à la fois tant que ça améliore).
 */
function choisirCotes(coins: { cands: [Point, Point]; choix: 0 | 1; libre: boolean }[], stations: Point[]): (0 | 1)[] {
  const libres = coins.map((c, k) => (c.libre ? k : -1)).filter((k) => k >= 0);
  const choix = coins.map((c) => c.choix);
  const noter = (ch: (0 | 1)[]) => noteContour(coins.map((c, k) => c.cands[ch[k]]), stations);
  let meilleur = { ch: choix.slice(), note: noter(choix) };
  if (libres.length <= 12) {
    for (let masque = 0; masque < 1 << libres.length; masque++) {
      const ch = choix.slice();
      libres.forEach((k, b) => { if (masque & (1 << b)) ch[k] = ch[k] === 0 ? 1 : 0; });
      const note = noter(ch);
      if (note < meilleur.note - 1e-9) meilleur = { ch, note };
    }
    return meilleur.ch;
  }
  for (let tour = 0, mieux = true; mieux && tour < 20; tour++) {
    mieux = false;
    for (const k of libres) {
      const ch = meilleur.ch.slice();
      ch[k] = ch[k] === 0 ? 1 : 0;
      const note = noter(ch);
      if (note < meilleur.note - 1e-9) { meilleur = { ch, note }; mieux = true; }
    }
  }
  return meilleur.ch;
}

// ── Calcul ────────────────────────────────────────────────────────────────────────────────────────

export interface OptionsStations {
  /** Précision d'une distance (mm, écart type) ; défaut SIGMA_DISTANCE_MM. */
  sigmaMm?: number;
  /** Au-delà de cet écart (mm), une mesure ne concorde pas ; défaut TOLERANCE_ECART_MM. */
  toleranceMm?: number;
}

/** Calcule le relevé ; null tant que la distance A–B manque. Tolère un relevé incomplet (schéma en direct). */
export function calculerDeuxStations(r: ReleveDeuxStations, o: OptionsStations = {}): ResultatDeuxStations | null {
  const sigma = o.sigmaMm ?? SIGMA_DISTANCE_MM;
  const tolerance = o.toleranceMm ?? TOLERANCE_ECART_MM;
  if (!valide(r.baseMm)) return null;
  const avertissements: AvertissementStations[] = [];
  const A: Point = [0, 0], B: Point = [r.baseMm, 0];
  const stations: Partial<Record<IdStation, Point>> = { A, B };

  // Station C : par ses deux distances, du côté choisi.
  if (r.stationC && valide(r.stationC.depuisA) && valide(r.stationC.depuisB)) {
    const x = intersectionCercles(A, r.stationC.depuisA, B, r.stationC.depuisB);
    if (!x) avertissements.push({ coin: null, genre: "sans-croisement", message: "Station C : ses deux distances ne se rejoignent pas avec la distance A–B. Reprenez-les." });
    else {
      stations.C = r.stationC.cote === "droite" ? x.p[0] : x.p[1];
      if (angleCroisement(stations.C, A, B) < ANGLE_MIN_CROISEMENT || x.tangent)
        avertissements.push({ coin: null, genre: "station-c-alignee", message: "La station C est presque sur la ligne A–B : déplacez-la sur le côté, elle ne vérifie presque rien." });
    }
  }

  // Placement initial des coins, un par un dans l'ordre du contour.
  const n = r.coins.length;
  const coins: (Point | null)[] = new Array(n).fill(null);
  const cotes: (Cote | null)[] = new Array(n).fill(null);
  const coteDeduite: boolean[] = new Array(n).fill(false);
  const centre: Point = (() => {
    const s = Object.values(stations) as Point[];
    return [s.reduce((t, p) => t + p[0], 0) / s.length, s.reduce((t, p) => t + p[1], 0) / s.length];
  })();
  let sens = 0; // sens de rotation des coins autour des stations (+1, −1), une fois établi
  const places: number[] = [];
  const candidats: ([Point, Point] | null)[] = new Array(n).fill(null);
  const choixDe: (0 | 1)[] = new Array(n).fill(0);
  /** Vrai = côté choisi par la seule continuité du tour (rien d'autre ne le tranche). */
  const libre: boolean[] = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const c = r.coins[i];
    const dispo = ORDRE_STATIONS.filter((s) => stations[s] && valide(c.distances[s]));
    if (dispo.length < 2) {
      if (dispo.length || Object.values(c.distances).some(valide)) avertissements.push({ coin: i, genre: "incomplet", message: `${nomCoin(i)} : il faut sa distance depuis deux stations.` });
      continue;
    }
    // Paire de stations qui croise le mieux ce coin (A–B d'abord, sauf croisement en biais).
    let meilleur: { x: NonNullable<ReturnType<typeof intersectionCercles>>; s: [IdStation, IdStation]; angle: number } | null = null;
    for (let a = 0; a < dispo.length; a++) for (let b = a + 1; b < dispo.length; b++) {
      const s1 = dispo[a], s2 = dispo[b];
      const x = intersectionCercles(stations[s1]!, c.distances[s1]!, stations[s2]!, c.distances[s2]!);
      if (!x) continue;
      const angle = x.tangent ? 0 : angleCroisement(x.p[0], stations[s1]!, stations[s2]!);
      if (!meilleur || angle > meilleur.angle + 5) meilleur = { x, s: [s1, s2], angle };
    }
    if (!meilleur) {
      avertissements.push({ coin: i, genre: "sans-croisement", message: `${nomCoin(i)} : ses distances ne se rejoignent pas (la somme est plus courte que l'écart entre les stations). Reprenez-les.` });
      continue;
    }
    const cands = meilleur.x.p;
    candidats[i] = cands;
    const etiquette = cands.map((p) => coteDe(A, B, p));
    let choix: 0 | 1 = 0;
    const imposee = c.cote ?? null;
    if (imposee && etiquette[0] !== etiquette[1]) {
      choix = etiquette[0] === imposee ? 0 : 1;
    } else if (etiquette[0] === etiquette[1]) {
      choix = 0; // sur la ligne : un seul point
    } else {
      // 1) Une troisième distance (autre station) tranche.
      const autres = dispo.filter((s) => !meilleur!.s.includes(s));
      const ecartAutres = (p: Point) => autres.reduce((t, s) => t + Math.abs(distance(p, stations[s]!) - c.distances[s]!), 0);
      // 2) Une distance de contrôle vers un coin déjà placé tranche aussi.
      const ctl = (r.controles ?? []).filter((k) => valide(k.mm) && ((k.de === i && coins[k.a]) || (k.a === i && coins[k.de])));
      const ecartCtl = (p: Point) => ctl.reduce((t, k) => t + Math.abs(distance(p, coins[k.de === i ? k.a : k.de]!) - k.mm), 0);
      const e0 = ecartAutres(cands[0]) + ecartCtl(cands[0]), e1 = ecartAutres(cands[1]) + ecartCtl(cands[1]);
      if ((autres.length || ctl.length) && Math.abs(e0 - e1) > 3 * tolerance) choix = e0 <= e1 ? 0 : 1;
      else if (places.length === 0) {
        choix = etiquette[0] === (imposee ?? "droite") ? 0 : 1;
      } else {
        // 3) Continuité du tour : les coins tournent autour des stations dans le même sens, à petits pas.
        const prec = coins[places[places.length - 1]]!;
        const a0 = angleAutour(centre, prec);
        const note = (p: Point) => {
          if (places.some((k) => distance(coins[k]!, p) < 50)) return Infinity; // déjà un coin là : c'est son reflet
          const d = pas(a0, angleAutour(centre, p));
          if (Math.abs(d) < (2 * Math.PI) / 180) return Infinity;
          return Math.abs(d) + (sens !== 0 && Math.sign(d) !== sens ? 2 * Math.PI : 0);
        };
        const n0 = note(cands[0]), n1 = note(cands[1]);
        choix = n0 === n1 ? (etiquette[0] === "droite" ? 0 : 1) : n0 < n1 ? 0 : 1;
        libre[i] = true;
      }
      coteDeduite[i] = true;
    }
    choixDe[i] = choix;
    const p = cands[choix];
    coins[i] = p;
    cotes[i] = coteDe(A, B, p);
    if (places.length) {
      const d = pas(angleAutour(centre, coins[places[places.length - 1]]!), angleAutour(centre, p));
      if (sens === 0 && Math.abs(d) > (2 * Math.PI) / 180) sens = Math.sign(d);
    }
    places.push(i);
  }
  // Côtés déduits par la seule continuité : on garde le contour le plus plausible (voir choisirCotes).
  if (places.length >= 3 && places.some((i) => libre[i])) {
    const meilleurs = choisirCotes(places.map((i) => ({ cands: candidats[i]!, choix: choixDe[i], libre: libre[i] })), [A, B]);
    places.forEach((i, k) => { choixDe[i] = meilleurs[k]; coins[i] = candidats[i]![meilleurs[k]]; cotes[i] = coteDe(A, B, coins[i]!); });
  }

  // Observations.
  const obs: Observation[] = [{ ref: { genre: "base" }, p: "A", q: "B", mm: r.baseMm, sigma }];
  if (stations.C && r.stationC) {
    obs.push({ ref: { genre: "stationC", depuis: "A" }, p: "C", q: "A", mm: r.stationC.depuisA!, sigma });
    obs.push({ ref: { genre: "stationC", depuis: "B" }, p: "C", q: "B", mm: r.stationC.depuisB!, sigma });
  }
  for (const i of places) for (const s of ORDRE_STATIONS) {
    const d = r.coins[i].distances[s];
    if (stations[s] && valide(d)) obs.push({ ref: { genre: "coin", coin: i, station: s }, p: i, q: s, mm: d, sigma });
  }
  (r.controles ?? []).forEach((k, index) => {
    if (valide(k.mm) && k.de !== k.a && coins[k.de] && coins[k.a]) obs.push({ ref: { genre: "controle", index }, p: k.de, q: k.a, mm: k.mm, sigma });
  });

  const init = new Map<CleP, Point>([["A", A], ["B", B]]);
  if (stations.C) init.set("C", stations.C);
  for (const i of places) init.set(i, coins[i]!);
  const inconnues = 1 + 2 * (init.size - 2);
  const surplus = Math.max(0, obs.length - inconnues);
  const base = ajuster(init, obs);
  const pos = base?.pos ?? init;
  const residuMm = (o: Observation, p: Map<CleP, Point>) => o.mm - distance(p.get(o.p)!, p.get(o.q)!);
  const ecarts = obs.map((ob) => ({ ref: ob.ref, mm: Math.round(residuMm(ob, pos) * 10) / 10 }));
  const pireEcart = ecarts.reduce((s, e) => Math.max(s, Math.abs(e.mm)), 0);

  // Mesure suspecte : la SEULE dont le retrait fait tout concorder.
  let suspecte: ResultatDeuxStations["suspecte"] = null;
  let coinDouteux: number | null = null;
  if (base && pireEcart > tolerance && surplus >= 1) {
    const expliquent: { k: number; aj: Ajuste }[] = [];
    obs.forEach((ob, k) => {
      if (Math.abs(ecarts[k].mm) < 0.5) return;
      const reste = obs.filter((_, j) => j !== k);
      if (reste.length < inconnues) return;
      const aj = ajuster(base.pos, reste);
      if (aj && aj.cout < base.cout * 0.1 && Math.max(...reste.map((x) => Math.abs(residuMm(x, aj.pos)))) <= tolerance) expliquent.push({ k, aj });
    });
    if (expliquent.length === 1) {
      const { k, aj } = expliquent[0];
      suspecte = { ref: obs[k].ref, ecartMm: Math.round(residuMm(obs[k], aj.pos)) };
    }
    // Coin douteux : celui dont les mesures s'écartent le plus.
    const parCoin = new Map<number, number>();
    obs.forEach((ob, k) => {
      for (const cle of [ob.p, ob.q]) if (typeof cle === "number") parCoin.set(cle, (parCoin.get(cle) ?? 0) + ecarts[k].mm ** 2);
    });
    let pire = 0;
    for (const [i, v] of parCoin) if (v > pire) { pire = v; coinDouteux = i; }
  }

  // Positions ajustées, et coins mal croisés.
  const posC = pos.get("C");
  if (posC) stations.C = posC;
  stations.B = pos.get("B") ?? B;
  for (const i of places) {
    const p = pos.get(i)!;
    coins[i] = p;
    cotes[i] = coteDe(stations.A!, stations.B!, p);
    const vus = ORDRE_STATIONS.filter((s) => stations[s] && valide(r.coins[i].distances[s]));
    let mieux = 0;
    for (let a = 0; a < vus.length; a++) for (let b = a + 1; b < vus.length; b++) mieux = Math.max(mieux, angleCroisement(p, stations[vus[a]]!, stations[vus[b]]!));
    if (mieux < ANGLE_MIN_CROISEMENT)
      avertissements.push({ coin: i, genre: "aligne", message: `${nomCoin(i)} est presque aligné avec les stations : sa position est imprécise. Déplacez une station (ou ajoutez la station C) pour que les visées se croisent mieux.` });
  }

  return {
    stations,
    coins,
    cotes,
    coteDeduite,
    ecarts,
    pireEcart,
    surplus,
    suspecte,
    coinDouteux,
    avertissements,
    complet: n >= 3 && coins.every((c) => c !== null),
  };
}

/** Murs de la pièce relevée (sens horaire, redressée) ; null tant que le relevé n'est pas complet. */
export function mursDeuxStations(res: ResultatDeuxStations, o: OptionsMurs = {}): MursDepuisCoins | null {
  if (!res.complet) return null;
  return mursDepuisCoins(res.coins as Point[], o);
}

/** Texte court d'une mesure, pour les messages (« distance A → coin 3 »). */
export function nomObservation(ref: RefObservation): string {
  switch (ref.genre) {
    case "base": return "distance A–B";
    case "stationC": return `distance C–${ref.depuis}`;
    case "coin": return `distance ${ref.station} → ${nomCoin(ref.coin)}`;
    case "controle": return `distance de contrôle n° ${ref.index + 1}`;
  }
}
