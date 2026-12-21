/**
 * Géométrie des AMÉNAGEMENTS INTÉRIEURS (F3) : description PURE (sans three.js, testable) de ce qu'on voit dans une
 * armoire ouverte, en boîtes du PLAN (comme rendu/ouvrants.ts). Le moteur les construit avec le caisson creux, à la
 * première ouverture : fermée, l'armoire garde son rendu d'origine.
 *
 * Trois sortes de pièces :
 *  - fixes : restent dans la caisse (séparateurs, éclairage) ;
 *  - tiroirs : glissent avec un tiroir (poubelle et ses bacs, casseroles, range-épices, organisateurs du tiroir du
 *    haut) ; `remplace` = la boîte de tiroir ordinaire n'est pas construite ;
 *  - suiveurs : bougent APRÈS l'ouverture d'une porte (tiroirs à l'anglaise et du garde-manger qui sortent à moitié,
 *    tablette du mélangeur qui sort puis monte au niveau du comptoir).
 *
 * Repère local d'une face (rendu/ouvrants.ts) : u le long de la face, t perpendiculaire (0 = plan de la caisse,
 * négatif = dans l'armoire), z = hauteur. Pouces.
 */

import type { Boite } from "../build";
import { estCleAmenagement, type CleAmenagement } from "../scene/amenagements";
import { aTiroir, boiteFace, DEMI_JOINT, HAUTEUR_TIROIR, profondeurTiroir, repereFace, type BoitePlan, type Ouvrant, type RepereFace, type RolePiece } from "./ouvrants";

const P = 0.75;
const PLINTHE = 4;

export interface SuiveurAmenagement {
  /** Ouvrants qui libèrent le passage : la pièce bouge selon le MOINS ouvert d'entre eux. */
  ouvrants: string[];
  pieces: BoitePlan[];
  /** Sortie vers la pièce, en coordonnées du plan (x, y). */
  course: [number, number];
  /** Montée (z) après la sortie (tablette du mélangeur) ; 0 = sort seulement. */
  monte: number;
  /** Part de l'ouverture de la porte avant que la pièce bouge (0 … 1). */
  delai: number;
}

export interface PiecesAmenagements {
  fixes: BoitePlan[];
  /** Pièces qui glissent avec un tiroir (id de l'ouvrant → pièces, en position FERMÉE). */
  tiroirs: Map<string, BoitePlan[]>;
  /** Tiroirs dont la boîte ordinaire est remplacée (poubelle, casseroles, range-épices). */
  remplace: Set<string>;
  suiveurs: SuiveurAmenagement[];
  /** Les tablettes du caisson sont retirées (le corps de l'armoire est aménagé). */
  sansTablettes: boolean;
}

/** Cavité intérieure d'une caisse (sous le tiroir du haut s'il y en a un). */
export interface Cavite { u0: number; u1: number; t0: number; t1: number; z0: number; z1: number }

export function caviteDe(e: Boite): Cavite {
  const r = repereFace(e), D = r.prof, ztop = e.z + e.h;
  const plinthe = (e.k === "caisson") && !!e.face && e.z <= 1 && e.h >= PLINTHE + 6;
  const zb = e.z + (plinthe ? PLINTHE : 0);
  const dessous = Math.max(zb + P, r.bas);
  let plafond = ztop - P;
  if (aTiroir(e)) plafond = r.top - HAUTEUR_TIROIR - DEMI_JOINT - P;
  return { u0: r.start + P, u1: r.start + r.len - P, t0: -D + 0.6, t1: -0.4, z0: dessous, z1: plafond };
}

/** Course d'une sortie vers la pièce (plan). */
function sortie(r: RepereFace, c: number): [number, number] {
  return r.axe === "z" ? [0, r.out * c] : [r.out * c, 0];
}

