/**
 * Luminaires, tabourets et chaises choisis par le client (styles styleLuminaires, nombreLuminaires, encastres,
 * styleTabourets, nombreTabourets, styleChaises… du registre scene/styles.ts). Module PUR.
 *
 * - Les modules `luminaires` et `tabourets` gardent les positions du plan tant que le nombre vaut « origine » (défaut) :
 *   une scène d'avant s'affiche pareil. Un nombre choisi (ou le style linéaire) répartit les suspensions sur la longueur
 *   du comptoir de l'îlot (ou de la table) sous lequel elles sont, les tabourets du côté repas de l'îlot (24 po par
 *   place en « auto », 20 po au moins, 26 au plus entre deux places).
 * - Hauteur automatique, seulement si le style est offert et que le module n'impose rien : bas des suspensions à
 *   32 po au-dessus du comptoir ou de la table ; assise des tabourets = dessus du comptoir − 11 po (comptoir 36 po →
 *   25 po, bar 42 po → 31 po).
 * - Encastrés au plafond (« oui ») : grille d'environ 60 po dans chaque pièce (hors pièces de contexte), sans doublon
 *   au-dessus d'une suspension.
 * Appliqué par build/modulesActifs : boîtes, métré, devis par spécialité et décor voient les mêmes positions.
 */

import { pointLocal, repereLibre } from "../build/repere";
import type { Choix, ConfigScene, Module, Point } from "./schema";
import { STYLES, type CleStyle } from "./styles";
import type { StyleLuminaire } from "./mobilier-liste";

type ModuleDe<T extends Module["type"]> = Extract<Module, { type: T }>;

/** Dessus où l'on mange (comptoir d'îlot / péninsule, table), dans son repère local (s le long, t en travers). */
export interface SurfaceRepas {
  id?: string;
  type: "ilot" | "peninsule" | "table";
  o: Point; u: Point; n: Point;
  sMin: number; sMax: number;
  /** Milieu du dessus en travers (sous les suspensions). */
  tMid: number;
  /** Centre des tabourets en travers (côté repas), null pour une table. */
  tAssise: number | null;
  /** Hauteur du dessus (po). */
  dessus: number;
  /** Emprise du dessus dans le plan. */
  rect: { x0: number; y0: number; x1: number; y1: number };
}

const DEBORD = 17, DEBORD_LATERAL = 6, HAUTEUR_BAS = 34.5, EP_COMPTOIR = 1.5, HAUTEUR_TABLE = 29.5;

export function surfacesRepas(modules: Module[]): SurfaceRepas[] {
  const out: SurfaceRepas[] = [];
  for (const m of modules) {
    if (m.type === "ilot" || m.type === "peninsule") {
      const r = repereLibre(m.x, m.y, m.w, m.d, m.face ?? "y+");
      const deb = m.debord ?? DEBORD, lat = m.debordLateral ?? DEBORD_LATERAL;
      const df = m.type === "ilot" ? m.doubleFace ?? 0 : 0;
      const t0 = -(df + deb), t1 = r.D;
      out.push(surface(m.id, m.type, r, -lat, r.L + lat, t0, t1, t0 + 4, (m.hauteur ?? HAUTEUR_BAS) + EP_COMPTOIR));
    } else if (m.type === "table") {
      const longY = m.d >= m.w;
      const r = longY ? { o: [m.x, m.y] as Point, u: [0, 1] as Point, n: [1, 0] as Point, L: m.d, D: m.w } : { o: [m.x, m.y] as Point, u: [1, 0] as Point, n: [0, 1] as Point, L: m.w, D: m.d };
      out.push(surface(m.id, "table", r, 0, r.L, 0, r.D, null, m.hauteur ?? HAUTEUR_TABLE));
    }
  }
  return out;
}

