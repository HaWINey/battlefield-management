/**
 * Gros plan sur un détail (porte, poignée, évier, dosseret, suspension, tabouret…) : quand le client choisit un style
 * ou un fini de détail, la caméra CENTRE un exemple représentatif et le montre en entier avec un peu de contexte
 * (une façade et sa poignée, une ou deux portes, l'évier et son robinet, une suspension, un tabouret).
 * La distance se calcule pour que l'objet tienne dans la partie VISIBLE de l'écran (au-dessus du tiroir du cellulaire
 * et de la barre d'outils), et l'objet est centré dans cette partie.
 * Module PUR (les boîtes de la scène, les types des modules) : le moteur anime la caméra (moteur.cadrerDetail).
 */

import type { Boite } from "../build";
import { facadesDe, repereFace } from "./ouvrants";

export type Detail =
  | "porteHaut" | "porteBas" | "porteIlot" | "poignee" | "dosseret" | "plancher" | "plinthe" | "couronne"
  | "evier" | "luminaire" | "tabouret" | "chaise" | "electro" | "comptoir"
  /** Le nombre choisi : toute la rangée de tabourets / de suspensions (QA 2026-12-05). */
  | "rangeeTabourets" | "rangeeLuminaires"
  /** Gadget choisi (robinet de remplissage, prises de l'îlot…), vu de face, à sa vraie place. */
  | `gadget:${string}`;

/** Ce qui vient de changer (ou ce que le client veut voir de près). */
export interface QuoiDetail { style?: string; role?: string }

const PAR_STYLE: Record<string, Detail> = {
  styleArmoiresHaut: "porteHaut", typeCoinHaut: "porteHaut", lumiereSousHauts: "porteHaut", lumiereInterieur: "porteHaut",
  styleArmoires: "porteBas", styleArmoiresBas: "porteBas", typeCoinBas: "porteBas", panneauxFin: "porteBas", lumierePlinthe: "plinthe",
  styleArmoiresIlot: "porteIlot", corbeaux: "porteIlot", pilastres: "porteIlot",
  formePoignees: "poignee",
  couronne: "couronne", cacheLumiere: "couronne", couleurMoulures: "couronne", lumiereCorniche: "couronne",
  plinthes: "plinthe", couleurPlinthes: "plinthe",
  typeEvier: "evier", poseEvier: "evier", couleurEvier: "evier", styleRobinet: "evier", finiRobinet: "evier",
  styleLuminaires: "luminaire", finiLuminaires: "luminaire", nombreLuminaires: "rangeeLuminaires",
  styleTabourets: "tabouret", finiTabourets: "tabouret", nombreTabourets: "rangeeTabourets",
  styleChaises: "chaise", finiChaises: "chaise",
  finiElectros: "electro",
  // gadgets : leur vraie place (sinon l'hôte où ils iraient)
  potFiller: "gadget:potFiller", prisesIlot: "gadget:prise", tiroirRecharge: "gadget:recharge", porteGarage: "gadget:garage",
  tiroirElectro: "gadget:tiroirElectro", refroidisseur: "gadget:refroidisseur", barrePrises: "gadget:barrePrises",
  robinetSansContact: "evier", robinetAppoint: "evier", savon: "evier", evierAtelier: "evier", broyeur: "evier",
};
const PAR_ROLE: Record<string, Detail> = {
  armoiresHaut: "porteHaut", armoiresBas: "porteBas", armoiresIlot: "porteIlot", poignees: "poignee",
  dosseret: "dosseret", comptoir: "comptoir", plancher: "plancher",
};

/** Le détail à montrer de près (null : pas de gros plan, cadrage large habituel). */
export function detailDe(q: QuoiDetail | null | undefined): Detail | null {
  if (!q) return null;
  if (q.style) {
    if (PAR_STYLE[q.style]) return PAR_STYLE[q.style];
    if (/Dosseret$/.test(q.style) || q.style === "cantonniere") return "dosseret";
    if (/Plancher$/.test(q.style)) return "plancher";
  }
  if (q.role && PAR_ROLE[q.role]) return PAR_ROLE[q.role];
  return null;
}

