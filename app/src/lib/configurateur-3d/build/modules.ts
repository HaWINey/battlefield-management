/**
 * Modules paramétriques → boîtes. Chaque module se place le long d'un mur (mur, de, a) ou librement
 * (x, y, w, d, face), génère ses portes shaker (par le moteur), ses tiroirs, ses poignées et son coup-de-pied,
 * et prend ses finis par RÔLE (armoiresHaut, armoiresBas, comptoir…). Module PUR.
 */

import type { Choix, Face, Materiau, Module, Mur, Point } from "../scene/schema";
import { boiteLocale, faceDe, pointLocal, repereLibre, soustraireRect, type Repere } from "./repere";
import { ErreurScene, type Boite } from "./types";
import { boitesCoin, niveauDe, resoudreCoin, typeDeValeur, type ModuleCoin } from "../scene/coins";
import type { ChoixSdb } from "../scene/salle-de-bain";
import { boitesAccessoires, boitesBain, boitesDouche, boitesToilette, boitesVanite } from "./sdb";
import { materiauElectro, type EvierResolu, type Integres, type RobinetResolu } from "../scene/equipements";
import type { FiniElectros } from "../scene/equipements-liste";
import { piecesEvier } from "./evier";
import { LARGEUR_CADRAGE } from "../scene/moulures-liste";
import { repartitionChaises } from "../scene/mobilier";
import { basHotte, HOTTE, type Placement } from "./placement";
import { boitesGarage, boitesModuleGadget, estModuleGadget } from "./gadgets-modules";

export interface ContexteModule {
  plafond: number;
  murs: Map<string, Mur>;
  zone?: string;
  /** Chemin du module dans la scène (messages d'erreur). */
  chemin: string;
  /** Style « hauteur du dosseret » choisi (absent ou « origine » : la hauteur du module). */
  hauteurDosseret?: string;
  /** Armoires du haut et hottes posées le long de chaque mur (id du mur → étendues), pour la hauteur du dosseret. */
  dessus?: Map<string, DessusMur[]>;
  /** La scène a un fini « armoiresIlot » : l'îlot et la péninsule le prennent (sinon la couleur des bas). */
  ilotPropre?: boolean;
  /** Forme des luminaires choisie (linéaire : une barre le long de `axe`) ; absente = blocs d'origine. */
  luminaire?: { style: string; axe: Point; longueur: number | null };
  /** Type d'armoire de coin choisi par le client (styles typeCoinBas / typeCoinHaut ; absent ou « origine » = le plan). */
  typesCoin?: { bas?: string; haut?: string };
  /** Salle de bain (C7) : choix résolus (douche, bain, vanité, toilette, accessoires, robinetterie : build/sdb.ts). */
  sdb?: ChoixSdb;
  /** Évier modélisé (styles d'évier offerts) ; absent = plaque d'inox d'avant. */
  evier?: EvierResolu | null;
  /** Robinet choisi (styles du robinet offerts) ; absent = robinet d'avant au fini des poignées. */
  robinet?: RobinetResolu | null;
  /** Fini des électroménagers (style finiElectros offert) ; absent = inox, lave-vaisselle habillé. */
  finiElectros?: FiniElectros | null;
  /** Frigo et lave-vaisselle intégrés (scene/equipements.ts : integresDe) ; absent = rendu d'avant (lave-vaisselle habillé). */
  integres?: Integres;
  /** Style des portes du haut (panneau intégré du frigo : cadre shaker sauf portes plates). */
  styleHaut?: string;
  /** Styles choisis (gadgets : genre du cellier, du tiroir chauffant, porte du garage ; scene/gadgets.ts). */
  styles?: Choix["styles"];
  /** Règles de placement entre modules (build/placement.ts) : hotte, haut au-dessus de la cuisson, coin du haut. */
  placement?: Map<Module, Placement>;
}

/** Armoire du haut ou hotte le long d'un mur : étendue (distances depuis le début du mur) et bas (po). */
export interface DessusMur { de: number; a: number; z: number; hotte: boolean }

/** Bandes du dosseret selon la hauteur choisie (repère du module : a = le long du mur, b = hauteur). */
export function bandesDosseret(regle: string, L: number, z0: number, P: number, dessus: { s0: number; s1: number; z: number; hotte: boolean }[]): { a0: number; a1: number; b0: number; b1: number }[] {
  const hauts = dessus.filter((d) => !d.hotte && d.z > z0 + 4);
  const croisent = hauts.filter((d) => d.s1 > 0 && d.s0 < L);
  // ligne du dessous des armoires du haut : celles au-dessus du dosseret, sinon celles du mur, sinon 18 po
  const zArm = croisent.length ? Math.min(...croisent.map((d) => d.z)) : hauts.length ? Math.min(...hauts.map((d) => d.z)) : z0 + 18;
  const haut = Math.min(P, regle === "bande" ? z0 + 4 : regle === "standard" ? z0 + 18 : regle === "plafond" ? P : zArm);
  const out = [{ a0: 0, a1: L, b0: z0, b1: haut }];
  // jusqu'aux armoires : sous une armoire plus haute (raccourcie au-dessus de la cuisson), le dosseret monte jusqu'à elle
  if (regle === "armoires" || regle === "hotte") {
    for (const d of croisent) {
      const a0 = Math.max(0, d.s0), a1 = Math.min(L, d.s1);
      if (d.z > haut + 0.5 && a1 - a0 > 0.5) out.push({ a0, a1, b0: haut, b1: Math.min(P, d.z) });
    }
  }
  if (regle === "hotte" && haut < P) {
    for (const h of dessus.filter((d) => d.hotte)) {
      const a0 = Math.max(0, h.s0), a1 = Math.min(L, h.s1);
      if (a1 - a0 > 0.5) out.push({ a0, a1, b0: haut, b1: P });
    }
  }
  return out.filter((q) => q.b1 - q.b0 > 0.01);
}