function surface(id: string | undefined, type: SurfaceRepas["type"], r: { o: Point; u: Point; n: Point }, sMin: number, sMax: number, t0: number, t1: number, tAssise: number | null, dessus: number): SurfaceRepas {
  const coins = [pointLocal(r, sMin, t0), pointLocal(r, sMax, t1)];
  return {
    id, type, o: r.o, u: r.u, n: r.n, sMin, sMax, tMid: (t0 + t1) / 2, tAssise, dessus,
    rect: { x0: Math.min(coins[0][0], coins[1][0]), y0: Math.min(coins[0][1], coins[1][1]), x1: Math.max(coins[0][0], coins[1][0]), y1: Math.max(coins[0][1], coins[1][1]) },
  };
}

const centroide = (pts: Point[]): Point => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
const distanceRect = (p: Point, r: SurfaceRepas["rect"]) => Math.hypot(Math.max(r.x0 - p[0], 0, p[0] - r.x1), Math.max(r.y0 - p[1], 0, p[1] - r.y1));

/** Surface sous des suspensions : celle dont le dessus contient leur centre (marge 6 po), l'îlot d'abord. */
export function surfaceSousLuminaires(positions: Point[], surfaces: SurfaceRepas[]): SurfaceRepas | null {
  if (!positions.length) return null;
  const c = centroide(positions);
  const tri = [...surfaces].sort((a, b) => (a.type === "table" ? 1 : 0) - (b.type === "table" ? 1 : 0));
  return tri.find((s) => distanceRect(c, s.rect) <= 6) ?? null;
}

/** Îlot ou péninsule des tabourets : le plus proche de leur centre (36 po au plus). Positions = coin de la place (14 po). */
export function surfaceDesTabourets(positions: Point[], surfaces: SurfaceRepas[]): SurfaceRepas | null {
  if (!positions.length) return null;
  const c = centroide(positions.map(([x, y]) => [x + 7, y + 7] as Point));
  let best: SurfaceRepas | null = null, dmin = 36;
  for (const s of surfaces) {
    if (s.tAssise === null) continue;
    const d = distanceRect(c, s.rect);
    if (d <= dmin) { dmin = d; best = s; }
  }
  return best;
}

const styleDe = (choix: Choix, k: CleStyle): string => choix.styles?.[k] ?? STYLES[k].defaut;
const offert = (scene: ConfigScene, k: CleStyle) => !!scene.styles?.[k];

/** Longueur (po) d'un luminaire linéaire au-dessus d'une surface : 60 % du dessus, entre 30 et 60 po. */
export function longueurLineaire(s: SurfaceRepas | null): number {
  if (!s) return 36;
  return Math.max(30, Math.min(60, Math.round(((s.sMax - s.sMin) * 0.6) / 6) * 6));
}

/** Modules ajustés selon les choix (mêmes objets si rien ne change ; jamais de mutation de la scène). */
export function ajusterMobilier<T extends { module: Module }>(scene: ConfigScene, choix: Choix, actifs: T[]): T[] {
  const st = scene.styles;
  if (!st || !(st.styleLuminaires || st.nombreLuminaires || st.styleTabourets || st.nombreTabourets)) return actifs;
  const surfaces = surfacesRepas(actifs.map((a) => a.module));
  return actifs.map((a) => {
    const m = a.module;
    if (m.type === "luminaires") {
      const mod = ajusterLuminaires(scene, choix, m, surfaces);
      return mod === m ? a : { ...a, module: mod };
    }
    if (m.type === "tabourets") {
      const mod = ajusterTabourets(scene, choix, m, surfaces);
      return mod === m ? a : { ...a, module: mod };
    }
    return a;
  });
}