/** Cadrage de la caméra, en coordonnées du plan : cible [x, y, hauteur] (po), distance, angles (comme une vue). */
export interface CadrageDetail { cible: [number, number, number]; distance: number; theta: number; phi: number }

/** L'écran : largeur / hauteur du canevas et part de sa hauteur visible depuis le haut (le reste : tiroir, barre). */
export interface Ecran { aspect: number; libre: number }
const ECRAN_DEFAUT: Ecran = { aspect: 1.6, libre: 1 };
/** Demi-champ vertical de la caméra (45°). */
const TAN = Math.tan((45 / 2) * (Math.PI / 180));

type P3 = [number, number, number];
/**
 * L'objet à montrer : son centre, sa taille à faire tenir (avec la marge), d'où le regarder ; `points` : ce qui doit
 * être VU (poignée, coins de la façade…), `propres` : ses boîtes (pas des obstacles).
 */
export interface Objet { centre: P3; largeur: number; hauteur: number; theta: number; phi: number; min?: number; /** < 1 : plus près que l'ajustement (un meuble gênait). */ zoom?: number; points?: P3[]; propres?: Boite[] }

const centre = (b: Boite) => [b.x + b.w / 2, b.y + b.d / 2, b.z + b.h / 2] as const;

/** Angle horizontal pour regarder une face (même convention que moteur.cadrerSur). */
function thetaFace(b: Boite, defaut: number): number {
  const f = b.face;
  if (f === "x+") return Math.atan2(1, 0);
  if (f === "x-") return Math.atan2(-1, 0);
  if (f === "y+") return Math.atan2(0, 1);
  if (f === "y-") return Math.atan2(0, -1);
  if (b.normale) return Math.atan2(b.normale[0], b.normale[1]);
  return defaut;
}

/** Distance pour que l'objet tienne dans la partie visible, puis cible décalée pour le centrer dans cette partie. */
function placer(o: Objet, e: Ecran): CadrageDetail {
  const libre = Math.min(1, Math.max(0.3, e.libre));
  const r = distance(o, e);
  // le centre de la zone libre est plus haut que le centre de l'écran : on vise un peu plus bas que l'objet
  const d = r * TAN * (1 - libre);
  const up = [-Math.cos(o.phi) * Math.sin(o.theta), -Math.cos(o.phi) * Math.cos(o.theta), Math.sin(o.phi)];
  return { cible: [o.centre[0] - up[0] * d, o.centre[1] - up[1] * d, o.centre[2] - up[2] * d], distance: r, theta: o.theta, phi: o.phi };
}
export function distance(o: Objet, e: Ecran): number {
  const libre = Math.min(1, Math.max(0.3, e.libre));
  return Math.max(o.min ?? 20, o.hauteur / (2 * TAN * libre), o.largeur / (2 * TAN * e.aspect)) * (o.zoom ?? 1);
}

/**
 * Cadrage « gros plan » d'un détail, d'après les boîtes dessinées. `types` : type de chaque module (id → type),
 * `theta` : angle actuel de la caméra (gardé quand l'objet n'a pas de face), `ecran` : partie visible du canevas.
 * Parmi les exemples possibles (toutes les armoires du bas, toutes les façades…), on prend le premier qu'on VOIT en
 * entier d'un point de vue dégagé (de face, puis de 3/4, puis un peu plus haut). null : rien de tel dans la scène.
 */
export function cadrageDetail(boites: Boite[], detail: Detail, types: Map<string, string>, theta: number, ecran: Ecran = ECRAN_DEFAUT): CadrageDetail | null {
  return grosPlan(boites, detail, types, theta, ecran)?.cadrage ?? null;
}

