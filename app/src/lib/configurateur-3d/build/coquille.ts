/**
 * Coquille : pièces (planchers) et murs avec leurs ouvertures → boîtes. Module PUR.
 */

import type { Mur, Piece, Point } from "../scene/schema";
import { geometrieMur } from "./modules";
import { DEFAUTS } from "./modules";
import { boiteLocale, soustraireRect } from "./repere";
import type { Boite } from "./types";

export function boitesPiece(p: Piece): Boite[] {
  const xs = p.polygone.map((q) => q[0]), ys = p.polygone.map((q) => q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return [{
    k: "dalle", x: x0, y: y0, z: -1, w: Math.max(...xs) - x0, d: Math.max(...ys) - y0, h: 1,
    m: p.plancher ?? "plancher", polygone: p.polygone, zone: undefined, module: `piece:${p.id}`,
  }];
}

/** Face de la boîte qui regarde la pièce (groupes de BoxGeometry : +x, −x, +y, −y, +z, −z). */
function faceVers(n: Point, tournee: boolean): number {
  if (tournee) return 4;
  if (Math.abs(n[0]) > 0.5) return n[0] > 0 ? 0 : 1;
  return n[1] > 0 ? 4 : 5;
}

export interface OptionsMur {
  zone?: string;
  /** Peinture choisie pour ce mur (couleur par mur). */
  peinture?: string;
}

const PLINTHE = 4.5, EP_MOULURE = 0.6, CADRE = 2.5;

/**
 * Boîtes d'un mur : segments pleins autour des ouvertures (peints côté pièce seulement quand la couleur diffère),
 * vitre et rebord des fenêtres, panneau des portes, plinthes et cadrages côté pièce.
 */
export function boitesMur(m: Mur, plafond: number, opts: OptionsMur | string = {}): Boite[] {
  const o2: OptionsMur = typeof opts === "string" ? { zone: opts } : opts;
  const { u, n, L } = geometrieMur(m);
  const ep = m.epaisseur ?? DEFAUTS.epaisseurMur;
  const z0 = m.z0 ?? 0, z1 = m.z1 ?? plafond;
  const ext = m.prolonger === false ? 0 : ep;
  const r = { o: m.de, u, n };
  const tournee = Math.abs(u[0] * u[1]) > 1e-6;
  const peinture = o2.peinture ?? m.couleur;
  const reste = { zone: o2.zone, module: `mur:${m.id}`, estMur: true as const, sousPlancher: z0 < 0, aConfirmer: m.aConfirmer };
  const ouvertures = m.ouvertures ?? [];
  const trous = ouvertures.map((o) => ({ a0: o.debut, a1: o.debut + o.largeur, b0: o.allege ?? 0, b1: (o.allege ?? 0) + o.hauteur }));
  const out: Boite[] = [];
  const pousser = (b: Boite | null) => { if (b) out.push(b); };
  for (const q of soustraireRect({ a0: -ext, a1: L + ext, b0: z0, b1: z1 }, trous)) {
    pousser(boiteLocale(r, q.a0, q.a1, -ep, 0, q.b0, q.b1, {
      ...reste, k: "mur", m: m.accent ? "mursAccent" : "murs", normale: n, faceInterieure: faceVers(n, tournee), ...(peinture ? { peinture } : {}),
    }));
  }
  for (const o of ouvertures) {
    const zb = o.allege ?? 0;
    if (o.type === "fenetre") {
      pousser(boiteLocale(r, o.debut, o.debut + o.largeur, -ep + 1.5, -ep + 2.5, zb, zb + o.hauteur, { ...reste, k: "fenetre", m: "verre" }));
    } else if (o.type === "porte") {
      pousser(boiteLocale(r, o.debut, o.debut + o.largeur, -2.5, -1.5, zb, zb + o.hauteur, { ...reste, k: "porte", m: o.materiau ?? "blanc" }));
      pousser(boiteLocale(r, o.debut + o.largeur - 6, o.debut + o.largeur - 4.5, -1.5, -0.5, 36, 37.5, { ...reste, k: "porte", m: "noir" }));
    }
  }
  if (m.moulures === false || z0 < -1) return out;
  // plinthes (coupées aux passages et aux portes) et cadrages, côté pièce
  const mo = { zone: o2.zone, module: `mur:${m.id}`, estMur: true as const, k: "boite" as const, m: "moulures" as const };
  const coupes = ouvertures.filter((o) => (o.allege ?? 0) < PLINTHE).map((o) => ({ a0: o.debut, a1: o.debut + o.largeur, b0: 0, b1: PLINTHE }));
  const pl = { ...mo, moulure: "plinthe" as const }, ca = { ...mo, moulure: "cadrage" as const };
  for (const q of soustraireRect({ a0: 0, a1: L, b0: 0, b1: PLINTHE }, coupes)) pousser(boiteLocale(r, q.a0, q.a1, 0, EP_MOULURE, q.b0, q.b1, pl));
  for (const o of ouvertures) {
    const zb = o.allege ?? 0, haut = zb + o.hauteur;
    if (haut + CADRE > z1 - 0.5 && zb < 1) continue; // passage pleine hauteur : pas de cadrage
    const g0 = Math.max(0, o.debut - CADRE), d1 = Math.min(L, o.debut + o.largeur + CADRE);
    pousser(boiteLocale(r, g0, o.debut, 0, EP_MOULURE, zb, Math.min(haut + CADRE, z1), ca));
    pousser(boiteLocale(r, o.debut + o.largeur, d1, 0, EP_MOULURE, zb, Math.min(haut + CADRE, z1), ca));
    if (haut + CADRE <= z1) pousser(boiteLocale(r, g0, d1, 0, EP_MOULURE, haut, haut + CADRE, ca));
    if (o.type === "fenetre" && zb > 6) pousser(boiteLocale(r, g0, d1, -1, 1.5, zb - 1, zb, { ...mo, moulure: "rebord" })); // rebord
  }
  return out;
}