function ajusterLuminaires(scene: ConfigScene, choix: Choix, m: ModuleDe<"luminaires">, surfaces: SurfaceRepas[]): ModuleDe<"luminaires"> {
  const s = surfaceSousLuminaires(m.positions, surfaces);
  if (!s) return m;
  const style = styleDe(choix, "styleLuminaires") as StyleLuminaire;
  const nombre = offert(scene, "nombreLuminaires") ? styleDe(choix, "nombreLuminaires") : "origine";
  const n = style === "lineaire" ? 1 : nombre === "origine" ? null : Math.max(1, Math.min(maxLuminaires(s), Number(nombre) || 1));
  let out = m;
  if (n) {
    const Lc = s.sMax - s.sMin, sc = (s.sMin + s.sMax) / 2, pas = Math.min(36, Lc / n);
    const positions = Array.from({ length: n }, (_, i) => arrondir(pointLocal(s, sc + (i - (n - 1) / 2) * pas, s.tMid)));
    out = { ...out, positions };
  }
  if (offert(scene, "styleLuminaires") && m.hauteurBas === undefined) out = { ...out, hauteurBas: Math.min(s.dessus + 32, scene.plafond - 24) };
  return out;
}

function ajusterTabourets(scene: ConfigScene, choix: Choix, m: ModuleDe<"tabourets">, surfaces: SurfaceRepas[]): ModuleDe<"tabourets"> {
  const s = surfaceDesTabourets(m.positions, surfaces);
  if (!s || s.tAssise === null) return m;
  const nombre = offert(scene, "nombreTabourets") ? styleDe(choix, "nombreTabourets") : "origine";
  let out = m;
  const Lc = s.sMax - s.sMin, sc = (s.sMin + s.sMax) / 2;
  if (nombre !== "origine") {
    const voulu = nombre === "auto" ? tabouretsConfortables(s) : Number(nombre) || 1;
    const n = Math.max(1, Math.min(voulu, maxTabourets(s)));
    const pas = Math.min(26, Lc / n);
    const positions = Array.from({ length: n }, (_, i) => {
      const [x, y] = pointLocal(s, sc + (i - (n - 1) / 2) * pas, s.tAssise!);
      return arrondir([x - 7, y - 7]);
    });
    out = { ...out, positions };
  } else if (offert(scene, "styleTabourets") || offert(scene, "nombreTabourets")) {
    // places du plan gardées, mais le long du porte-à-faux : à la profondeur d'assise, dans la longueur du comptoir,
    // jamais l'une dans l'autre (une place du plan mal placée, ex. coordonnées du centre au lieu du coin, est ramenée)
    const n = m.positions.length;
    const ss = m.positions.map(([x, y]) => (x + 7 - s.o[0]) * s.u[0] + (y + 7 - s.o[1]) * s.u[1]).sort((a, b) => a - b);
    const min = s.sMin + 7, max = s.sMax - 7;
    let pos = ss;
    const serres = ss.some((v, i) => i > 0 && v - ss[i - 1] < 18);
    if (serres || ss[n - 1] - ss[0] > max - min) {
      const pas = n > 1 ? Math.min(26, (max - min) / (n - 1)) : 0;
      pos = ss.map((_, i) => sc + (i - (n - 1) / 2) * pas);
    } else {
      const dec = Math.max(0, min - ss[0]) - Math.max(0, ss[n - 1] - max);
      pos = ss.map((v) => v + dec);
    }
    const positions = pos.map((v) => { const [x, y] = pointLocal(s, v, s.tAssise!); return arrondir([x - 7, y - 7]); });
    if (positions.some((p, i) => p[0] !== m.positions[i]?.[0] || p[1] !== m.positions[i]?.[1])) out = { ...out, positions };
  }
  if (offert(scene, "styleTabourets") && m.hauteurAssise === undefined) out = { ...out, hauteurAssise: hauteurAssise(s.dessus) };
  return out;
}

/** Largeur d'une place au comptoir : 22 po au moins (nombre maximal), 24 po pour être à l'aise (« Selon la longueur »). */
export const PLACE_MIN = 22, PLACE_CONFORT = 24;
/** Tabourets qui entrent le long du côté repas (22 po par place, 12 au plus). */
export function maxTabourets(s: SurfaceRepas): number {
  return Math.max(1, Math.min(12, Math.floor((s.sMax - s.sMin) / PLACE_MIN)));
}
/** Nombre confortable (24 po par place) : la valeur « Selon la longueur ». */
export function tabouretsConfortables(s: SurfaceRepas): number {
  return Math.max(1, Math.min(maxTabourets(s), Math.floor((s.sMax - s.sMin) / PLACE_CONFORT)));
}
/** Suspensions au-dessus d'un dessus : une par 20 po de longueur, 3 au plus. */
export function maxLuminaires(s: SurfaceRepas): number {
  return Math.max(1, Math.min(3, Math.floor((s.sMax - s.sMin) / 20)));
}