/** Le gros plan et ce qu'il doit montrer (points de l'objet, ses boîtes) : pour les tests. */
export function grosPlan(boites: Boite[], detail: Detail, types: Map<string, string>, theta: number, ecran: Ecran = ECRAN_DEFAUT): { cadrage: CadrageDetail; points: P3[]; propres: Boite[]; degage: boolean } | null {
  const candidats = objetsDe(boites, detail, types, theta);
  if (!candidats.length) return null;
  const v = choisir(candidats, boites, ecran);
  const o = v ?? approcher(candidats[0], boites, ecran);
  return { cadrage: placer(o, ecran), points: o.points ?? [o.centre], propres: o.propres ?? [], degage: !!v };
}

/** Position de la caméra (plan x, y, hauteur) : même convention que moteur.positionCamera. */
export function camera(o: Objet, r: number): P3 {
  const sp = Math.sin(o.phi);
  return [o.centre[0] + r * sp * Math.sin(o.theta), o.centre[1] + r * sp * Math.cos(o.theta), o.centre[2] + r * Math.cos(o.phi)];
}

/** Ce qui peut cacher la vue : meubles, îlot, comptoirs, tabourets, suspensions (les murs s'effacent tout seuls). */
const obstacle = (b: Boite) => !b.estMur && b.k !== "dalle" && !b.sousPlancher && b.k !== "fenetre" && b.k !== "porte";

/** Boîte alignée sur les axes (une boîte tournée : le carré qui la contient). */
function aabb(b: Boite): [number, number, number, number, number, number] {
  if (!b.rot) return [b.x, b.y, b.z, b.x + b.w, b.y + b.d, b.z + b.h];
  const cx = b.x + b.w / 2, cy = b.y + b.d / 2, R = Math.hypot(b.w, b.d) / 2;
  return [cx - R, cy - R, b.z, cx + R, cy + R, b.z + b.h];
}

/** Le segment p → q traverse-t-il la boîte (méthode des plans) ? */
function traverse(p: P3, q: P3, b: Boite): boolean {
  const [x0, y0, z0, x1, y1, z1] = aabb(b);
  let t0 = 0, t1 = 1;
  const lo = [x0, y0, z0], hi = [x1, y1, z1];
  for (let k = 0; k < 3; k++) {
    const d = q[k] - p[k];
    if (Math.abs(d) < 1e-9) { if (p[k] <= lo[k] || p[k] >= hi[k]) return false; continue; }
    let a = (lo[k] - p[k]) / d, c = (hi[k] - p[k]) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 >= t1) return false;
  }
  return true;
}

const dedans = (p: P3, b: Boite, m = 0) => { const [x0, y0, z0, x1, y1, z1] = aabb(b); return p[0] > x0 - m && p[0] < x1 + m && p[1] > y0 - m && p[1] < y1 + m && p[2] > z0 - m && p[2] < z1 + m; };

/** Emprise de la pièce (planchers) : la caméra reste dedans. */
function emprise(boites: Boite[]): [number, number, number, number] | null {
  const d = boites.filter((b) => b.k === "dalle" && !b.sousPlancher);
  if (!d.length) return null;
  return [Math.min(...d.map((b) => b.x)), Math.min(...d.map((b) => b.y)), Math.max(...d.map((b) => b.x + b.w)), Math.max(...d.map((b) => b.y + b.d))];
}

/**
 * L'objet est-il VU depuis ce point de vue ? La caméra est dans la pièce, hors de tout meuble, et rien ne coupe les
 * rayons vers ses points (poignée, coins de la façade…). Exporté pour les tests.
 */
