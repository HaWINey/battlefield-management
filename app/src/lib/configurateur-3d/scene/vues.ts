/**
 * Choix de vues : la vue la plus proche de ce qui vient d'être modifié (capture de contrôle), vues par défaut
 * d'une scène neuve. Module PUR.
 */

import { construireBoites, englobante, type Boite } from "../build";
import type { Choix, ConfigScene, Vue } from "./schema";

export interface Touche { murs: string[]; zones: string[]; elements: string[] }

/** Vue dont la cible est la plus proche du centre de ce qui a été touché (repli : première vue). */
export function vueLaPlusTouchee(scene: ConfigScene, touche: Touche, choix?: Partial<Choix>): Vue | null {
  if (!scene.vues.length) return null;
  let boites: Boite[] = [];
  try { boites = construireBoites(scene, choix); } catch { return scene.vues[0]; }
  const murs = new Set(touche.murs.map((m) => `mur:${m}`));
  const zones = new Set(touche.zones), elts = new Set(touche.elements);
  const visees = boites.filter((b) => (b.module && (murs.has(b.module) || elts.has(b.module))) || (b.zone && zones.has(b.zone)));
  const e = englobante(visees);
  if (!e) return scene.vues[0];
  const c = [(e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2, (e.z0 + e.z1) / 2];
  // distance au point visé + pénalité pour une vue lointaine (vue d'ensemble) quand la modification est locale
  const score = (v: Vue) => Math.hypot(v.cible[0] - c[0], v.cible[1] - c[1], (v.cible[2] - c[2]) * 0.5) + v.distance * 0.15;
  return [...scene.vues].sort((a, b) => score(a) - score(b))[0];
}

/** Vues par défaut d'une scène (vue de haut + vue d'ensemble), d'après l'emprise des pièces. */
export function vuesParDefaut(scene: Pick<ConfigScene, "pieces" | "murs">): Vue[] {
  const pts = [...scene.pieces.flatMap((p) => p.polygone), ...scene.murs.flatMap((m) => [m.de, m.a])];
  if (!pts.length) return [];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, taille = Math.max(x1 - x0, y1 - y0, 60);
  return [
    { id: "ensemble", titre: "Vue d'ensemble", cible: [r(cx), r(cy), 10], distance: r(taille * 1.6 + 80), theta: 0.55, phi: 0.75 },
    { id: "haut", titre: "Vue de haut", cible: [r(cx), r(cy), 0], distance: r(taille * 1.8 + 80), theta: 0, phi: 0.02, visibleClient: false },
  ];
}

function r(n: number) { return Math.round(n); }