/** Bac ouvert (4 parois et fond). */
function bac(B: Fab, u0: number, u1: number, t0: number, t1: number, z0: number, h: number, role: RolePiece): void {
  const e = 0.18;
  B(u0, u1, t0, t1, z0, z0 + 0.25, role);
  B(u0, u1, t0, t0 + e, z0, z0 + h, role); B(u0, u1, t1 - e, t1, z0, z0 + h, role);
  B(u0, u0 + e, t0, t1, z0, z0 + h, role); B(u1 - e, u1, t0, t1, z0, z0 + h, role);
  // rebord roulé (un peu plus large) : on lit un bac, pas une boîte
  B(u0 - 0.15, u1 + 0.15, t0 - 0.15, t0 + 0.2, z0 + h - 0.35, z0 + h, role); B(u0 - 0.15, u1 + 0.15, t1 - 0.2, t1 + 0.15, z0 + h - 0.35, z0 + h, role);
}

/** Boîte de tiroir (côtés, devant, arrière, fond) de hauteur h. */
function caisseTiroir(B: Fab, u0: number, u1: number, t0: number, t1: number, z0: number, h: number, role: RolePiece = "tiroir"): void {
  const f = 0.5;
  B(u0, u0 + f, t0, t1, z0, z0 + h, role); B(u1 - f, u1, t0, t1, z0, z0 + h, role);
  B(u0 + f, u1 - f, t0, t0 + f, z0, z0 + h, role); B(u0 + f, u1 - f, t1 - f, t1, z0, z0 + h, role);
  B(u0 + f, u1 - f, t0 + f, t1 - f, z0, z0 + 0.25, role);
}

type Fab = (u0: number, u1: number, t0: number, t1: number, z0: number, z1: number, role: RolePiece) => void;
function fabrique(r: RepereFace, out: BoitePlan[]): Fab {
  return (u0, u1, t0, t1, z0, z1, role) => {
    if (u1 - u0 > 0.01 && t1 - t0 > 0.01 && z1 - z0 > 0.01) out.push(boiteFace(r, u0, u1, t0, t1, z0, z1, role));
  };
}

/** Aménagements d'une boîte (clés connues seulement). */
export function amenagementsBoite(e: Boite): CleAmenagement[] {
  return (e.amenagements ?? []).filter(estCleAmenagement);
}

/**
 * Pièces des aménagements d'une armoire. `ouvrants` : ses façades (rendu/ouvrants.ts facadesDe ou ouvrantsSimples) ;
 * la façade du bas (`:p<i>`) et le tiroir du haut (`:t0`) y sont retrouvés par leur identifiant.
 */