/** Valeurs par défaut des modules (po). */
export const DEFAUTS = {
  hauteurBas: 34.5,
  epaisseurComptoir: 1.5,
  profondeurBas: 26,
  profondeurHaut: 13,
  profondeurJusquauComptoir: 15,
  zHaut: 54,
  hauteurHaut: 42,
  hauteurColonne: 90,
  profondeurColonne: 24,
  profondeurTablettes: 11,
  epaisseurDosseret: 0.6,
  zDosseret: 36,
  epaisseurMur: 4,
} as const;

/** Profondeur par défaut selon le type (placement le long d'un mur). */
export function profondeurDefaut(type: Module["type"]): number {
  switch (type) {
    case "armoireHaut": case "buffet": return DEFAUTS.profondeurHaut;
    case "armoireJusquauComptoir": case "garageElectros": case "cellier": case "stationCafe": return DEFAUTS.profondeurJusquauComptoir;
    case "colonne": return DEFAUTS.profondeurColonne;
    case "tablettes": return DEFAUTS.profondeurTablettes;
    case "frigoEncastre": return 30;
    case "hotteCheminee": return 21;
    case "hotteEncastree": return 12;
    case "microHotte": return 15;
    case "dosseret": return DEFAUTS.epaisseurDosseret;
    case "portesCoulissantes": return 30;
    case "toilette": return 30;
    case "vanite": return 22;
    case "bain": return 32;
    case "accessoiresSdb": return 3;
    default: return DEFAUTS.profondeurBas;
  }
}

/** Unité du mur (direction, normale vers la pièce, longueur). */
export function geometrieMur(m: Mur): { u: Point; n: Point; L: number } {
  const dx = m.a[0] - m.de[0], dy = m.a[1] - m.de[1];
  const L = Math.hypot(dx, dy);
  if (L < 1e-6) throw new ErreurScene(`Le mur « ${m.id} » a une longueur nulle.`);
  const u: Point = [dx / L, dy / L];
  return { u, n: [-u[1], u[0]], L };
}

/** Repère d'un module (le long d'un mur ou libre). */
export function repereModule(mod: Module, ctx: ContexteModule): Repere | null {
  const m = mod as Record<string, unknown>;
  if (typeof m.mur === "string") {
    const mur = ctx.murs.get(m.mur);
    if (!mur) throw new ErreurScene(`Le mur « ${m.mur} » n'existe pas (${ctx.chemin}).`, ctx.chemin);
    const g = geometrieMur(mur);
    const face = faceDe(g.n);
    if (!face) throw new ErreurScene(`Les modules se placent seulement le long d'un mur droit (horizontal ou vertical) : « ${mur.id} » est en biais (${ctx.chemin}).`, ctx.chemin);
    const de = m.de as number, a = m.a as number;
    if (a <= de) throw new ErreurScene(`« a » doit être plus grand que « de » (${ctx.chemin}).`, ctx.chemin);
    const dec = (m.decalage as number | undefined) ?? 0;
    const D = (m.profondeur as number | undefined) ?? profondeurDefaut(mod.type);
    const o = pointLocal({ o: mur.de, u: g.u, n: g.n }, de, dec);
    return { o, u: g.u, n: g.n, L: a - de, D, face };
  }
  if (typeof m.x === "number" && typeof m.w === "number") {
    return repereLibre(m.x, m.y as number, m.w, m.d as number, (m.face as Face | undefined) ?? "y+");
  }
  return null;
}

/** Ouvertures du mur d'un module, ramenées en s local du module (pour le dosseret). */
function ouverturesLocales(mod: Module, ctx: ContexteModule): { s0: number; s1: number; z0: number; z1: number }[] {
  const m = mod as Record<string, unknown>;
  if (typeof m.mur !== "string") return [];
  const mur = ctx.murs.get(m.mur);
  if (!mur?.ouvertures) return [];
  const de = m.de as number;
  return mur.ouvertures.map((o) => ({ s0: o.debut - de, s1: o.debut + o.largeur - de, z0: o.allege ?? 0, z1: (o.allege ?? 0) + o.hauteur }));
}

function hauteurDe(h: number | "plafond" | undefined, z: number, defaut: number, plafond: number): number {
  if (h === "plafond") return plafond - z;
  return h ?? defaut;
}

type FabriqueLocale = (s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, reste: Omit<Boite, "x" | "y" | "z" | "w" | "d" | "h">) => void;

/** Quatre zones de cuisson dessinées par de minces contours (plaque à induction, cuisinière). */
function zonesCuisson(B: FabriqueLocale, s0: number, s1: number, t0: number, t1: number, z: number): void {
  const L = s1 - s0, D = t1 - t0;
  if (L < 14 || D < 12) return;
  const cotes = [[0.27, 0.3, 7.5], [0.73, 0.3, 6], [0.27, 0.72, 6], [0.73, 0.72, 8.5]] as const;
  for (const [fu, ft, c] of cotes) {
    const u = s0 + L * fu, t = t0 + D * ft, h = Math.min(c, D * 0.4) / 2, e = 0.18;
    B(u - h, u + h, t - h, t - h + e, z, z + 0.05, { k: "boite", m: "inox" });
    B(u - h, u + h, t + h - e, t + h, z, z + 0.05, { k: "boite", m: "inox" });
    B(u - h, u - h + e, t - h, t + h, z, z + 0.05, { k: "boite", m: "inox" });
    B(u + h - e, u + h, t - h, t + h, z, z + 0.05, { k: "boite", m: "inox" });
  }
}