/**
 * Plus grand nombre de tabourets / de suspensions permis par le plan (le plus petit des dessus concernés) ; null si
 * aucun module ne se rattache à un dessus. Sert aux règles (valeurs grisées) et à la page client.
 */
export function placesMobilier(modules: Module[]): { tabourets: number | null; luminaires: number | null } {
  const surfaces = surfacesRepas(modules);
  let tab: number | null = null, lum: number | null = null;
  for (const m of modules) {
    if (m.type === "tabourets") { const s = surfaceDesTabourets(m.positions, surfaces); if (s) tab = Math.min(tab ?? Infinity, maxTabourets(s)); }
    if (m.type === "luminaires") { const s = surfaceSousLuminaires(m.positions, surfaces); if (s) lum = Math.min(lum ?? Infinity, maxLuminaires(s)); }
  }
  return { tabourets: tab, luminaires: lum };
}

/**
 * Chaises autour d'une table : la moitié de chaque côté tant qu'elles entrent (20 po par chaise le long du côté) ;
 * sinon, autant que la place le permet de chaque côté et les autres aux bouts (une par bout). Avant (QA 2026-12-05) :
 * 6 chaises sur une table de 56 po se chevauchaient. Ne change rien quand tout entrait déjà (mêmes places qu'avant).
 */
export function repartitionChaises(n: number, len: number): { cotes: [number, number]; bouts: number } {
  const parCote = Math.ceil(n / 2), cap = Math.max(1, Math.floor(len / 20));
  if (parCote <= cap) return { cotes: [parCote, n - parCote], bouts: 0 };
  const c0 = Math.min(cap, parCote), c1 = Math.min(cap, n - parCote);
  return { cotes: [c0, c1], bouts: Math.min(2, n - c0 - c1) };
}

/** Assise d'un tabouret pour un dessus donné : 11 po plus bas, entre 24 (comptoir) et 31 po (bar). */
export function hauteurAssise(dessus: number): number {
  return Math.max(24, Math.min(31, Math.round(dessus - 11)));
}

const arrondir = (p: Point): Point => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];

/** Forme d'un module de luminaires (rendu) : style, fini (null = modèle d'origine), axe et longueur d'un linéaire. */
export interface FormeLuminaires { style: StyleLuminaire; fini: string | null; axe: Point; longueur: number | null }

export function formeLuminaires(scene: ConfigScene, choix: Choix, mod: ModuleDe<"luminaires">, modules: Module[]): FormeLuminaires {
  const style = (offert(scene, "styleLuminaires") ? styleDe(choix, "styleLuminaires") : "globe") as StyleLuminaire;
  const s = style === "lineaire" ? surfaceSousLuminaires(mod.positions, surfacesRepas(modules)) : null;
  return {
    style,
    fini: style === "globe" ? null : styleDe(choix, "finiLuminaires"),
    axe: s?.u ?? [1, 0],
    longueur: style === "lineaire" ? longueurLineaire(s) : null,
  };
}

function dansPolygone(p: Point, poly: Point[]): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