export function vueDegagee(c: CadrageDetail, points: P3[], boites: Boite[], propres: Boite[] = []): boolean {
  const sp = Math.sin(c.phi);
  const cam: P3 = [c.cible[0] + c.distance * sp * Math.sin(c.theta), c.cible[1] + c.distance * sp * Math.cos(c.theta), c.cible[2] + c.distance * Math.cos(c.phi)];
  return visibleDepuis(cam, points, boites, propres);
}
export function visibleDepuis(cam: P3, points: P3[], boites: Boite[], propres: Boite[], raison?: (r: string) => void): boolean {
  const e = emprise(boites);
  if (e && (cam[0] < e[0] || cam[0] > e[2] || cam[1] < e[1] || cam[1] > e[3])) { raison?.("hors pièce"); return false; }
  if (cam[2] < 6 || cam[2] > 110) { raison?.("hauteur"); return false; }
  const obs = boites.filter((b) => obstacle(b) && !propres.includes(b));
  const dans = obs.find((b) => dedans(cam, b, 3));
  if (dans) { raison?.(`dans ${dans.k}:${dans.module}`); return false; }
  return points.every((p) => {
    // on s'arrête 1,5 po avant le point (il est SUR la façade)
    const L = Math.hypot(p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]);
    const k = Math.max(0, (L - 1.5) / L);
    const q: P3 = [cam[0] + (p[0] - cam[0]) * k, cam[1] + (p[1] - cam[1]) * k, cam[2] + (p[2] - cam[2]) * k];
    const o = obs.find((b) => traverse(cam, q, b));
    if (o) raison?.(`caché par ${o.k}:${o.module}`);
    return !o;
  });
}

const VARIANTES: [number, number][] = [[0, 0], [0.42, 0], [-0.42, 0], [0, -0.22], [0.42, -0.22], [-0.42, -0.22], [0.75, -0.1], [-0.75, -0.1], [0, -0.42], [0.42, -0.42], [-0.42, -0.42]];

/**
 * Le premier exemple vu en entier, en préférant le point de vue de face à n'importe quel 3/4, puis plus près (une
 * allée étroite devant un îlot : on montre une partie de la façade plutôt que de passer à travers un meuble).
 * La caméra vérifiée est la vraie (cible décalée pour centrer l'objet au-dessus du tiroir).
 */
function choisir(candidats: Objet[], boites: Boite[], e: Ecran): Objet | null {
  const liste = candidats.slice(0, 30);
  for (const zoom of [1, 0.85, 0.7, 0.55]) {
    for (const [dt, dp] of VARIANTES) {
      for (const o of liste) {
        const v: Objet = { ...o, theta: o.theta + dt, phi: Math.max(0.6, o.phi + dp), zoom: (o.zoom ?? 1) * zoom };
        if (vueDegagee(placer(v, e), v.points ?? [v.centre], boites, v.propres ?? [])) return v;
      }
    }
  }
  return null;
}

/** Rien de dégagé : on s'approche du premier exemple (un bout peut sortir du cadre). */
function approcher(o: Objet, boites: Boite[], e: Ecran): Objet {
  let d = o;
  for (let k = 0; k < 8; k++) {
    if (vueDegagee(placer(d, e), d.points ?? [d.centre], boites, d.propres ?? [])) return d;
    d = { ...d, zoom: (d.zoom ?? 1) * 0.82 };
  }
  return d;
}

/** Façades d'une armoire avec leur poignée (porte : côté opposé à la charnière ; tiroir : au centre). */
function facadesAvecPoignee(b: Boite) {
  const r = repereFace(b);
  const plan = (u: number, avant = 1): [number, number] => {
    const pos = r.pos + r.out * avant;
    return r.axe === "x" ? [pos, u] : [u, pos];
  };
  return facadesDe(b, "gp").filter((o) => o.genre === "tiroir" || o.genre === "porte").map((o) => {
    const larg = o.b - o.a, haut = o.z1 - o.z0;
    const uPoignee = o.genre === "tiroir" ? (o.a + o.b) / 2 : o.charniere === "a" ? o.b - 2 : o.a + 2;
    const zPoignee = o.genre === "tiroir" ? (o.z0 + o.z1) / 2 : o.facade === "haut" ? o.z0 + 3 : o.facade === "colonne" ? Math.min(o.z1 - 3, Math.max(o.z0 + 3, 40)) : o.z1 - 3;
    const coin = (fu: number, fz: number): P3 => { const [x, y] = plan(o.a + larg * fu); return [x, y, o.z0 + haut * fz]; };
    const [cx, cy] = plan((o.a + o.b) / 2);
    const [px, py] = plan(uPoignee);
    return {
      o, centre: [cx, cy, (o.z0 + o.z1) / 2] as P3, poignee: [px, py, zPoignee] as P3, largeur: larg, hauteur: haut,
      coins: [coin(0.18, 0.18), coin(0.82, 0.18), coin(0.18, 0.82), coin(0.82, 0.82)],
    };
  });
}

