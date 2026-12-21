/**
 * Boîtes des gadgets qu'on POSE (lot 3, G4 G5 G6 G11) : refroidisseur (cellier à vin / frigo à boissons sous le
 * comptoir), tiroirElectro (tiroir micro-ondes / réchaud sous le comptoir), stationCafe (armoire « boisson » posée sur
 * le comptoir) et garage à électros à porte relevante ou à rideau. Module PUR, appelé par build/modules.ts.
 *
 * Le genre (vin / boissons, micro-ondes / réchaud) et la porte du garage : champ du module, remplacé par le choix du
 * client quand le style est offert (styles refroidisseur, tiroirElectro, porteGarage). Garage sans porte choisie =
 * rendu d'origine (deux armoires du haut), donc une scène d'avant ne change pas.
 */

import type { Choix, Materiau, Module } from "../scene/schema";
import { boiteLocale, type Repere } from "./repere";
import type { Boite, GadgetBoite } from "./types";

type ModuleDe<T extends Module["type"]> = Extract<Module, { type: T }>;
export type ModuleGadget = ModuleDe<"refroidisseur"> | ModuleDe<"tiroirElectro"> | ModuleDe<"stationCafe">;
export const TYPES_MODULES_GADGETS = ["refroidisseur", "tiroirElectro", "stationCafe"] as const;

export function estModuleGadget(m: Module): m is ModuleGadget {
  return (TYPES_MODULES_GADGETS as readonly string[]).includes(m.type);
}

type Styles = Choix["styles"];

export function genreRefroidisseur(m: ModuleDe<"refroidisseur">, styles?: Styles): "vin" | "boissons" {
  const v = styles?.refroidisseur;
  return v === "vin" || v === "boissons" ? v : m.genre ?? "vin";
}
export function genreTiroirElectro(m: ModuleDe<"tiroirElectro">, styles?: Styles): "microOndes" | "rechaud" {
  const v = styles?.tiroirElectro;
  return v === "microOndes" || v === "rechaud" ? v : m.genre ?? "microOndes";
}
export function porteGarageDe(m: ModuleDe<"garageElectros">, styles?: Styles): "portes" | "relevante" | "rideau" {
  const v = styles?.porteGarage;
  return v === "portes" || v === "relevante" || v === "rideau" ? v : m.porte ?? "portes";
}

/** Hauteur du dessous d'un tiroir micro-ondes ou réchaud (façade de 15,5 po sous le comptoir). */
export const Z_TIROIR_ELECTRO = 19;
export const HAUTEUR_BAS = 34.5;

export interface ContexteGadgetModule {
  plafond: number;
  zone?: string;
  id: string;
  surMur?: string;
  styles?: Styles;
  /** Fini du corps des électros (cellier, tiroir chauffant) : celui des électroménagers choisi ; défaut inox. */
  corpsElectro?: Materiau;
}

function gadget(r: Repere, id: string, genre: GadgetBoite["genre"], s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, variante?: string): GadgetBoite {
  return { genre, id, o: r.o, u: r.u, n: r.n, s0, s1, t0, t1, z0, z1, ...(variante ? { variante } : {}) };
}

/** Boîtes d'un gadget posé (cellier, tiroir chauffant, station café). */
export function boitesModuleGadget(mod: ModuleGadget, r: Repere, ctx: ContexteGadgetModule): Boite[] {
  const out: Boite[] = [];
  const { L, D, face } = r;
  const base = { zone: ctx.zone, module: ctx.id, ...(ctx.surMur ? { surMur: ctx.surMur } : {}) };
  const B = (s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, reste: Omit<Boite, "x" | "y" | "z" | "w" | "d" | "h">) => {
    const b = boiteLocale(r, s0, s1, t0, t1, z0, z1, { ...base, ...reste });
    if (b) out.push(b);
  };
  const mat = (d: Materiau): Materiau => mod.materiau ?? d;
  const z = mod.z ?? 0;
  switch (mod.type) {
    case "refroidisseur": {
      const g = genreRefroidisseur(mod, ctx.styles);
      B(0, L, 0, D, z, z + HAUTEUR_BAS, { k: "electro", m: ctx.corpsElectro ?? "inox", face, gadget: gadget(r, `${ctx.id}#ref`, "refroidisseur", 0, L, 0, D, z, z + HAUTEUR_BAS, g) });
      if (mod.comptoir !== false) B(0, L, 0, D, z + HAUTEUR_BAS, z + HAUTEUR_BAS + 1.5, { k: "comptoir", m: "comptoir" });
      break;
    }
    case "tiroirElectro": {
      const g = genreTiroirElectro(mod, ctx.styles);
      const zt = z + Z_TIROIR_ELECTRO;
      B(0, L, 0, D, z, zt, { k: "caisson", m: mat("armoiresBas"), face, tiroir: false, portes: L > 26 ? 2 : 1 });
      B(0, L, 0, D, zt, z + HAUTEUR_BAS, { k: "electro", m: ctx.corpsElectro ?? "inox", face, gadget: gadget(r, `${ctx.id}#tir`, "tiroirElectro", 0, L, 0, D, zt, z + HAUTEUR_BAS, g) });
      if (mod.comptoir !== false) B(0, L, 0, D, z + HAUTEUR_BAS, z + HAUTEUR_BAS + 1.5, { k: "comptoir", m: "comptoir" });
      break;
    }
    case "stationCafe": {
      const zz = mod.z ?? 36;
      const top = mod.hauteur === "plafond" ? ctx.plafond : Math.min(ctx.plafond, zz + (mod.hauteur ?? 60));
      B(0, L, 0, D, zz, top, { k: "haut", m: mat("armoiresHaut"), face, gadget: gadget(r, `${ctx.id}#cafe`, "stationCafe", 0, L, 0, D, zz, top) });
      break;
    }
  }
  return out;
}

/** Garage à électros : null = rendu d'origine (portes battantes) ; sinon ses deux boîtes (le bas porte le gadget). */
export function boitesGarage(mod: ModuleDe<"garageElectros">, r: Repere, ctx: ContexteGadgetModule): Boite[] | null {
  const porte = porteGarageDe(mod, ctx.styles);
  if (porte === "portes") return null;
  const out: Boite[] = [];
  const { L, D, face } = r;
  const zz = mod.z ?? 36;
  const m: Materiau = mod.materiau ?? "armoiresHaut";
  const base = { zone: ctx.zone, module: ctx.id, ...(ctx.surMur ? { surMur: ctx.surMur } : {}) };
  const bas = boiteLocale(r, 0, L, 0, D, zz, zz + 20, { ...base, k: "haut", m, face, gadget: gadget(r, `${ctx.id}#garage`, "garage", 0, L, 0, D, zz, zz + 20, porte) });
  const haut = boiteLocale(r, 0, L, 0, D, zz + 22, ctx.plafond, { ...base, k: "haut", m, face });
  for (const b of [bas, haut]) if (b) out.push(b);
  return out;
}
