/**
 * Règles de PLACEMENT entre modules (toutes les scènes) : ce qu'un module doit à ses voisins. Module PUR.
 *
 *  - Hotte : bas à `degagement` po au-dessus de la surface de cuisson (défaut 30, permis 28 à 36) ; hotte encastrée sous
 *    armoire (insert, 6 po de haut), micro-ondes à hotte intégrée (16 po), hotte cheminée (auvent, rien au-dessus).
 *  - Armoire du haut au-dessus d'une cuisinière ou d'une plaque : elle se raccourcit d'elle-même ; son bas = dessus de la
 *    hotte encastrée ou du micro-hotte, sinon 30 po au-dessus de la cuisson ; son haut reste aligné avec les autres hauts.
 *  - Armoire de coin du haut sans hauteur donnée : même bas et même haut que les armoires du haut voisines (« plafond »
 *    compris), pour que le coin s'aligne.
 *
 * Calculé une fois par construction (build/index.ts) et passé aux modules par le contexte (`placement`).
 */

import { cadreCoin, distanceAuCoin, niveauDe, type ModuleCoin } from "../scene/coins";
import type { Module, Mur } from "../scene/schema";

/** Surface de cuisson (dessus d'une cuisinière ou d'une plaque, po). */
export const Z_CUISSON = 36;
export const HOTTE = {
  /** Dégagement usuel entre la cuisson et le bas de la hotte (po) ; permis de 28 à 36. */
  degagement: 30,
  min: 28,
  max: 36,
  /** Hotte encastrée sous armoire (insert) : hauteur. */
  hauteurEncastree: 6,
  /** Micro-ondes à hotte intégrée : hauteur usuelle. */
  hauteurMicro: 16,
  /** Auvent d'une hotte cheminée inox. */
  hauteurAuvent: 2.5,
} as const;
/** Hauteur usuelle du bas des armoires du haut (comme DEFAUTS.zHaut du build). */
const Z_HAUT = 54, H_HAUT = 42;

export const TYPES_CUISSON = ["cuisiniere", "plaqueEtFour"] as const;
export const TYPES_HOTTE = ["hotteCheminee", "hotteEncastree", "microHotte"] as const;

export interface Placement {
  /** Bas imposé (hotte, armoire du haut raccourcie). */
  zBas?: number;
  /** Haut (armoire du haut raccourcie : inchangé, aligné avec les autres). */
  zHaut?: number;
  /** Armoire du haut au-dessus d'une cuisson : id de la cuisson (validation, textes). */
  auDessusDe?: string;
  /** Armoire de coin du haut : bas et hauteur pris des hauts voisins. */
  coin?: { z: number; hauteur: number | "plafond" };
}

type Mural = Module & { mur: string; de: number; a: number; z?: number; hauteur?: number | "plafond"; degagement?: number };
const estMural = (m: Module): m is Mural => typeof (m as { mur?: unknown }).mur === "string" && typeof (m as { de?: unknown }).de === "number" && typeof (m as { a?: unknown }).a === "number";
/** Deux modules du même mur qui se recouvrent de plus de 2 po le long du mur. */
const recouvre = (p: Mural, q: Mural) => p.mur === q.mur && Math.min(p.a, q.a) - Math.max(p.de, q.de) > 2;

/** Bas d'une hotte (z imposé, sinon dégagement au-dessus de la cuisson). */
export function basHotte(h: { z?: number; degagement?: number }): number {
  return h.z ?? Z_CUISSON + (h.degagement ?? HOTTE.degagement);
}
/** Haut d'une hotte encastrée ou d'un micro-hotte (une hotte cheminée monte au plafond : null). */
export function hautHotte(h: { type: string; z?: number; degagement?: number; hauteur?: unknown }): number | null {
  if (h.type === "hotteEncastree") return basHotte(h) + HOTTE.hauteurEncastree;
  if (h.type === "microHotte") return basHotte(h) + (typeof h.hauteur === "number" ? h.hauteur : HOTTE.hauteurMicro);
  return null;
}

/** Haut absolu d'une armoire du haut (« plafond » résolu). */
function hautArmoire(m: Mural, plafond: number): number {
  const z = m.z ?? Z_HAUT;
  return m.hauteur === "plafond" ? plafond : z + (m.hauteur ?? H_HAUT);
}

/** Placements de tous les modules actifs (clé : l'objet module). */
export function calculerPlacements(modules: Module[], murs: Map<string, Mur>, plafond: number): Map<Module, Placement> {
  const out = new Map<Module, Placement>();
  const muraux = modules.filter(estMural);
  const cuissons = muraux.filter((m) => (TYPES_CUISSON as readonly string[]).includes(m.type));
  const hottes = muraux.filter((m) => (TYPES_HOTTE as readonly string[]).includes(m.type));
  const hauts = muraux.filter((m) => m.type === "armoireHaut");
  for (const h of hottes) out.set(h, { zBas: basHotte(h) });
  for (const u of hauts) {
    const c = cuissons.find((k) => recouvre(u, k));
    if (!c) continue;
    const sous = hottes.filter((h) => h.type !== "hotteCheminee" && recouvre(u, h));
    const dessusHotte = sous.length ? Math.max(...sous.map((h) => hautHotte(h) ?? 0)) : Z_CUISSON + HOTTE.degagement;
    const z = u.z ?? Z_HAUT, top = hautArmoire(u, plafond);
    if (dessusHotte > z + 0.01) out.set(u, { zBas: Math.min(dessusHotte, top), zHaut: top, auDessusDe: c.id ?? c.type });
  }
  // coin du haut sans hauteur : celle des hauts voisins (le plus proche du coin, pas un haut raccourci)
  for (const m of modules) {
    if (m.type !== "armoireCoin") continue;
    const k = m as unknown as ModuleCoin;
    if (niveauDe(k) !== "haut" || (k.z !== undefined && k.hauteur !== undefined)) continue;
    const m1 = murs.get(k.mur), m2 = murs.get(k.murCoin);
    if (!m1 || !m2) continue;
    let f;
    try { f = cadreCoin(m1, m2); } catch { continue; }
    let best: { m: Mural; d: number } | null = null;
    for (const u of hauts) {
      if (out.get(u)?.auDessusDe) continue;
      const mur = u.mur === m1.id ? m1 : u.mur === m2.id ? m2 : null;
      if (!mur) continue;
      const d = Math.min(distanceAuCoin(mur, f, u.de), distanceAuCoin(mur, f, u.a));
      if (d < 60 && (!best || d < best.d)) best = { m: u, d };
    }
    if (!best) continue;
    out.set(m, { coin: { z: k.z ?? best.m.z ?? Z_HAUT, hauteur: k.hauteur ?? best.m.hauteur ?? H_HAUT } });
  }
  return out;
}