/** Encastrés au plafond (positions du plan) si le client les a choisis ; `modules` = modules actifs (ajustés). */
export function encastres(scene: ConfigScene, choix: Choix, modules: Module[]): { piece: string; position: Point }[] {
  if (!offert(scene, "encastres") || styleDe(choix, "encastres") !== "oui") return [];
  const suspensions = modules.flatMap((m) => (m.type === "luminaires" ? m.positions : []));
  const out: { piece: string; position: Point }[] = [];
  for (const p of scene.pieces) {
    if (p.contexte) continue;
    const xs = p.polygone.map((q) => q[0]), ys = p.polygone.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const nx = Math.max(1, Math.round((x1 - x0) / 60)), ny = Math.max(1, Math.round((y1 - y0) / 60));
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const pt: Point = arrondir([x0 + ((i + 0.5) * (x1 - x0)) / nx, y0 + ((j + 0.5) * (y1 - y0)) / ny]);
      if (!dansPolygone(pt, p.polygone)) continue;
      if (suspensions.some((q) => Math.hypot(q[0] - pt[0], q[1] - pt[1]) < 14)) continue;
      out.push({ piece: p.nom, position: pt });
    }
  }
  return out;
}

const nomDe = (k: CleStyle, v: string) => STYLES[k].valeurs.find((x) => x.cle === v)?.nom ?? v;

/**
 * Luminaires, tabourets et chaises en texte (récapitulatif, planche) : « Luminaires : 3 suspensions, cloche en métal,
 * fini laiton ». Seulement les styles offerts ; `cles` = styles résumés (à ne pas répéter ailleurs).
 */
export function texteMobilier(scene: ConfigScene, choix: Choix, modules: Module[]): { lignes: { surface: "luminaires" | "encastres" | "tabourets" | "chaises"; texte: string }[]; cles: CleStyle[] } {
  const lignes: { surface: "luminaires" | "encastres" | "tabourets" | "chaises"; texte: string }[] = [];
  const cles: CleStyle[] = [];
  const of = (...ks: CleStyle[]) => { const o = ks.filter((k) => offert(scene, k)); cles.push(...o); return o.length > 0; };
  const lum = modules.flatMap((m) => (m.type === "luminaires" ? m.positions : []));
  if (of("styleLuminaires", "finiLuminaires", "nombreLuminaires") && lum.length) {
    const style = styleDe(choix, "styleLuminaires");
    const d = [style === "lineaire" ? "1 luminaire linéaire (une longue barre)" : `${lum.length} suspension${lum.length > 1 ? "s" : ""}, ${nomDe("styleLuminaires", style).toLowerCase()}`];
    if (style !== "globe" && offert(scene, "finiLuminaires")) d.push(`fini ${nomDe("finiLuminaires", styleDe(choix, "finiLuminaires")).toLowerCase()}`);
    lignes.push({ surface: "luminaires", texte: `Luminaires : ${d.join(", ")}` });
  }
  if (of("encastres")) {
    const n = encastres(scene, choix, modules).length;
    lignes.push({ surface: "encastres", texte: `Lumières encastrées au plafond : ${n ? `oui (${n})` : "non"}` });
  }
  const tab = modules.flatMap((m) => (m.type === "tabourets" ? m.positions : []));
  if (of("styleTabourets", "finiTabourets", "nombreTabourets") && tab.length) {
    const style = styleDe(choix, "styleTabourets");
    const d = [`${tab.length}`, nomDe("styleTabourets", style).toLowerCase()];
    if (style !== "classique" && offert(scene, "finiTabourets")) d.push(nomDe("finiTabourets", styleDe(choix, "finiTabourets")).toLowerCase());
    lignes.push({ surface: "tabourets", texte: `Tabourets : ${d.join(", ")}` });
  }
  const chaises = modules.reduce((s, m) => s + (m.type === "table" ? m.chaises ?? 6 : 0), 0);
  if (of("styleChaises", "finiChaises") && chaises) {
    const style = styleDe(choix, "styleChaises");
    const d = [`${chaises}`, nomDe("styleChaises", style).toLowerCase()];
    if (style !== "classique" && offert(scene, "finiChaises")) d.push(nomDe("finiChaises", styleDe(choix, "finiChaises")).toLowerCase());
    lignes.push({ surface: "chaises", texte: `Chaises : ${d.join(", ")}` });
  }
  return { lignes, cles };
}