export function piecesAmenagements(e: Boite, ouvrants: Ouvrant[]): PiecesAmenagements {
  const res: PiecesAmenagements = { fixes: [], tiroirs: new Map(), remplace: new Set(), suiveurs: [], sansTablettes: false };
  const liste = amenagementsBoite(e);
  if (!liste.length || Math.min(e.w, e.d) < 3) return res;
  const r = repereFace(e), c = caviteDe(e), D = r.prof;
  const portes = ouvrants.filter((o) => o.genre === "porte").map((o) => o.id);
  const bas = ouvrants.filter((o) => /:p\d+$/.test(o.id));
  const tiroirHaut = ouvrants.find((o) => /:t0$/.test(o.id));
  const H = c.z1 - c.z0, L = c.u1 - c.u0;
  const dansTiroir = (id: string, f: (B: Fab) => void, remplace = false) => {
    const out = res.tiroirs.get(id) ?? [];
    f(fabrique(r, out));
    res.tiroirs.set(id, out);
    if (remplace) res.remplace.add(id);
  };
  const suiveur = (ids: string[], f: (B: Fab) => void, course: number, monte = 0, delai = 0.45) => {
    if (!ids.length) return;
    const out: BoitePlan[] = [];
    f(fabrique(r, out));
    res.suiveurs.push({ ouvrants: ids, pieces: out, course: sortie(r, course), monte, delai });
  };

  for (const k of liste) {
    switch (k) {
      case "poubelle2":
      case "poubelle3": {
        const o = bas[0];
        if (!o || o.genre !== "tiroir") break;
        res.sansTablettes = true;
        dansTiroir(o.id, (B) => {
          const u0 = c.u0 + 0.5, u1 = c.u1 - 0.5, t0 = c.t0 + 0.4, t1 = -0.9, z0 = c.z0 + 0.4;
          B(u0, u1, t0, t1, z0, z0 + 0.6, "tiroir"); // plateau
          B(u0, u1, t0, t0 + 0.6, z0, z0 + 6, "tiroir"); // dos
          const hb = Math.max(8, Math.min(H - 3, 19)), zt = z0 + 0.6 + hb - 0.4;
          // glissières et cadre qui tient les bacs par le rebord
          B(u0, u0 + 0.4, t0, t1, z0 + 0.6, z0 + 1.4, "grille"); B(u1 - 0.4, u1, t0, t1, z0 + 0.6, z0 + 1.4, "grille");
          B(u0, u0 + 0.3, t0, t1, zt, zt + 0.3, "grille"); B(u1 - 0.3, u1, t0, t1, zt, zt + 0.3, "grille");
          const g = 0.5, tm = (t0 + 0.8 + t1) / 2, ub = u0 + 0.6, ue = u1 - 0.6, zb = z0 + 0.6;
          // devant : poubelle ; derrière : recyclage (deux bacs côte à côte pour 3 bacs)
          bac(B, ub, ue, tm + g / 2, t1 - 0.3, zb, hb - 0.6, "plastique");
          if (k === "poubelle2") bac(B, ub, ue, t0 + 0.8, tm - g / 2, zb, hb - 0.6, "recyclage");
          else {
            const um = (ub + ue) / 2;
            bac(B, ub, um - g / 2, t0 + 0.8, tm - g / 2, zb, hb - 0.6, "recyclage");
            bac(B, um + g / 2, ue, t0 + 0.8, tm - g / 2, zb, hb - 0.6, "recyclage");
          }
        }, true);
        break;
      }
      case "casseroles": {
        const o = bas[0];
        if (!o || o.genre !== "tiroir") break;
        res.sansTablettes = true;
        dansTiroir(o.id, (B) => {
          const u0 = c.u0 + 0.5, u1 = c.u1 - 0.5, t0 = -profondeurTiroir(e), t1 = -0.5, z0 = c.z0 + 0.4;
          const hs = Math.max(6, Math.min(H - 2, 11));
          caisseTiroir(B, u0, u1, t0, t1, z0, hs);
          // séparateurs de couvercles : lames verticales parallèles à la façade, au fond du tiroir
          const n = 5, ta = t0 + 1, pas = 1.6;
          for (let i = 0; i < n; i++) B(u0 + 1, u0 + (u1 - u0) * 0.55, ta + i * pas, ta + i * pas + 0.12, z0 + 0.25, z0 + hs - 0.8, "grille");
          B(u0 + 1, u0 + 1.4, ta, ta + (n - 1) * pas + 0.12, z0 + 0.25, z0 + hs - 0.8, "grille");
          // deux casseroles devant
          const d = Math.min(9, (u1 - u0) / 2 - 1.5), tc = t1 - 1.5 - d;
          if (d > 4) {
            bac(B, u0 + 1, u0 + 1 + d, tc, tc + d, z0 + 0.25, Math.min(5.5, hs - 1.5), "grille");
            bac(B, u1 - 1 - d, u1 - 1, tc, tc + d, z0 + 0.25, Math.min(4, hs - 2), "grille");
          }
        }, true);
        break;
      }
      case "rangeEpices": {
        const o = bas[0];
        if (!o || o.genre !== "tiroir") break;
        res.sansTablettes = true;
        dansTiroir(o.id, (B) => {
          const u0 = c.u0 + 0.4, u1 = c.u1 - 0.4, t0 = c.t0 + 0.4, t1 = -0.9, z0 = c.z0 + 0.3, z1 = c.z1 - 0.5;
          const um = (u0 + u1) / 2;
          // fond, panneau central (les étagères de chaque côté) et barre du haut : on voit les pots d'en haut
          B(u0, u1, t0, t1, z0, z0 + 0.6, "tiroir"); B(um - 0.6, um + 0.6, t0, t1, z1 - 0.8, z1, "grille");
          B(um - 0.25, um + 0.25, t0, t1, z0, z1, "tiroir");
          B(u0, u1, t0, t0 + 0.6, z0, z1, "tiroir");
          const n = Math.max(2, Math.floor((z1 - z0 - 2) / 5.5));
          for (let i = 0; i < n; i++) {
            const zz = z0 + 1.2 + ((z1 - z0 - 2.5) * i) / n;
            for (const [a, b] of [[u0, um - 0.25], [um + 0.25, u1]] as const) {
              B(a, b, t0 + 0.6, t1, zz, zz + 0.3, "grille");
              // rebord de la tablette (côté extérieur) et pots d'épices
              const ext = a === u0 ? a : b - 0.15;
              B(ext, ext + 0.15, t0 + 0.6, t1, zz, zz + 1.6, "grille");
              const w = Math.min(1.7, b - a - 0.6);
              if (w < 0.8) continue;
              const nb = Math.max(1, Math.floor((t1 - t0 - 1.4) / 2.1));
              for (let j = 0; j < nb; j++) {
                const tt = t0 + 1 + j * 2.1, ua = a + (b - a - w) / 2;
                B(ua, ua + w, tt, tt + 1.7, zz + 0.3, zz + 3.4, "verreClair");
                B(ua, ua + w, tt, tt + 1.7, zz + 3.4, zz + 4, j % 3 === 0 ? "fonce" : j % 3 === 1 ? "recyclage" : "plastique");
              }
            }
          }
        }, true);
        break;
      }
      case "tiroirsAnglaise":
      case "gardeManger": {
        res.sansTablettes = true;
        const n = k === "gardeManger" ? Math.max(3, Math.min(6, Math.floor(H / 13))) : H >= 20 ? 3 : 2;
        const hs = k === "gardeManger" ? 4 : 3.5;
        for (let i = 0; i < n; i++) {
          const z0 = c.z0 + 0.6 + ((H - hs - 1.5) * i) / Math.max(1, n - 1);
          // le plus haut sort le plus (comme on les tire à la main)
          const part = n === 1 ? 0.55 : 0.3 + (0.3 * i) / (n - 1);
          suiveur(portes, (B) => {
            const u0 = c.u0 + 0.6, u1 = c.u1 - 0.6, t0 = c.t0 + 0.5, t1 = c.t1 - 0.5;
            B(c.u0, u0, t0, t1, z0, z0 + 0.6, "grille"); B(u1, c.u1, t0, t1, z0, z0 + 0.6, "grille"); // glissières
            caisseTiroir(B, u0, u1, t0, t1, z0, hs);
            if (k === "gardeManger") {
              // quelques boîtes de denrées
              const w = Math.min(3, (u1 - u0) / 5);
              for (let j = 0; j < 3; j++) { const ua = u0 + 1 + j * (w + 0.8); if (ua + w < u1 - 1) B(ua, ua + w, t1 - 7, t1 - 1.5, z0 + 0.25, z0 + 0.25 + 6 + j, j === 1 ? "recyclage" : "plastique"); }
            }
          }, D * part);
        }
        break;
      }
      case "separateurs": {
        res.sansTablettes = true;
        const n = Math.max(2, Math.round(L / 4.5));
        for (let i = 1; i < n; i++) {
          const u = c.u0 + (L * i) / n;
          res.fixes.push(boiteFace(r, u - 0.25, u + 0.25, c.t0 + 0.4, c.t1 - 1, c.z0, c.z1 - 0.6, "tiroir"));
          // une plaque à biscuits debout dans une fente sur deux
          if (i % 2 === 1 && i < n - 1) res.fixes.push(boiteFace(r, u + 0.9, u + 1.05, c.t0 + 1.2, c.t1 - 3, c.z0 + 0.3, c.z0 + Math.min(H - 2, 17), "grille"));
        }
        break;
      }
      case "mixerLift": {
        res.sansTablettes = true;
        const zp = c.z0 + H * 0.3, ztop = e.z + e.h;
        // monte jusqu'au dessus de la caisse (sous le comptoir de 1,5 po : la tablette arrive au niveau du comptoir)
        const monte = Math.max(0, ztop + 1.5 - (zp + 0.75));
        suiveur(portes, (B) => {
          const u0 = c.u0 + 1, u1 = c.u1 - 1, t0 = c.t0 + 1.5, t1 = c.t1 - 1;
          B(u0, u1, t0, t1, zp, zp + 0.75, "tiroir");
          // bras du mécanisme (vers les côtés de la caisse)
          B(c.u0, u0, t0 + 3, t0 + 5, zp - 6, zp + 0.5, "grille"); B(u1, c.u1, t0 + 3, t0 + 5, zp - 6, zp + 0.5, "grille");
          // batteur sur socle : socle, colonne, tête, bol
          const um = (u0 + u1) / 2, z = zp + 0.75;
          B(um - 3.5, um + 3.5, t0 + 1, t0 + 11, z, z + 2, "fonce");
          B(um - 1.3, um + 1.3, t0 + 1, t0 + 3.5, z + 2, z + 11, "fonce");
          B(um - 1.6, um + 1.6, t0 + 1, t0 + 11, z + 11, z + 14, "fonce");
          bac(B, um - 3.2, um + 3.2, t0 + 4.5, t0 + 10.5, z + 2, 5.5, "grille");
        }, D * 0.55, monte, 0.5);
        break;
      }
      case "ustensiles":
      case "couteaux": {
        if (!tiroirHaut) break;
        const o = tiroirHaut, Dt = profondeurTiroir(e);
        dansTiroir(o.id, (B) => {
          const u0 = Math.max(o.a, r.start + P) + 1.1, u1 = Math.min(o.b, r.start + r.len - P) - 1.1, t0 = -Dt + 1, t1 = -1, z0 = o.z0 + 0.75;
          if (u1 - u0 < 4) return;
          if (k === "ustensiles") {
            const h = 2.2, um = u0 + (u1 - u0) * 0.38;
            B(u0, u1, t0, t1, z0, z0 + 0.25, "tiroir");
            B(um - 0.2, um + 0.2, t0, t1, z0, z0 + h, "tiroir");
            const n = 3;
            for (let i = 1; i < n; i++) { const t = t0 + ((t1 - t0) * i) / n; B(u0, um, t - 0.2, t + 0.2, z0, z0 + h, "tiroir"); }
            B(um, u1, (t0 + t1) / 2 - 0.2, (t0 + t1) / 2 + 0.2, z0, z0 + h, "tiroir");
            // ustensiles couchés (manches foncés, tiges d'inox)
            for (let i = 0; i < 4; i++) {
              const u = u0 + 1 + i * Math.min(1.6, (um - u0 - 2) / 4);
              B(u, u + 0.35, t0 + 1, t0 + 5, z0 + 0.3, z0 + 0.6, "grille"); B(u, u + 0.45, t0 + 5, t0 + 9, z0 + 0.3, z0 + 0.7, "fonce");
            }
          } else {
            // bloc à couteaux couché : fentes en travers, lames d'inox et manches foncés
            const ub = Math.min(u1, u0 + Math.max(6, (u1 - u0) * 0.55));
            B(u0, ub, t0, t1, z0, z0 + 2.2, "tiroir");
            const n = Math.max(3, Math.floor((ub - u0 - 1) / 1.1));
            for (let i = 0; i < n; i++) {
              const u = u0 + 0.8 + i * 1.1;
              B(u, u + 0.08, t0 + 2, t0 + 11, z0 + 1.6, z0 + 2.35, "grille");
              B(u - 0.25, u + 0.33, t0 + 11, Math.min(t1 - 0.5, t0 + 16), z0 + 2.2, z0 + 3, "fonce");
            }
          }
        });
        break;
      }
      case "eclairage": {
        // ruban DEL sous le dessus (ou sous la traverse du tiroir), vers l'avant
        res.fixes.push(boiteFace(r, c.u0 + 0.8, c.u1 - 0.8, -2.6, -1.4, c.z1 - 0.25, c.z1, "lampe"));
        if (e.k !== "caisson") res.fixes.push(boiteFace(r, c.u0, c.u0 + 0.25, -2.6, -1.4, c.z0 + 2, c.z1 - 2, "lampe"));
        break;
      }
    }
  }
  return res;
}

/**
 * Position d'un suiveur pour une ouverture `e` (0 … 1, déjà adoucie) : sortie puis montée. Renvoie le déplacement
 * (plan x, plan y, z).
 */
export function positionSuiveur(s: Pick<SuiveurAmenagement, "course" | "monte" | "delai">, e: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, (e - s.delai) / Math.max(0.01, 1 - s.delai)));
  const sortieK = s.monte > 0 ? Math.min(1, k * 2) : k;
  const monteK = s.monte > 0 ? Math.max(0, k * 2 - 1) : 0;
  return [s.course[0] * sortieK, s.course[1] * sortieK, s.monte * monteK];
}