/** Construit les boîtes d'un module. */
export function boitesModule(mod: Module, ctx: ContexteModule): Boite[] {
  const out: Boite[] = [];
  const zone = ctx.zone, P = ctx.plafond, id = mod.id ?? ctx.chemin;
  const base = { zone, module: id } as const;
  const push = (b: Boite | null) => { if (b) out.push(b); };

  // ---- modules sans repère
  if (mod.type === "tabourets") {
    const zs = mod.hauteurAssise ?? 24;
    for (const [x, y] of mod.positions) {
      out.push({ ...base, k: "boite", x: x + 1, y: y + 1, z: zs, w: 12, d: 12, h: 2, m: "bois" });
      out.push({ ...base, k: "boite", x: x + 5.5, y: y + 5.5, z: 0, w: 3, d: 3, h: zs, m: "noir" });
    }
    return out;
  }
  if (mod.type === "luminaires") {
    const zb = mod.hauteurBas ?? 66;
    const lin = ctx.luminaire?.style === "lineaire" ? ctx.luminaire : null;
    if (lin) {
      // une barre de 4 × 3 po le long de l'axe de l'îlot, deux câbles près des bouts
      const L = lin.longueur ?? 36, le = Math.abs(lin.axe[0]) >= Math.abs(lin.axe[1]);
      for (const [x, y] of mod.positions) {
        out.push({ k: "boite", module: id, x: le ? x - L / 2 : x - 2, y: le ? y - 2 : y - L / 2, z: zb, w: le ? L : 4, d: le ? 4 : L, h: 3, m: "noir", lampe: true });
        for (const f of [-0.4, 0.4]) {
          const cx = le ? x + f * L : x, cy = le ? y : y + f * L;
          out.push({ k: "boite", module: id, x: cx - 0.2, y: cy - 0.2, z: zb + 3, w: 0.4, d: 0.4, h: Math.max(0.1, P - zb - 3), m: "noir" });
        }
      }
      return out;
    }
    for (const [x, y] of mod.positions) {
      out.push({ k: "boite", module: id, x: x - 4, y: y - 4, z: zb, w: 8, d: 8, h: 7, m: "noir", lampe: true });
      out.push({ k: "boite", module: id, x: x - 0.3, y: y - 0.3, z: zb + 7, w: 0.6, d: 0.6, h: Math.max(0.1, P - zb - 7), m: "noir" });
    }
    return out;
  }
  if (mod.type === "armoireCoin") {
    const m = mod as unknown as ModuleCoin;
    const choisi = typeDeValeur(ctx.typesCoin?.[niveauDe(m)]);
    // coin du haut sans hauteur : même bas et même haut que les hauts voisins (build/placement.ts)
    const pc = ctx.placement?.get(mod)?.coin;
    const c = resoudreCoin(pc ? { ...m, z: m.z ?? pc.z, hauteur: m.hauteur ?? pc.hauteur } : m, ctx.murs, P, choisi, ` (${ctx.chemin})`);
    return boitesCoin(c, { zone, module: id });
  }
  if (mod.type === "dalle") {
    const xs = mod.polygone.map((p) => p[0]), ys = mod.polygone.map((p) => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    const ep = mod.epaisseur ?? 1;
    out.push({ ...base, k: "dalle", x: x0, y: y0, w: Math.max(...xs) - x0, d: Math.max(...ys) - y0, z: (mod.z ?? 0) - ep, h: ep, m: mod.materiau ?? "plancher", polygone: mod.polygone, sousPlancher: (mod.z ?? 0) < 0 });
    return out;
  }
  if (mod.type === "boite") {
    const b: Boite = { ...base, k: mod.portes ? "caisson" : "boite", x: mod.x, y: mod.y, z: mod.z ?? 0, w: mod.w, d: mod.d, h: mod.h, m: mod.materiau, face: mod.portes };
    if (mod.rotation) b.rot = (-mod.rotation * Math.PI) / 180;
    out.push(b);
    return out;
  }
  if (mod.type === "escalier") {
    const g = mod.giron ?? 10, cm = mod.contremarche ?? 7.5;
    const dir: Record<Face, Point> = { "y+": [0, 1], "y-": [0, -1], "x+": [1, 0], "x-": [-1, 0] };
    const u = dir[mod.direction];
    // largeur vers +x ou +y (« droite »), ou l'inverse (« gauche »)
    const perp: Point = Math.abs(u[0]) > 0 ? [0, 1] : [1, 0];
    const n: Point = mod.cote === "gauche" ? [-perp[0], -perp[1]] : perp;
    const r = { o: mod.depart, u, n };
    const z0 = mod.z ?? 0;
    for (let i = 0; i < mod.marches; i++) {
      if (mod.sens === "monte") {
        const b = boiteLocale(r, g * i, g * (i + 1), 0, mod.largeur, z0 + cm * (i + 1) - 1.5, z0 + cm * (i + 1), { ...base, k: "boite", m: "marche", marcheMonte: true });
        push(b);
      } else {
        const zt = z0 - cm * (i + 1);
        push(boiteLocale(r, g * i, g * (i + 1), 0, mod.largeur, zt, zt + 1.5, { ...base, k: "boite", m: "marcheDescend", sousPlancher: true }));
        push(boiteLocale(r, g * i, g * i + 1, 0, mod.largeur, zt, zt + cm, { ...base, k: "boite", m: "marcheDescend", sousPlancher: true }));
      }
    }
    return out;
  }
  if (mod.type === "table") {
    const H = mod.hauteur ?? 29.5, n = mod.chaises ?? 6;
    const { x, y, w, d } = mod;
    out.push({ ...base, k: "boite", x, y, z: H - 1.5, w, d, h: 1.5, m: "table" });
    const longY = d >= w;
    if (longY) {
      out.push({ ...base, k: "boite", x: x + 4, y: y + 6, z: 0, w: 6, d: d - 12, h: H - 1.5, m: "table" });
      out.push({ ...base, k: "boite", x: x + w - 10, y: y + 6, z: 0, w: 6, d: d - 12, h: H - 1.5, m: "table" });
    } else {
      out.push({ ...base, k: "boite", x: x + 6, y: y + 4, z: 0, w: w - 12, d: 6, h: H - 1.5, m: "table" });
      out.push({ ...base, k: "boite", x: x + 6, y: y + d - 10, z: 0, w: w - 12, d: 6, h: H - 1.5, m: "table" });
    }
    const len = longY ? d : w;
    const rep = repartitionChaises(n, len);
    const parCote = rep.cotes[0];
    const pas = Math.min(27, len / Math.max(1, parCote));
    // chaises en trop pour les côtés : une à chaque bout de la table, dossier vers l'extérieur
    for (let b = 0; b < rep.bouts; b++) {
      if (longY) {
        const cy = b === 0 ? y - 16 : y + d + 2;
        out.push({ ...base, k: "boite", x: x + w / 2 - 7, y: cy, z: 0, w: 14, d: 14, h: 18, m: "table" });
        out.push({ ...base, k: "boite", x: x + w / 2 - 7, y: b === 0 ? cy : cy + 12, z: 18, w: 14, d: 2, h: 16, m: "table" });
      } else {
        const cx = b === 0 ? x - 16 : x + w + 2;
        out.push({ ...base, k: "boite", x: cx, y: y + d / 2 - 7, z: 0, w: 14, d: 14, h: 18, m: "table" });
        out.push({ ...base, k: "boite", x: b === 0 ? cx : cx + 12, y: y + d / 2 - 7, z: 18, w: 2, d: 14, h: 16, m: "table" });
      }
    }
    for (let cote = 0; cote < 2; cote++) {
      const k = rep.cotes[cote];
      for (let i = 0; i < k; i++) {
        const c = (longY ? y : x) + len / 2 + (i - (k - 1) / 2) * pas - 7;
        if (longY) {
          const cx = cote === 0 ? x - 16 : x + w + 2;
          out.push({ ...base, k: "boite", x: cx, y: c, z: 0, w: 14, d: 14, h: 18, m: "table" });
          out.push({ ...base, k: "boite", x: cote === 0 ? cx : cx + 12, y: c, z: 18, w: 2, d: 14, h: 16, m: "table" });
        } else {
          const cy = cote === 0 ? y - 16 : y + d + 2;
          out.push({ ...base, k: "boite", x: c, y: cy, z: 0, w: 14, d: 14, h: 18, m: "table" });
          out.push({ ...base, k: "boite", x: c, y: cote === 0 ? cy : cy + 12, z: 18, w: 14, d: 2, h: 16, m: "table" });
        }
      }
    }
    return out;
  }

  // ---- modules à repère
  const r = repereModule(mod, ctx);
  if (!r) throw new ErreurScene(`Placement manquant : donner (mur, de, a) ou (x, y, w, d) (${ctx.chemin}).`, ctx.chemin);
  const { L, D, face } = r;
  const z = mod.z ?? 0;
  const surMur = typeof (mod as { mur?: unknown }).mur === "string" ? (mod as { mur: string }).mur : undefined;
  const B = (s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, reste: Omit<Boite, "x" | "y" | "z" | "w" | "d" | "h">) =>
    push(boiteLocale(r, s0, s1, t0, t1, z0, z1, { ...base, ...(surMur ? { surMur } : {}), ...reste }));
  const mat = (defaut: Materiau): Materiau => mod.materiau ?? defaut;
  // gadgets qu'on pose (build/gadgets-modules.ts)
  if (estModuleGadget(mod)) return boitesModuleGadget(mod, r, { plafond: P, zone, id, surMur, styles: ctx.styles, corpsElectro: materiauElectro(ctx.finiElectros === "panneauIntegre" ? null : ctx.finiElectros, "inox") });

  switch (mod.type) {
    case "armoireBas": {
      const h = hauteurDe(mod.hauteur, z, DEFAUTS.hauteurBas, P);
      B(0, L, 0, D, z, z + h, { k: "caisson", m: mat("armoiresBas"), face, sansPortes: mod.sansPortes, vitree: mod.vitree, portes: mod.portes, tiroir: mod.tiroir, ...(mod.tiroirs ? { tiroirs: mod.tiroirs } : {}) });
      if (mod.comptoir !== false) B(0, L, 0, D, z + h, z + h + DEFAUTS.epaisseurComptoir, { k: "comptoir", m: "comptoir" });
      break;
    }
    case "laveVaisselle": {
      const h = DEFAUTS.hauteurBas;
      // fini des électros offert (sauf panneau intégré) : façade d'appareil, plate, avec une longue barre
      const fe = ctx.finiElectros;
      const habille = ctx.integres ? ctx.integres.laveVaisselle : !fe || fe === "panneauIntegre";
      if (!habille) B(0, L, 0, D, z, z + h, { k: "lv", m: materiauElectro(fe && fe !== "panneauIntegre" ? fe : "inox", "armoiresBas"), face, facadeElectro: true });
      else B(0, L, 0, D, z, z + h, { k: "lv", m: mat("armoiresBas"), face });
      B(0, L, 0, D, z + h, z + h + DEFAUTS.epaisseurComptoir, { k: "comptoir", m: "comptoir" });
      break;
    }
    case "armoireHaut": {
      let zz = mod.z ?? DEFAUTS.zHaut;
      let h = hauteurDe(mod.hauteur, zz, DEFAUTS.hauteurHaut, P);
      // au-dessus d'une cuisson : bas = dessus de la hotte (ou 30 po au-dessus de la cuisson), haut inchangé
      const pl = ctx.placement?.get(mod);
      if (pl?.zBas !== undefined && pl.zHaut !== undefined) { zz = pl.zBas; h = pl.zHaut - pl.zBas; }
      if (h >= 6) B(0, L, 0, D, zz, zz + h, { k: "haut", m: mat("armoiresHaut"), face, vitree: mod.vitree, sansPortes: mod.sansPortes, portes: mod.portes });
      break;
    }
    case "armoireJusquauComptoir": {
      const zz = mod.z ?? 36;
      const h = hauteurDe(mod.hauteur, zz, P - zz, P);
      B(0, L, 0, D, zz, zz + h, { k: "haut", m: mat("armoiresHaut"), face, vitree: mod.vitree, sansPortes: mod.sansPortes, portes: mod.portes });
      break;
    }
    case "colonne": {
      const h = hauteurDe(mod.hauteur, z, DEFAUTS.hauteurColonne, P);
      const niches = nichesColonne(mod.electro, mod.zElectro, z, z + h);
      B(0, L, 0, D, z, z + h, { k: "colonne", m: mat("armoiresHaut"), face, vitree: mod.vitree, sansPortes: mod.sansPortes, portes: mod.portes, ...(niches.length ? { niches } : {}) });
      // électros dans leurs niches (façade d'appareil, au ras des portes ; corps dans la caisse)
      const corps = materiauElectro(ctx.finiElectros === "panneauIntegre" ? null : ctx.finiElectros, "inox");
      for (const n of niches) {
        const e = { k: "boite" as const, m: corps };
        if (n.genre === "microOndes") {
          B(0.6, L - 0.6, Math.max(1, D - 18), D + 0.75, n.z0 + 0.25, n.z1 - 0.25, e);
          const xv = 1.5 + (L - 3) * 0.68;
          B(1.5, xv, D + 0.75, D + 0.85, n.z0 + 2, n.z1 - 2, { k: "boite", m: "verreFonce" });
          B(xv + 1.6, L - 1.5, D + 0.75, D + 0.85, n.z0 + 2, n.z1 - 2, { k: "boite", m: "noir" });
          B(xv + 0.4, xv + 1, D + 0.85, D + 1.8, n.z0 + 3, n.z1 - 3, e);
        } else {
          // four mural qui s'ouvre comme celui de la cuisinière (QA 2026-12-05) : corps « electro » derrière, porte au fini
          // de l'appareil (vitre, poignée) qui bascule vers le bas sous le bandeau de commandes fixe
          const zp0 = n.z0 + 0.25, zp1 = n.z1 - 2;
          B(0.6, L - 0.6, Math.max(1, D - 18), D + 0.15, zp0, n.z1 - 0.25, { k: "electro", m: corps, electro: { genre: "four", face, z0: 0, z1: zp1 - zp0, marge: 0.8, retrait: 0 } });
          B(1.4, L - 1.4, D + 0.15, D + 0.75, zp0, zp1, { k: "boite", m: corps, pieceElectro: "porte" });
          B(2, L - 2, D + 0.75, D + 0.85, n.z0 + 5, n.z1 - 4, { k: "boite", m: "verreFonce", pieceElectro: "porte" });
          B(1, L - 1, D + 0.15, D + 0.85, n.z1 - 1.8, n.z1 - 0.5, { k: "boite", m: "noir" });
          B(2.5, L - 2.5, D + 0.85, D + 1.8, n.z1 - 3.2, n.z1 - 2.4, { ...e, pieceElectro: "porte" });
        }
      }
      break;
    }
    case "garageElectros": {
      // porte relevante ou à rideau (gadget G4) ; portes battantes = rendu d'origine
      const garage = boitesGarage(mod, r, { plafond: P, zone, id, surMur, styles: ctx.styles });
      if (garage) { out.push(...garage); break; }
      const zz = mod.z ?? 36;
      B(0, L, 0, D, zz, zz + 20, { k: "haut", m: mat("armoiresHaut"), face });
      B(0, L, 0, D, zz + 22, P, { k: "haut", m: mat("armoiresHaut"), face });
      break;
    }
    case "cellier": {
      const zz = mod.z ?? 36;
      const top = zz + hauteurDe(mod.hauteur, zz, P - zz, P);
      B(0, L, 0, D, zz, top, { k: "boite", m: mat("armoiresHaut") });
      B(1.5, L - 1.5, D - 0.5, D + 0.1, zz + 1.5, top - 1.5, { k: "boite", m: "noir" });
      for (let s = 1.5; s <= L - 1.4; s += 4.7) B(s, s + 0.8, D, D + 0.8, zz + 1.5, top - 1.5, { k: "boite", m: "bois" });
      for (let zr = zz + 1.5; zr <= top - 1.5; zr += 4.7) B(1.5, L - 1.5, D, D + 0.8, zr, zr + 0.8, { k: "boite", m: "bois" });
      const nb = Math.max(0, Math.floor((L - 3) / 4.7)) * Math.max(0, Math.floor((top - zz - 3) / 9.4));
      for (let i = 0; i < Math.min(14, nb); i++) {
        const cols = Math.max(1, Math.floor((L - 3) / 4.7));
        const s = 2.5 + (i % cols) * 4.7, zr = zz + 3 + Math.floor(i / cols) * 9.4;
        B(s, s + 2.6, D, D + 0.4, zr, zr + 2.6, { k: "boite", m: "verreFonce" });
      }
      break;
    }
    case "tablettes": {
      for (const zt of mod.niveaux ?? [54, 68, 82]) B(0, L, 0, D, zt, zt + 1.75, { k: "tablette", m: mat("bois") });
      break;
    }
    case "frigoEncastre": {
      const hf = mod.hauteurFrigo ?? 70, pa = mod.profondeurArmoire ?? 24;
      // portes françaises, tiroir congélateur, poignées en barre, grille du bas ; les portes et le tiroir s'ouvrent (F4)
      const zt = Math.min(28, hf * 0.4);
      // fini des électros : inox (d'avant), noir mat, blanc, ou panneau intégré (couleur des armoires du haut,
      // cadre shaker sauf portes plates, poignées au fini des poignées)
      const fe = ctx.finiElectros, integre = ctx.integres ? ctx.integres.frigo : fe === "panneauIntegre";
      const corps = integre ? mat("armoiresHaut") : materiauElectro(fe === "panneauIntegre" ? null : fe, mat("armoiresHaut"));
      const tirette: Materiau = integre ? "poignees" : fe === "noir" ? "noirMat" : "inox";
      B(0, L, 0, D, 0, hf, { k: "electro", m: corps, electro: { genre: "frigo", face, zt } });
      B(0.4, L - 0.4, D, D + 0.06, zt - 0.25, zt + 0.25, { k: "boite", m: "noir", pieceElectro: "tiroir" });
      B(L / 2 - 0.15, L / 2 + 0.15, D, D + 0.06, zt, hf - 0.5, { k: "boite", m: "noir", pieceElectro: "porte" });
      if (integre && ctx.styleHaut !== "plat") {
        const S = ctx.styleHaut === "shakerMince" ? 1.25 : 2.5, e = 0.3;
        const cadre = (a: number, b: number, z0: number, z1: number, piece: "porte" | "tiroir") => {
          B(a, a + S, D, D + e, z0, z1, { k: "boite", m: corps, pieceElectro: piece });
          B(b - S, b, D, D + e, z0, z1, { k: "boite", m: corps, pieceElectro: piece });
          B(a + S, b - S, D, D + e, z1 - S, z1, { k: "boite", m: corps, pieceElectro: piece });
          B(a + S, b - S, D, D + e, z0, z0 + S, { k: "boite", m: corps, pieceElectro: piece });
        };
        cadre(0.1, L / 2 - 0.2, zt + 0.3, hf - 0.1, "porte");
        cadre(L / 2 + 0.2, L - 0.1, zt + 0.3, hf - 0.1, "porte");
        cadre(0.5, L - 0.5, 3.4, zt - 0.3, "tiroir");
      }
      // frigo intégré avec prise encastrée : aucune tirette (profil en J des panneaux, comme les armoires)
      const sansTirette = integre && ctx.styles?.formePoignees === "encastree";
      if (!sansTirette) for (const u of [L / 2 - 2.6, L / 2 + 2]) {
        B(u, u + 0.6, D + 1.1, D + 1.7, zt + 6, Math.min(hf - 4, zt + 36), { k: "boite", m: tirette, pieceElectro: "porte" });
        B(u, u + 0.6, D, D + 1.1, zt + 7, zt + 8, { k: "boite", m: tirette, pieceElectro: "porte" });
        B(u, u + 0.6, D, D + 1.1, Math.min(hf - 5, zt + 35), Math.min(hf - 4, zt + 36), { k: "boite", m: tirette, pieceElectro: "porte" });
      }
      if (!sansTirette) B(4, L - 4, D + 1.1, D + 1.7, zt - 4, zt - 3.4, { k: "boite", m: tirette, pieceElectro: "tiroir" });
      B(1, L - 1, D, D + 0.06, 0.5, 3, { k: "boite", m: "noir" });
      B(0, L, 0, pa, hf + 2, P, { k: "haut", m: mat("armoiresHaut"), face });
      if (mod.panneauFin) B(L, L + 1.5, 0, D, 0, P, { k: "boite", m: mat("armoiresHaut") });
      if (mod.panneauDebut) B(-1.5, 0, 0, D, 0, P, { k: "boite", m: mat("armoiresHaut") });
      if (mod.retourDebut) B(-1.5, 0, pa, D, hf + 2, P, { k: "boite", m: mat("armoiresHaut") });
      break;
    }
    case "plaqueEtFour": {
      const h = DEFAUTS.hauteurBas;
      const four = mod.four !== false;
      B(0, L, 0, D, 0, h, { k: "caisson", m: mat("armoiresBas"), face, sansPortes: four, ...(four ? { electro: { genre: "four" as const, face, z0: 6, z1: 28, marge: 2, retrait: 0.4 } } : {}) });
      if (four) {
        B(2, L - 2, D - 0.4, D + 0.2, 6, 28, { k: "boite", m: "noir", pieceElectro: "porte" });
        B(3, L - 3, D, D + 0.4, 9, 23, { k: "boite", m: "verreFonce", pieceElectro: "porte" });
        B(3, L - 3, D, D + 1, 25, 26, { k: "boite", m: "poignees", pieceElectro: "porte" });
      }
      B(0, L, 0, D, h, h + DEFAUTS.epaisseurComptoir, { k: "comptoir", m: "comptoir" });
      B(3, L - 3, 2, D - 4, 36, 36.4, { k: "boite", m: "noir" });
      zonesCuisson(B, 3, L - 3, 2, D - 4, 36.4);
      break;
    }
    case "cuisiniere": {
      // fini des électros (noir mat, blanc) ; panneau intégré : la cuisinière reste en inox
      const fe = ctx.finiElectros === "panneauIntegre" ? null : ctx.finiElectros;
      const corps = materiauElectro(fe, "inox");
      B(0, L, 0, D, 0, 36, { k: "electro", m: corps, electro: { genre: "four", face, z0: 8, z1: 28, marge: 2, retrait: 0 } });
      B(2, L - 2, D, D + 0.6, 8, 28, { k: "boite", m: "noir", pieceElectro: "porte" });
      B(3, L - 3, D + 0.4, D + 0.8, 10, 26, { k: "boite", m: "verreFonce", pieceElectro: "porte" });
      B(2, L - 2, D + 0.4, D + 1.4, 30.5, 31.5, { k: "boite", m: fe === "noir" ? "noirMat" : "inox" });
      B(0, L, 0, 4, 36, 43, { k: "boite", m: corps });
      B(0, L, 4, D, 36, 36.6, { k: "boite", m: "noir" });
      zonesCuisson(B, 1, L - 1, 5, D - 1, 36.6);
      // boutons sur le panneau arrière
      for (let i = 0; i < 4; i++) { const u = L * (0.2 + i * 0.2); B(u - 0.7, u + 0.7, 4, 4.9, 38.8, 40.2, { k: "boite", m: "noir" }); }
      break;
    }
    case "hotteCheminee": {
      const style = mod.style ?? "inox";
      // bas à 30 po au-dessus de la cuisson (build/placement.ts : degagement, z imposé)
      const zb = ctx.placement?.get(mod)?.zBas ?? basHotte(mod);
      if (style === "inox") {
        // hotte cheminée fine : auvent mince + filtre + cheminée étroite
        B(0, L, 0, Math.min(D, 20), zb, zb + HOTTE.hauteurAuvent, { k: "boite", m: "inox" });
        B(1.5, L - 1.5, 1, Math.min(D, 20) - 1.5, zb - 0.2, zb, { k: "boite", m: "noir" });
        B(L / 2 - 5, L / 2 + 5, 0, 9, zb + HOTTE.hauteurAuvent, P, { k: "boite", m: "inox" });
      } else {
        const m: Materiau = style === "habillee" ? mat("armoiresHaut") : "blanc";
        B(-1, L + 1, 0, D, zb, zb + 10, { k: "boite", m });
        B(2, L - 2, 0, D - 4, zb + 10, P, { k: "boite", m });
      }
      break;
    }
    case "hotteEncastree": {
      // hotte encastrée sous une armoire (insert) : 6 po de haut, filtre dessous, lèvre avant
      const zb = ctx.placement?.get(mod)?.zBas ?? basHotte(mod);
      const corps = materiauElectro(ctx.finiElectros === "panneauIntegre" ? null : ctx.finiElectros, "inox");
      B(0, L, 0, D, zb, zb + HOTTE.hauteurEncastree, { k: "boite", m: corps, hotte: true });
      B(1, L - 1, 1, D - 1.5, zb - 0.15, zb, { k: "boite", m: "noir" });
      B(0.5, L - 0.5, D, D + 0.4, zb, zb + 1.2, { k: "boite", m: corps });
      break;
    }
    case "microHotte": {
      // micro-ondes à hotte intégrée (au-dessus de la cuisinière) : porte vitrée, panneau de commande, poignée
      const zb = ctx.placement?.get(mod)?.zBas ?? basHotte(mod), H = mod.hauteur ?? HOTTE.hauteurMicro;
      const corps = materiauElectro(ctx.finiElectros === "panneauIntegre" ? null : ctx.finiElectros, "inox");
      B(0, L, 0, D, zb, zb + H, { k: "boite", m: corps, hotte: true });
      const xv = 1.5 + (L - 3) * 0.7;
      B(1.5, xv, D, D + 0.12, zb + 2, zb + H - 2, { k: "boite", m: "verreFonce" });
      B(xv + 1.6, L - 1.5, D, D + 0.12, zb + 2, zb + H - 2, { k: "boite", m: "noir" });
      B(xv + 0.4, xv + 1, D + 0.12, D + 1.2, zb + 3, zb + H - 3, { k: "boite", m: corps });
      B(1, L - 1, 1, D - 1, zb - 0.15, zb, { k: "boite", m: "noir" });
      break;
    }
    case "evier": {
      // évier modélisé, toujours (scene/equipements.ts : evierDe) : vraie cuve découpée dans le comptoir par build/evier.ts ;
      // la plaque d'inox d'avant ne reste qu'en repli (contexte sans évier résolu)
      if (ctx.evier) piecesEvier(B, L, D, ctx.evier, ctx.robinet?.materiau ?? "poignees");
      else B(5, L - 5, 3, Math.min(D - 6, 20), 35.6, 36.2, { k: "boite", m: "inox" });
      // robinet col de cygne, couleur des poignées (ou fini choisi) ; le réaliste pose le modèle du style choisi
      const c = L / 2, mr: Materiau = ctx.robinet?.materiau ?? "poignees";
      const rb = { k: "boite" as const, m: mr, robinet: true as const };
      B(c - 0.8, c + 0.8, 1.2, 2.8, 36, 48, rb);
      B(c - 0.6, c + 0.6, 1.2, 9, 46.5, 48, rb);
      B(c - 0.6, c + 0.6, 7.8, 9, 43, 46.5, rb);
      B(c + 2.2, c + 2.8, 1.5, 4.5, 36, 40, rb);
      break;
    }
    case "dosseret": {
      const z0 = mod.z ?? DEFAUTS.zDosseret, z1 = mod.z1 ?? P;
      const trous = ouverturesLocales(mod, ctx).map((o) => ({ a0: o.s0, a1: o.s1, b0: o.z0, b1: o.z1 }));
      // hauteur choisie (C5) : seulement un dosseret de comptoir (pas la céramique murale d'une salle de bain, z = 0)
      const regle = ctx.hauteurDosseret && ctx.hauteurDosseret !== "origine" && z0 >= 24 ? ctx.hauteurDosseret : null;
      const de = typeof (mod as { de?: unknown }).de === "number" ? (mod as { de: number }).de : 0;
      const dessus = surMur ? (ctx.dessus?.get(surMur) ?? []).map((d) => ({ s0: d.de - de, s1: d.a - de, z: d.z, hotte: d.hotte })) : [];
      const bandes = regle ? bandesDosseret(regle, L, z0, P, dessus) : [{ a0: 0, a1: L, b0: z0, b1: z1 }];
      // le cadrage de l'ouverture (même épaisseur que la céramique) la recouvre : ces morceaux restent comptés (métré) mais ne
      // sont pas dessinés (sinon scintillement en bandes sur le cadrage) ; voir Boite.sousCadrage
      const murMod = typeof (mod as { mur?: unknown }).mur === "string" ? ctx.murs.get((mod as { mur: string }).mur) : undefined;
      const cad = murMod && murMod.moulures !== false ? (LARGEUR_CADRAGE[ctx.styles?.cadrages ?? "origine"] ?? 2.5) : 0;
      const cadres = cad > 0 ? trous.map((t) => ({ a0: t.a0 - cad, a1: t.a1 + cad, b0: t.b0, b1: t.b1 + cad })) : [];
      for (const bande of bandes) for (const q of soustraireRect(bande, trous)) {
        for (const p of soustraireRect(q, cadres)) B(p.a0, p.a1, 0, D, p.b0, p.b1, { k: "boite", m: "dosseret" });
        // q ∩ cadres = q moins ce qui reste hors des cadres
        for (const c of cadres) {
          const a0 = Math.max(q.a0, c.a0), a1 = Math.min(q.a1, c.a1), b0 = Math.max(q.b0, c.b0), b1 = Math.min(q.b1, c.b1);
          if (a1 - a0 > 0.01 && b1 - b0 > 0.01) B(a0, a1, 0, D, b0, b1, { k: "boite", m: "dosseret", sousCadrage: true });
        }
      }
      break;
    }
    case "buffet": {
      const ph = mod.profondeurHaut ?? 13;
      B(0, L, 0, D, 0, DEFAUTS.hauteurBas, { k: "caisson", m: mat("armoiresBas"), face });
      B(0, L, 0, D, DEFAUTS.hauteurBas, DEFAUTS.hauteurBas + 1.5, { k: "comptoir", m: "comptoir" });
      B(2, L - 2, 0, ph, 54, 96 > P ? P : 96, { k: "haut", m: mat("armoiresHaut"), face, vitree: mod.vitree ?? true });
      break;
    }
    case "portesCoulissantes": {
      const n = mod.panneaux ?? 4;
      B(0, 0.5, 0, D, 0, P, { k: "boite", m: "murs" });
      B(0, L, 0, 1, 0, P, { k: "boite", m: "murs" });
      B(1, L, 0, D - 2, 0, DEFAUTS.hauteurBas, { k: "caisson", m: mat("armoiresBas"), face });
      B(1, L, 0, D - 2, DEFAUTS.hauteurBas, DEFAUTS.hauteurBas + 1.5, { k: "comptoir", m: "comptoir" });
      for (const zt of [50, 64, 78]) B(1, L, 0, D - 6, zt, zt + 1.75, { k: "tablette", m: "bois" });
      for (let s = 38; s < L - 2; s += 38) B(s, s + 1, 0, D - 6, 36, P - 2, { k: "boite", m: "bois" });
      const pots: [number, number, number][] = [[4, 52, 6], [14, 52, 8], [26, 66, 7], [40, 52, 6], [84, 66, 9], [98, 80, 6], [116, 52, 7]];
      for (const [s, zp, hp] of pots) if (s + 7 < L) B(s, s + 7, D - 22, D - 14, zp, zp + hp, { k: "boite", m: "blanc" });
      B(0, L, D, D + 4, P - 3, P, { k: "boite", m: "noir" });
      const pw = L / n;
      // panneaux sur deux rails ; le 3e glissé derrière le 2e pour montrer l'intérieur
      for (let i = 0; i < n; i++) {
        const rail = i % 2;
        let s0 = i * pw - (rail ? 1 : 0);
        if (n >= 4 && i === 2) s0 = pw;
        if (n >= 4 && i === 3) s0 = 3 * pw - 2;
        const s1 = Math.min(L, s0 + pw);
        const t0 = D - 0.2 + rail * 1.6;
        B(s0, s1, t0, t0 + 1.2, 0.5, P - 3.5, { k: "boite", m: mat("armoiresHaut") });
        const sh = rail ? s0 + 2 : s1 - 4;
        B(sh, sh + 2, t0 + 1.2, t0 + 1.8, 30, 60, { k: "boite", m: "noir" });
      }
      break;
    }
    case "toilette": {
      // salle de bain (C7) : toilette dessinée (au plancher ou suspendue) si la scène offre les options de salle de bain
      if (ctx.sdb?.offert) { boitesToilette(B, r, ctx.sdb); break; }
      B(0, L, Math.min(8, D / 3), D, 0, 16, { k: "boite", m: "blanc" });
      B(2, L - 2, 2, Math.min(8, D / 3), 16, 30, { k: "boite", m: "blanc" });
      break;
    }
    case "vanite": {
      if (mod.meuble && ctx.sdb) { boitesVanite(B, r, ctx.sdb, z, mat("armoiresBas")); break; }
      B(0, L, 0, D, 0, 32, { k: "boite", m: mat("blanc") });
      B(0, L, 0, D, 32, 33.5, { k: "comptoir", m: "comptoir" });
      break;
    }
    case "douche": {
      if (ctx.sdb) boitesDouche(B, r, ctx.murs, P, ctx.sdb);
      break;
    }
    case "bain": {
      if (ctx.sdb) boitesBain(B, r, ctx.murs, P, ctx.sdb);
      break;
    }
    case "accessoiresSdb": {
      if (ctx.sdb) boitesAccessoires(B, r, ctx.sdb);
      break;
    }
    case "ilot":
    case "peninsule": {
      const h = mod.hauteur ?? DEFAUTS.hauteurBas;
      const deb = mod.debord ?? 17, lat = mod.debordLateral ?? 6;
      const m = mat(ctx.ilotPropre ? "armoiresIlot" : "armoiresBas");
      const df = mod.type === "ilot" ? mod.doubleFace ?? 0 : 0;
      B(0, L, 0, D, 0, h, { k: "caisson", m, face, ilot: true, ...(mod.portes ? { portes: mod.portes } : {}), ...(mod.tiroirs ? { tiroirs: mod.tiroirs } : {}) });
      if (df > 0) {
        const opp: Face = ({ "y+": "y-", "y-": "y+", "x+": "x-", "x-": "x+" } as const)[face];
        B(0, L, -df, 0, 0, h, { k: "caisson", m, face: opp, ilot: true });
      } else if (mod.panneaux !== false) {
        B(-3, 0, -deb, D, 0, h, { k: "boite", m, ilot: true });
        B(L, L + 3, -deb, D, 0, h, { k: "boite", m, ilot: true });
        B(0, L, -1, 0, 0, h, { k: "boite", m, ilot: true });
      }
      B(-lat, L + lat, -(df + deb), D, h, h + DEFAUTS.epaisseurComptoir, { k: "comptoir", m: "comptoir" });
      break;
    }
    default: {
      const t: never = mod;
      throw new ErreurScene(`Type de module inconnu : ${(t as { type: string }).type}`);
    }
  }
  return out;
}

/**
 * Niches d'électros d'une colonne (bas à `zElectro` si donné) : micro-ondes au niveau des yeux (bas à 54 po, 18 po de
 * haut), four (bas à 30 po, 29 po), four + micro (four à 24 po, micro au-dessus). Une niche qui ne tient pas est ignorée.
 */
export function nichesColonne(electro: "microOndes" | "four" | "fourMicro" | undefined, zElectro: number | undefined, z0: number, z1: number): NonNullable<Boite["niches"]> {
  if (!electro) return [];
  const out: NonNullable<Boite["niches"]> = [];
  if (electro === "microOndes") { const b = zElectro ?? 54; out.push({ z0: b, z1: b + 18, genre: "microOndes" }); }
  else if (electro === "four") { const b = zElectro ?? 30; out.push({ z0: b, z1: b + 29, genre: "four" }); }
  else { const b = zElectro ?? 24; out.push({ z0: b, z1: b + 29, genre: "four" }, { z0: b + 30, z1: b + 48, genre: "microOndes" }); }
  return out.filter((n) => n.z0 >= z0 + 4 && n.z1 <= z1 - 3);
}