/** Ordre de préférence : la plus centrale d'abord (pas un bout de rangée). */
function parCentralite(bs: Boite[]): Boite[] {
  if (!bs.length) return [];
  const mx = bs.reduce((s, b) => s + centre(b)[0], 0) / bs.length, my = bs.reduce((s, b) => s + centre(b)[1], 0) / bs.length;
  return [...bs].sort((a, b) => Math.hypot(centre(a)[0] - mx, centre(a)[1] - my) - Math.hypot(centre(b)[0] - mx, centre(b)[1] - my));
}

/** Les exemples possibles d'un détail, dans l'ordre de préférence (exporté pour les tests). */
export function objetsDe(boites: Boite[], detail: Detail, types: Map<string, string>, theta: number): Objet[] {
  const armoires = (f: (b: Boite) => boolean) => boites.filter((b) => f(b) && !b.sousPlancher && !b.coinPart && !b.coin && b.w >= 9);
  const deType = (t: string) => boites.filter((b) => b.module && types.get(b.module) === t && !b.estMur);
  const un = (o: Objet | null): Objet[] => (o ? [o] : []);
  /** Une porte entière (et un bout de sa voisine), centrée, pour chaque armoire candidate. */
  const portes = (bs: Boite[], phi: number): Objet[] => parCentralite(bs).flatMap((b): Objet[] => {
    const r = repereFace(b);
    const zc = (r.bas + r.top) / 2;
    const f = facadesAvecPoignee(b).filter((x) => x.o.genre === "porte");
    const x = f[Math.floor((f.length - 1) / 2)];
    if (x) return [{ centre: [x.centre[0], x.centre[1], zc], largeur: x.largeur * 1.6, hauteur: (r.top - r.bas) * 1.15, theta: thetaFace(b, theta), phi, min: 28, points: [x.centre, ...x.coins], propres: [b] }];
    // banc de tiroirs (pas de porte) : la colonne de tiroirs du milieu
    const fs = facadesDe(b, "gp");
    if (!fs.length) return [];
    const cols = [...new Set(fs.map((o) => o.i))].sort((m, n) => m - n);
    const col = fs.filter((o) => o.i === cols[Math.floor((cols.length - 1) / 2)]);
    const pt = (u: number, z: number): P3 => { const pos = r.pos + r.out; return r.axe === "x" ? [pos, u, z] : [u, pos, z]; };
    const u0 = Math.min(...col.map((o) => o.a)), L = Math.max(...col.map((o) => o.b)) - u0, h = r.top - r.bas;
    const c = pt(u0 + L / 2, zc);
    return [{ centre: c, largeur: L * 1.3, hauteur: h * 1.15, theta: thetaFace(b, theta), phi, min: 28, points: [c, pt(u0 + L * 0.18, r.bas + h * 0.18), pt(u0 + L * 0.82, r.bas + h * 0.18), pt(u0 + L * 0.18, r.bas + h * 0.82), pt(u0 + L * 0.82, r.bas + h * 0.82)], propres: [b] }];
  });
  if (detail.startsWith("gadget:")) {
    const genre = detail.slice(7);
    const gs = parCentralite(boites.filter((b) => b.gadget?.genre === genre));
    // pas encore posé (le client le voit avant de le choisir) : là où il irait
    const hotes: Boite[] = gs.length ? gs
      : genre === "potFiller" ? parCentralite([...deType("cuisiniere"), ...deType("plaqueEtFour")])
      : genre === "prise" || genre === "recharge" ? parCentralite(deType("ilot"))
      : [];
    return hotes.map((b): Objet => {
      const g = b.gadget;
      const [x, y, z] = centre(b);
      const t = g ? Math.atan2(g.n[0], g.n[1]) : thetaFace(b, theta);
      // robinet de remplissage : le robinet ET la cuisinière dessous ; ailleurs : l'objet et un peu autour
      const pot = genre === "potFiller";
      const cz = pot ? (g ? (b.z + b.h + 36) / 2 : 48) : z;
      return { centre: [x, y, cz], largeur: pot ? 40 : Math.max(b.w, b.d, 18) * 2, hauteur: pot ? 34 : Math.max(b.h, 12) * 2.2, theta: t, phi: pot ? 1.3 : 1.15, min: 30, points: [[x, y, z]], propres: [b] };
    });
  }
  switch (detail) {
    case "porteHaut":
      return portes(armoires((x) => x.k === "haut" && !x.ilot && !x.sansPortes && !x.vitree), 1.62).concat(portes(armoires((x) => x.k === "haut" && !x.ilot && !!x.vitree), 1.62));
    case "porteBas": {
      const bas = armoires((x) => x.k === "caisson" && !x.ilot && !x.sansPortes);
      // les vraies portes d'abord (pas la façade de l'évier, pas un remplissage étroit)
      return portes(bas.filter((x) => !x.sousEvier && x.w >= 15), 1.3).concat(portes(bas.filter((x) => x.sousEvier || x.w < 15), 1.3));
    }
    case "porteIlot":
      return portes(armoires((x) => x.k === "caisson" && !!x.ilot && !x.sansPortes), 1.3);
    case "poignee": {
      // UNE façade dégagée, SA poignée au centre, à hauteur d'yeux : tiroirs et portes du bas, du haut, des colonnes
      const toutes = armoires((x) => (x.k === "caisson" || x.k === "haut" || x.k === "colonne") && !x.sansPortes && !x.vitree);
      const f = parCentralite(toutes).flatMap((b) => facadesAvecPoignee(b).map((x) => ({ b, ...x })));
      const rang = (x: (typeof f)[number]) => (x.o.genre === "tiroir" && !x.b.ilot ? 0 : x.b.k === "caisson" && !x.b.ilot ? 1 : x.b.k === "haut" ? 2 : x.b.k === "colonne" ? 3 : 4);
      return f.filter((x) => x.o.genre === "tiroir" || x.largeur >= 10).sort((a, b) => rang(a) - rang(b)).map((x): Objet => {
        const z = x.poignee[2];
        return {
          centre: x.poignee, largeur: Math.max(x.largeur * 1.5, 16), hauteur: Math.max(Math.min(x.hauteur, 22) * 1.4, 14),
          theta: thetaFace(x.b, theta), phi: z > 62 ? 1.75 : z > 44 ? 1.55 : 1.32, min: 20,
          points: [x.poignee, ...x.coins], propres: [x.b],
        };
      });
    }
    case "couronne": {
      const bs = parCentralite(armoires((x) => x.k === "haut" && !x.ilot)).concat(parCentralite(armoires((x) => x.k === "colonne")));
      return bs.map((b): Objet => {
        const r = repereFace(b), m = r.start + r.len / 2;
        const [x, y] = r.axe === "x" ? [r.pos + r.out, m] : [m, r.pos + r.out];
        return { centre: [x, y, b.z + b.h], largeur: r.len * 1.4, hauteur: 22, theta: thetaFace(b, theta), phi: 1.72, min: 26, points: [[x, y, b.z + b.h - 3]], propres: [b] };
      });
    }
    case "plinthe":
      return parCentralite(armoires((x) => x.k === "caisson" && !x.ilot)).map((b): Objet => {
        const r = repereFace(b), m = r.start + r.len / 2;
        const [x, y] = r.axe === "x" ? [r.pos + r.out, m] : [m, r.pos + r.out];
        return { centre: [x, y, 4], largeur: r.len * 1.3, hauteur: 18, theta: thetaFace(b, theta), phi: 1.1, min: 24, points: [[x, y, 3]], propres: [b] };
      });
    case "dosseret": {
      // les pans du mur, du plus grand au plus petit ; vus bien de face
      const pans = [...boites.filter((x) => x.m === "dosseret" && !x.estMur)].sort((a, c) => Math.max(c.w, c.d) * c.h - Math.max(a.w, a.d) * a.h);
      return pans.map((b): Objet => {
        const [x, y] = centre(b);
        const comptoir = [...boites.filter((c) => c.k === "comptoir")].sort((a, c) => Math.hypot(centre(a)[0] - x, centre(a)[1] - y) - Math.hypot(centre(c)[0] - x, centre(c)[1] - y))[0];
        const mince = b.d < b.w ? "y" : "x";
        const sens = comptoir ? Math.sign((mince === "y" ? centre(comptoir)[1] - y : centre(comptoir)[0] - x) || 1) : 1;
        const t = mince === "y" ? Math.atan2(0, sens) : Math.atan2(sens, 0);
        const h = Math.min(b.h, 20);
        const p: P3 = [x + (mince === "x" ? sens : 0), y + (mince === "y" ? sens : 0), b.z + h / 2];
        return { centre: [x, y, b.z + h / 2], largeur: Math.min(36, Math.max(b.w, b.d)), hauteur: h * 1.8, theta: t, phi: 1.45, min: 28, points: [p], propres: [b] };
      });
    }
    case "evier": {
      const rob = parCentralite(boites.filter((x) => x.robinet))[0] ?? null;
      const cuve = parCentralite(boites.filter((x) => x.sousEvier))[0] ?? null;
      const ref = rob ?? cuve;
      if (!ref) return [];
      // l'évier et son robinet ensemble, vus de face et un peu de haut ; centre : entre la cuve et le haut du robinet
      const devant = cuve ?? parCentralite(boites.filter((x) => x.k === "caisson" && Math.hypot(centre(x)[0] - centre(ref)[0], centre(x)[1] - centre(ref)[1]) < 30))[0] ?? null;
      const [x, y] = devant ? centre(devant) : centre(ref);
      const haut = rob ? rob.z + rob.h : 50;
      const propres = boites.filter((b) => b.robinet || b.sousEvier || (b.module && (b.module === ref.module || b.module === devant?.module)));
      const pts: P3[] = rob ? [[centre(rob)[0], centre(rob)[1], haut - 2], [x, y, 36]] : [[x, y, 36]];
      return un({ centre: [x, y, (30 + haut) / 2], largeur: 38, hauteur: (haut - 26) * 1.4, theta: devant ? thetaFace(devant, theta) : theta, phi: 1.2, min: 34, points: pts, propres });
    }
    case "luminaire":
      // une suspension entière : abat-jour et un bout de fil ; la plus dégagée des suspensions
      return parCentralite(boites.filter((x) => x.lampe)).map((b): Objet => {
        const [x, y, z] = centre(b);
        return { centre: [x, y, z + 4], largeur: Math.max(b.w, b.d, 18) * 1.8, hauteur: Math.max(b.h, 14) * 2.2, theta, phi: 1.55, min: 26, points: [[x, y, z]], propres: boites.filter((c) => c.module === b.module) };
      });
    case "tabouret":
    case "chaise": {
      const groupe = deType(detail === "tabouret" ? "tabourets" : "table");
      const sieges = groupe.filter((x) => x.w <= 26 && x.d <= 26);
      return parCentralite(sieges.length ? sieges : groupe).map((b): Objet => {
        const [x, y] = centre(b);
        const h = Math.max(b.z + b.h, detail === "tabouret" ? 30 : 34);
        return { centre: [x, y, h / 2], largeur: Math.max(b.w, b.d, 18) * 1.6, hauteur: h * 1.3, theta, phi: 1.3, min: 30, points: [[x, y, h * 0.7]], propres: groupe };
      });
    }
    case "rangeeTabourets":
    case "rangeeLuminaires": {
      // toute la rangée (le nombre se compte d'un coup d'œil), vue du côté des tabourets, un peu de haut
      const tab = detail === "rangeeTabourets";
      const sieges = deType("tabourets").filter((x) => x.w <= 26 && x.d <= 26);
      const els = tab ? sieges : boites.filter((x) => x.lampe);
      if (!els.length) return [];
      const x0 = Math.min(...els.map((b) => b.x)), x1 = Math.max(...els.map((b) => b.x + b.w));
      const y0 = Math.min(...els.map((b) => b.y)), y1 = Math.max(...els.map((b) => b.y + b.d));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      // côté repas : du comptoir de l'îlot (le plus proche) vers les tabourets ; sinon l'angle actuel
      let t = theta;
      const ref = sieges.length ? [(Math.min(...sieges.map((b) => b.x)) + Math.max(...sieges.map((b) => b.x + b.w))) / 2, (Math.min(...sieges.map((b) => b.y)) + Math.max(...sieges.map((b) => b.y + b.d))) / 2] : null;
      const comptoir = ref ? [...boites.filter((c) => c.k === "comptoir")].sort((a, c) => Math.hypot(centre(a)[0] - ref[0], centre(a)[1] - ref[1]) - Math.hypot(centre(c)[0] - ref[0], centre(c)[1] - ref[1]))[0] : undefined;
      if (ref && comptoir) {
        const [qx, qy] = centre(comptoir);
        if (Math.hypot(ref[0] - qx, ref[1] - qy) > 1) t = Math.atan2(ref[0] - qx, ref[1] - qy) + 0.35;
      }
      const z0 = Math.min(...els.map((b) => b.z)), z1 = Math.max(...els.map((b) => b.z + b.h));
      // un seul candidat (toute la rangée) ; ses éléments et le comptoir voisin ne comptent pas comme obstacles
      const points = els.map((b): P3 => { const [x, y] = centre(b); return [x, y, b.z + b.h * 0.6]; });
      const propres = comptoir ? [...els, comptoir] : els;
      return [tab
        ? { centre: [cx, cy, 20], largeur: Math.max(x1 - x0, y1 - y0) + 30, hauteur: 46, theta: t, phi: 1.2, min: 60, points, propres }
        : { centre: [cx, cy, z0 - 6], largeur: Math.max(x1 - x0, y1 - y0) + 24, hauteur: 40, theta: t + 0.25, phi: 1.2, min: 50, points, propres }];
    }
    case "electro":
      return portes(armoires((x) => x.k === "electro"), 1.35);
    case "comptoir": {
      const cs = parCentralite(boites.filter((x) => x.k === "comptoir" && !x.ilot)).concat(parCentralite(boites.filter((x) => x.k === "comptoir" && !!x.ilot)));
      const avant = parCentralite(armoires((c) => c.k === "caisson" && !c.ilot))[0];
      return cs.map((b): Objet => {
        const [x, y] = centre(b);
        return { centre: [x, y, b.z + b.h], largeur: 48, hauteur: 26, theta: thetaFace(avant ?? b, theta), phi: 1.0, min: 30, points: [[x, y, b.z + b.h + 0.5]], propres: [b] };
      });
    }
    case "plancher": {
      // un pan de plancher devant les armoires du bas, vu en plongée
      return parCentralite(armoires((x) => x.k === "caisson" && !x.ilot)).map((c): Objet => {
        const t = thetaFace(c, theta);
        const [x, y] = centre(c);
        const p: P3 = [x + Math.sin(t) * 34, y + Math.cos(t) * 34, 0];
        return { centre: p, largeur: 60, hauteur: 40, theta: t, phi: 0.75, min: 40, points: [[p[0], p[1], 0.5]] };
      });
    }
  }
  return [];
}
