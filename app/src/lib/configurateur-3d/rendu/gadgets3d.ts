/**
 * Dessin 3D des GADGETS de cuisine (scene/gadgets.ts, build/gadgets-modules.ts) : modèles faits en code, posés dans
 * le repère local de leur module (s le long, t vers la pièce, z en hauteur), et ce qui bouge :
 *  - robinet de remplissage : bras articulé replié contre le mur, qui se déplie au-dessus de la cuisson ;
 *  - prises escamotables : tour qui se lève du comptoir de l'îlot ;
 *  - cellier / frigo à boissons : porte vitrée qui s'ouvre, bouteilles couchées ou canettes, lumière intérieure ;
 *  - tiroir micro-ondes / réchaud : tiroir qui sort ;
 *  - garage à électros : porte relevante (bascule vers le haut) ou rideau (lattes qui montent et rentrent) ;
 *  - station café : portes escamotables (pivotent puis rentrent dans l'armoire), tablette de la machine qui sort ;
 *  - évier atelier : planche qui glisse sur les rebords ;
 *  - tiroir de recharge : appareils et bloc USB DANS le 1er tiroir (ajoutés au groupe du tiroir par le moteur) ;
 *  - robinet sans contact, robinet d'appoint (eau filtrée / bouillante + réservoir sous l'évier), savon, broyeur,
 *    barre de prises : fixes.
 * Chaque ouvrant a l'identifiant « <id du gadget>:g » ; t = 0 fermé … 1 ouvert (le moteur anime).
 * ⚠️ Importe three.js : chargé seulement par moteur.ts (import différé).
 */

import * as THREE from "three";
import type { Boite, GadgetBoite } from "../build";
import type { Materiau } from "../scene/schema";
import type { Ouvrant } from "./ouvrants";

export interface ContexteGadget3d {
  materiau: (m: Materiau, zone?: string) => THREE.Material;
  realiste: boolean;
}

export interface OuvrantGadget {
  o: Ouvrant;
  groupe: THREE.Group;
  /** Applique l'ouverture e (0 … 1, déjà adoucie) ; toujours vrai (remplace le mouvement standard). */
  anime: (e: number) => boolean;
}

export interface Gadget3d {
  /** Modèle posé dans le monde (à ajouter au groupe du moteur). */
  objet: THREE.Group;
  ouvrants: OuvrantGadget[];
  /** Tiroir de recharge : contenu à mettre dans le groupe du tiroir `tiroir` (sinon : laissé dans `objet`). */
  tiroir?: { id: string; contenu: THREE.Group };
}

/** Matériaux propres aux gadgets (bouteilles, canettes, lumière…). */
const PERSO: Record<string, THREE.MeshStandardMaterialParameters & { verre?: boolean }> = {
  led: { color: 0xffffff, emissive: 0xfff1d8, emissiveIntensity: 2.4 },
  ledBleue: { color: 0x0b1a2a, emissive: 0x5ab0ff, emissiveIntensity: 1.4 },
  verreVin: { color: 0x1d3b22, roughness: 0.15, metalness: 0.1 },
  verreRouge: { color: 0x4a0d17, roughness: 0.15, metalness: 0.1 },
  etiquette: { color: 0xefe6d2, roughness: 0.8 },
  capsule: { color: 0x7a1020, roughness: 0.4, metalness: 0.3 },
  canetteRouge: { color: 0xc4182a, roughness: 0.3, metalness: 0.6 },
  canetteArgent: { color: 0xd4d8dc, roughness: 0.25, metalness: 0.8 },
  canetteBleue: { color: 0x1f4fa8, roughness: 0.3, metalness: 0.6 },
  biere: { color: 0x5a3410, roughness: 0.15, metalness: 0.1 },
  interieur: { color: 0x2a2b2e, roughness: 0.6 },
  interieurClair: { color: 0xd9dadc, roughness: 0.5 },
  vitre: { color: 0x9fb0b4, roughness: 0.05, transparent: true, opacity: 0.28, verre: true },
  tablette: { color: 0xe8f0f2, roughness: 0.05, transparent: true, opacity: 0.45, verre: true },
  plastique: { color: 0xf4f4f2, roughness: 0.55 },
  ecran: { color: 0x0a0c10, roughness: 0.1, metalness: 0.3 },
  ceramique: { color: 0xfbfaf6, roughness: 0.35 },
  cafe: { color: 0x1c1d20, roughness: 0.35, metalness: 0.2 },
  rouge: { color: 0xd4471f, roughness: 0.4, emissive: 0x5a1000, emissiveIntensity: 0.4 },
  translucide: { color: 0xe9eef0, roughness: 0.2, transparent: true, opacity: 0.6 },
};

/** Fabrique d'un gadget : pièces en coordonnées locales (s, t, z) → three (x, y, z) dans un groupe tourné. */
class Fab {
  readonly racine = new THREE.Group();
  readonly sgn: 1 | -1;
  private persos = new Map<string, THREE.MeshStandardMaterial>();
  constructor(readonly ctx: ContexteGadget3d, readonly b: Boite, readonly g: GadgetBoite) {
    const [ux, uy] = g.u, [nx, ny] = g.n;
    this.racine.position.set(g.o[0], 0, g.o[1]);
    this.racine.rotation.y = Math.atan2(-uy, ux);
    this.sgn = -uy * nx + ux * ny >= 0 ? 1 : -1;
  }
  /** Position locale three d'un point (s, t, z). */
  p(s: number, t: number, z: number): THREE.Vector3 { return new THREE.Vector3(s, z, this.sgn * t); }
  mat(m: Materiau): THREE.Material { return this.ctx.materiau(m, this.b.zone); }
  perso(cle: keyof typeof PERSO): THREE.MeshStandardMaterial {
    let m = this.persos.get(cle);
    if (!m) {
      const { verre, ...p } = PERSO[cle];
      m = new THREE.MeshStandardMaterial(p);
      m.userData = { lumineux: true, ...(verre ? { verre: true } : {}) };
      this.persos.set(cle, m);
    }
    return m;
  }
  private poser(mesh: THREE.Mesh, parent: THREE.Object3D, m: string, ouvrant?: string): THREE.Mesh {
    mesh.castShadow = !(mesh.material as THREE.Material).transparent;
    mesh.receiveShadow = true;
    mesh.userData = { zone: this.b.zone, m, module: this.b.module, estMur: false, ...(ouvrant ? { ouvrant } : {}) };
    parent.add(mesh);
    return mesh;
  }
  /** Boîte locale (bornes s, t, z) ; `origine` = position du parent dans le repère local (pièces d'un groupe mobile). */
  boite(parent: THREE.Object3D, s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, mat: THREE.Material, m = "inox", origine?: THREE.Vector3, ouvrant?: string): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.02, s1 - s0), Math.max(0.02, z1 - z0), Math.max(0.02, t1 - t0)), mat);
    mesh.position.copy(this.p((s0 + s1) / 2, (t0 + t1) / 2, (z0 + z1) / 2));
    if (origine) mesh.position.sub(origine);
    return this.poser(mesh, parent, m, ouvrant);
  }
  /** Cylindre d'axe z (vertical), s (le long) ou t (vers la pièce), centré en (s, t, z). */
  cyl(parent: THREE.Object3D, axe: "z" | "s" | "t", s: number, t: number, z: number, r: number, long: number, mat: THREE.Material, m = "inox", origine?: THREE.Vector3, ouvrant?: string, r2 = r): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(r2, r, long, this.ctx.realiste ? 24 : 12);
    if (axe === "s") geo.rotateZ(-Math.PI / 2);
    if (axe === "t") geo.rotateX(this.sgn * Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(this.p(s, t, z));
    if (origine) mesh.position.sub(origine);
    return this.poser(mesh, parent, m, ouvrant);
  }
  /** Groupe mobile placé au point local (s, t, z). */
  pivot(s: number, t: number, z: number, parent: THREE.Object3D = this.racine): THREE.Group {
    const g = new THREE.Group();
    g.position.copy(this.p(s, t, z));
    parent.add(g);
    return g;
  }
}

const ouvrantDe = (g: GadgetBoite, genre: Ouvrant["genre"] = "tiroir"): Ouvrant => ({ id: `${g.id}:g`, genre, facade: "tiroir", i: 0, a: g.s0, b: g.s1, z0: g.z0, z1: g.z1 });
const DEG = Math.PI / 180;

/** Construit le modèle d'un gadget (boîte portant `gadget`). */
export function construireGadget3d(ctx: ContexteGadget3d, b: Boite): Gadget3d {
  const g = b.gadget!;
  const f = new Fab(ctx, b, g);
  const R = f.racine;
  const out: Gadget3d = { objet: R, ouvrants: [] };
  const id = `${g.id}:g`;
  const inox = f.mat("inox"), noir = f.mat("noir"), metal = f.mat("poignees");
  switch (g.genre) {
    // ---------------------------------------------------------------- robinet de remplissage
    case "potFiller": {
      const c = g.s0 + 2, z = 55;
      f.cyl(R, "t", c, 0.3, z, 1.4, 0.6, metal, "poignees");
      f.cyl(R, "t", c, 1.6, z, 0.55, 2, metal, "poignees");
      const p1 = f.pivot(c, 2.7, z);
      const o1 = p1.position.clone();
      f.cyl(p1, "z", c, 2.7, z + 0.4, 0.8, 1.8, metal, "poignees", o1, id);
      f.cyl(p1, "s", c + 5, 2.7, z, 0.45, 10, metal, "poignees", o1, id);
      f.boite(p1, c - 0.3, c + 0.3, 2.4, 3.0, z + 1.3, z + 3.2, metal, "poignees", o1, id); // levier
      const p2 = f.pivot(c + 10, 2.7, z, p1);
      p2.position.sub(o1);
      const o2 = o1.clone().add(p2.position);
      f.cyl(p2, "z", c + 10, 2.7, z + 0.6, 0.7, 1.8, metal, "poignees", o2, id);
      f.cyl(p2, "s", c + 5, 2.7, z + 1.2, 0.4, 10, metal, "poignees", o2, id);
      f.cyl(p2, "z", c, 2.7, z, 0.4, 2.6, metal, "poignees", o2, id);
      f.cyl(p2, "z", c, 2.7, z - 1.4, 0.5, 0.5, metal, "poignees", o2, id);
      const phi = -f.sgn * Math.PI / 2;
      out.ouvrants.push({ o: ouvrantDe(g, "porte"), groupe: p1, anime: (e) => { p1.rotation.y = phi * e; p2.rotation.y = phi * e; return true; } });
      break;
    }
    // ---------------------------------------------------------------- prise escamotable
    case "prise": {
      const s = (g.s0 + g.s1) / 2, t = (g.t0 + g.t1) / 2, top = g.z0 + 0.4, H = 6.8;
      f.cyl(R, "z", s, t, top + 0.06, 1.5, 0.12, inox, "inox");
      const tour = f.pivot(s, t, top);
      const o = tour.position.clone();
      f.cyl(tour, "z", s, t, top - H / 2 + 0.1, 1.2, H, inox, "inox", o, id);
      f.cyl(tour, "z", s, t, top + 0.12, 1.25, 0.16, noir, "noir", o, id);
      for (const sg of [-1, 1]) {
        // deux prises par côté (plaques blanches, fentes noires)
        for (const dz of [-2.1, -4.6]) {
          const tt = t + sg * 1.18;
          f.boite(tour, s - 0.75, s + 0.75, tt - 0.06, tt + 0.06, top + dz - 0.9, top + dz + 0.9, f.perso("plastique"), "blanc", o, id);
          for (const ds of [-0.25, 0.25]) f.boite(tour, s + ds - 0.04, s + ds + 0.04, tt - (sg > 0 ? 0 : 0.09), tt + (sg > 0 ? 0.09 : 0), top + dz - 0.05, top + dz + 0.35, noir, "noir", o, id);
        }
      }
      out.ouvrants.push({ o: ouvrantDe(g), groupe: tour, anime: (e) => { tour.position.y = o.y + H * e; return true; } });
      break;
    }
    // ---------------------------------------------------------------- tiroir de recharge (contenu du tiroir)
    case "recharge": {
      const C = new THREE.Group();
      R.add(C);
      const { s0, s1, t0, t1, z0 } = g;
      f.boite(C, s0, s1, t0, t0 + 1.4, z0, z0 + 1.6, noir, "noir");
      const n = Math.max(2, Math.min(6, Math.floor((s1 - s0) / 2.5)));
      for (let i = 0; i < n; i++) { const s = s0 + ((i + 0.5) * (s1 - s0)) / n; f.boite(C, s - 0.3, s + 0.3, t0 + 1.4, t0 + 1.46, z0 + 0.6, z0 + 1, f.perso("ledBleue"), "noir"); }
      // séparateurs et appareils couchés
      const larg = s1 - s0, places = larg >= 14 ? 3 : 2;
      for (let i = 0; i < places; i++) {
        const a = s0 + (i * larg) / places + 0.4, z = (i + 1) * larg / places + s0 - 0.4;
        if (i) f.boite(C, a - 0.6, a - 0.4, t0 + 2, t1, z0, z0 + 2, f.mat("bois"), "bois");
        const tab = i === places - 1 && larg >= 14;
        const w = Math.min(z - a - 0.4, tab ? 7.5 : 3), lg = Math.min(t1 - t0 - 3, tab ? 10 : 6);
        const sc = (a + z) / 2, tc = t0 + 2.5 + lg / 2;
        f.boite(C, sc - w / 2, sc + w / 2, tc - lg / 2, tc + lg / 2, z0, z0 + 0.35, f.perso("cafe"), "noir");
        f.boite(C, sc - w / 2 + 0.15, sc + w / 2 - 0.15, tc - lg / 2 + 0.2, tc + lg / 2 - 0.2, z0 + 0.35, z0 + 0.38, f.perso("ecran"), "noir");
        f.boite(C, sc - 0.08, sc + 0.08, t0 + 1.4, tc - lg / 2, z0 + 0.1, z0 + 0.26, f.perso("plastique"), "blanc"); // câble
      }
      out.tiroir = g.tiroir ? { id: g.tiroir, contenu: C } : undefined;
      break;
    }
    // ---------------------------------------------------------------- cellier à vin / frigo à boissons
    case "refroidisseur": {
      const { s1: L, t1: D, z0, z1 } = g;
      const ep = 0.7, bas = z0 + 3.5, haut = z1 - 0.3;
      const int = f.perso("interieur");
      // corps et cadre de la porte au fini des électroménagers (b.m : inox, noir mat, blanc), poignée en inox
      const corps = f.mat(b.m), mc = b.m;
      // caisse (côtés, dessus, fond, dos) et grille du bas
      f.boite(R, 0, ep, 0, D, z0, z1, corps, mc);
      f.boite(R, L - ep, L, 0, D, z0, z1, corps, mc);
      f.boite(R, ep, L - ep, 0, D, z1 - ep, z1, corps, mc);
      f.boite(R, ep, L - ep, 0, D - 0.5, bas - 0.5, bas, int, "noir");
      f.boite(R, ep, L - ep, 0, 1, bas, z1 - ep, int, "noir");
      f.boite(R, ep, L - ep, ep, 1.4, bas, z1 - ep, int, "noir");
      f.boite(R, 0.3, L - 0.3, D - 0.6, D, z0 + 0.4, bas - 0.6, noir, "noir");
      for (let s = 1.2; s < L - 1; s += 1.1) f.boite(R, s, s + 0.4, D - 0.02, D + 0.02, z0 + 0.9, bas - 1.1, inox, "inox");
      // lumière intérieure (toujours allumée : on voit les bouteilles derrière la vitre)
      f.boite(R, ep + 0.8, L - ep - 0.8, D - 5, D - 4.4, z1 - ep - 0.4, z1 - ep, f.perso("led"), "blanc");
      const T = D - 2.2;
      if (g.variante === "boissons") {
        const niveaux = [bas + 0.2, bas + 10.4, bas + 20.4].filter((zz) => zz < z1 - 6);
        const sortes = ["canetteRouge", "canetteArgent", "canetteBleue"] as const;
        niveaux.forEach((zz, j) => {
          f.boite(R, ep, L - ep, 1.4, T, zz, zz + 0.25, f.perso("tablette"), "verre");
          const nCol = Math.max(1, Math.floor((L - 2 * ep) / 2.9));
          for (let i = 0; i < nCol; i++) {
            const s = ep + 1.45 + i * ((L - 2 * ep - 2.9) / Math.max(1, nCol - 1 || 1));
            for (const t of [T - 2, T - 5.2, T - 8.4]) {
              if (j === niveaux.length - 1 && (i + Math.round(t)) % 3 === 0) {
                f.cyl(R, "z", s, t, zz + 0.25 + 3.4, 1.15, 6.8, f.perso("biere"), "verre");
                f.cyl(R, "z", s, t, zz + 0.25 + 7.6, 0.4, 1.6, f.perso("biere"), "verre");
              } else f.cyl(R, "z", s, t, zz + 0.25 + 2.4, 1.3, 4.8, f.perso(sortes[(i + j + Math.round(t)) % 3]), "inox");
            }
          }
        });
      } else {
        // bouteilles couchées, goulot vers la porte, sur des tablettes en bois
        const pas = 3.6, nCol = Math.max(1, Math.floor((L - 2 * ep) / 3.4));
        const larg = (L - 2 * ep) / nCol;
        for (let zz = bas + 0.3; zz + 3.4 < z1 - ep - 0.6; zz += pas) {
          f.boite(R, ep, L - ep, T - 1, T - 0.3, zz, zz + 0.5, f.mat("bois"), "bois");
          f.boite(R, ep, L - ep, 2, 2.6, zz, zz + 0.5, f.mat("bois"), "bois");
          for (let i = 0; i < nCol; i++) {
            const s = ep + larg * (i + 0.5), zc = zz + 0.5 + 1.5;
            const vin = f.perso((i + Math.round(zz)) % 3 === 0 ? "verreRouge" : "verreVin");
            f.cyl(R, "t", s, T - 7.5, zc, 1.5, 9, vin, "verre");
            f.cyl(R, "t", s, T - 2.2, zc, 1.2, 2.6, vin, "verre", undefined, undefined, 0.55);
            f.cyl(R, "t", s, T - 0.6, zc, 0.6, 0.8, f.perso("capsule"), "noir");
            f.cyl(R, "t", s, T - 5.5, zc, 1.52, 2.6, f.perso("etiquette"), "blanc");
          }
        }
      }
      // porte vitrée (charnière au début), poignée verticale
      const porte = f.pivot(0, D, 0);
      const o = porte.position.clone();
      const cadre = 1.5, zt = haut, zb = bas;
      f.boite(porte, 0.05, cadre, 0, 1.1, zb, zt, corps, mc, o, id);
      f.boite(porte, L - cadre, L - 0.05, 0, 1.1, zb, zt, corps, mc, o, id);
      f.boite(porte, cadre, L - cadre, 0, 1.1, zt - cadre, zt, corps, mc, o, id);
      f.boite(porte, cadre, L - cadre, 0, 1.1, zb, zb + cadre, corps, mc, o, id);
      f.boite(porte, cadre, L - cadre, 0.4, 0.7, zb + cadre, zt - cadre, f.perso("vitre"), "verre", o, id);
      f.cyl(porte, "z", L - 2.4, 2.1, (zb + zt) / 2, 0.38, Math.min(20, zt - zb - 6), inox, "inox", o, id);
      for (const dz of [-1, 1]) f.boite(porte, L - 2.75, L - 2.05, 1.1, 2.1, (zb + zt) / 2 + dz * (Math.min(20, zt - zb - 6) / 2 - 0.4) - 0.35, (zb + zt) / 2 + dz * (Math.min(20, zt - zb - 6) / 2 - 0.4) + 0.35, inox, "inox", o, id);
      const phi = -f.sgn * 100 * DEG;
      out.ouvrants.push({ o: ouvrantDe(g, "porte"), groupe: porte, anime: (e) => { porte.rotation.y = phi * e; return true; } });
      break;
    }
    // ---------------------------------------------------------------- tiroir micro-ondes / réchaud
    case "tiroirElectro": {
      const { s1: L, t1: D, z0, z1 } = g;
      const micro = g.variante !== "rechaud";
      const int = f.perso(micro ? "interieurClair" : "interieur");
      f.boite(R, 0, L, 0, D, z0, z0 + 0.5, f.mat("armoiresBas"), "armoiresBas");
      f.boite(R, 0, 0.6, 0, D, z0, z1, int, "noir");
      f.boite(R, L - 0.6, L, 0, D, z0, z1, int, "noir");
      f.boite(R, 0.6, L - 0.6, 0, 1, z0, z1, int, "noir");
      f.boite(R, 0.6, L - 0.6, 0, D - 1, z1 - 0.6, z1, int, "noir");
      const tir = f.pivot(0, 0, 0);
      const o = tir.position.clone();
      const larg = L - 3, prof = Math.min(16, D - 4);
      // façade
      // façade au fini des électroménagers (b.m)
      f.boite(tir, 0.1, L - 0.1, D, D + 0.8, z0 + 0.15, z1 - 0.15, f.mat(b.m), b.m, o, id);
      if (micro) {
        f.boite(tir, 0.1, L - 0.1, D + 0.8, D + 0.86, z1 - 2.6, z1 - 0.3, f.perso("ecran"), "noir", o, id);
        f.boite(tir, L / 2 - 1.6, L / 2 + 1.6, D + 0.86, D + 0.9, z1 - 1.9, z1 - 1.1, f.perso("ledBleue"), "noir", o, id);
        f.boite(tir, L / 2 - 4, L / 2 + 4, D + 0.8, D + 0.86, z1 - 4.2, z1 - 3.6, noir, "noir", o, id);
      } else {
        f.cyl(tir, "s", L / 2, D + 1.9, z1 - 2.6, 0.38, L - 6, inox, "inox", o, id);
        for (const ds of [-(L - 7) / 2, (L - 7) / 2]) f.boite(tir, L / 2 + ds - 0.3, L / 2 + ds + 0.3, D + 0.8, D + 1.9, z1 - 2.95, z1 - 2.25, inox, "inox", o, id);
      }
      // boîte du tiroir et ce qu'il contient
      const zf = z0 + 1.2, zh = z1 - (micro ? 3 : 2.5);
      f.boite(tir, 1.5, 1.5 + larg, D - prof, D, zf, zf + 0.4, int, "noir", o, id);
      f.boite(tir, 1.5, 2, D - prof, D, zf, zh, int, "noir", o, id);
      f.boite(tir, 1 + larg, 1.5 + larg, D - prof, D, zf, zh, int, "noir", o, id);
      f.boite(tir, 1.5, 1.5 + larg, D - prof, D - prof + 0.5, zf, zh, int, "noir", o, id);
      if (micro) {
        f.cyl(tir, "z", L / 2, D - prof / 2, zf + 1.6, 3.2, 2.4, f.perso("ceramique"), "blanc", o, id, 3.8);
      } else {
        for (const ds of [-larg / 4, larg / 4]) {
          f.cyl(tir, "z", L / 2 + ds, D - prof / 2, zf + 1.5, 3, 2.2, f.perso("ceramique"), "blanc", o, id);
          f.cyl(tir, "z", L / 2 + ds, D - prof / 2, zf + 2.9, 2.7, 0.6, inox, "inox", o, id, 1.2);
        }
      }
      const course = prof - 1;
      out.ouvrants.push({ o: ouvrantDe(g), groupe: tir, anime: (e) => { tir.position.z = o.z + f.sgn * course * e; return true; } });
      break;
    }
    // ---------------------------------------------------------------- garage à électros
    case "garage": {
      const { s1: L, t1: D, z0, z1 } = g;
      const caisse = f.mat(b.m), ep = 0.75;
      f.boite(R, 0, ep, 0, D, z0, z1, caisse, b.m);
      f.boite(R, L - ep, L, 0, D, z0, z1, caisse, b.m);
      f.boite(R, 0, L, 0, D, z1 - ep, z1, caisse, b.m);
      f.boite(R, ep, L - ep, 0, ep, z0, z1 - ep, f.perso("interieurClair"), "blanc");
      f.boite(R, ep, L - ep, 0, D, z0, z0 + 0.1, caisse, b.m);
      f.boite(R, ep + 0.6, L - ep - 0.6, D - 3, D - 2.6, z1 - ep - 0.3, z1 - ep, f.perso("led"), "blanc");
      // petits électros : grille-pain, cafetière, mélangeur
      const u = (L - 2 * ep) / 3;
      const s1 = ep + u / 2, s2 = ep + 1.5 * u, s3 = ep + 2.5 * u, tc = Math.min(D - 4, 6.5);
      f.boite(R, s1 - Math.min(5, u / 2 - 0.5), s1 + Math.min(5, u / 2 - 0.5), tc - 3.5, tc + 3.5, z0, z0 + 7.5, inox, "inox");
      for (const ds of [-1.2, 1.2]) f.boite(R, s1 + ds - 0.4, s1 + ds + 0.4, tc - 2.6, tc + 2.6, z0 + 7.5, z0 + 7.52, noir, "noir");
      f.boite(R, s2 - 3.2, s2 + 3.2, 1.2, tc + 1, z0, z0 + 13, f.perso("cafe"), "noir");
      f.boite(R, s2 - 3.2, s2 + 3.2, 1.2, tc + 3, z0 + 11, z0 + 13.5, f.perso("cafe"), "noir");
      f.cyl(R, "z", s2, tc + 1.6, z0 + 3, 2.2, 5.5, f.perso("translucide"), "verre");
      f.cyl(R, "z", s3, tc, z0 + 2.5, 2.4, 5, f.perso("cafe"), "noir");
      f.cyl(R, "z", s3, tc, z0 + 9, 2.3, 8, f.perso("translucide"), "verre", undefined, undefined, 2.8);
      if (g.variante === "rideau") {
        // lattes du rideau : montent puis rentrent sous le dessus
        const grp = f.pivot(0, 0, 0);
        const o = grp.position.clone();
        const n = Math.round((z1 - z0 - ep) / 1.1), h = (z1 - z0 - ep) / n;
        const lattes: THREE.Mesh[] = [];
        for (let i = 0; i < n; i++) lattes.push(f.boite(grp, ep + 0.05, L - ep - 0.05, D - 0.5, D, z0 + i * h + 0.04, z0 + (i + 1) * h - 0.04, caisse, b.m, o, id));
        f.cyl(grp, "s", L / 2, D + 0.4, z0 + 1.2, 0.3, Math.min(10, L - 6), metal, "poignees", o, id);
        const poignee = grp.children[grp.children.length - 1] as THREE.Mesh;
        const base = lattes.map((m) => m.position.clone()), baseP = poignee.position.clone();
        const limite = z1 - ep - h / 2 - 0.05;
        const placer = (m: THREE.Object3D, b0: THREE.Vector3, dz: number) => {
          let y = b0.y + dz, recul = 0;
          if (y > limite) { recul = Math.min(D - 1.5, y - limite); y = limite; }
          m.position.set(b0.x, y, b0.z - f.sgn * recul);
          m.rotation.x = recul > 0 ? f.sgn * Math.PI / 2 : 0;
        };
        out.ouvrants.push({ o: ouvrantDe(g), groupe: grp, anime: (e) => {
          const dz = e * (z1 - z0 - ep - 1);
          lattes.forEach((m, i) => placer(m, base[i], dz));
          placer(poignee, baseP, dz);
          return true;
        } });
      } else {
        // porte relevante : bascule vers le haut autour de son arête du haut
        const porte = f.pivot(0, D, z1);
        const o = porte.position.clone();
        // façade AU DEVANT du garage (t = D - 0,75 … D) ; elle était dessinée contre le fond (t = 0), cachée derrière les
        // petits électros : le garage paraissait sans porte (QA 2026-12-05)
        f.boite(porte, 0.05, L - 0.05, D - 0.75, D, z0 + 0.1, z1 - 0.05, caisse, b.m, o, id);
        f.cyl(porte, "s", L / 2, D + 0.45, z0 + 1.6, 0.3, Math.min(12, L - 6), metal, "poignees", o, id);
        for (const ds of [-Math.min(12, L - 6) / 2 + 0.3, Math.min(12, L - 6) / 2 - 0.3]) f.boite(porte, L / 2 + ds - 0.25, L / 2 + ds + 0.25, D, D + 0.45, z0 + 1.35, z0 + 1.85, metal, "poignees", o, id);
        const psi = -f.sgn * 95 * DEG;
        out.ouvrants.push({ o: ouvrantDe(g, "abattant"), groupe: porte, anime: (e) => { porte.rotation.x = psi * e; return true; } });
      }
      break;
    }
    // ---------------------------------------------------------------- station café
    case "stationCafe": {
      const { s1: L, t1: D, z0, z1 } = g;
      const caisse = f.mat(b.m), ep = 0.75;
      f.boite(R, 0, ep, 0, D, z0, z1, caisse, b.m);
      f.boite(R, L - ep, L, 0, D, z0, z1, caisse, b.m);
      f.boite(R, 0, L, 0, D, z1 - ep, z1, caisse, b.m);
      f.boite(R, ep, L - ep, 0, ep, z0, z1 - ep, f.mat("bois"), "bois");
      f.boite(R, ep, L - ep, 0, D, z0, z0 + 0.1, caisse, b.m);
      f.boite(R, ep + 0.6, L - ep - 0.6, D - 3.2, D - 2.8, z1 - ep - 0.3, z1 - ep, f.perso("led"), "blanc");
      // tablettes et tasses
      const etages = [z0 + 20, z0 + 32, z0 + 44].filter((zz) => zz < z1 - 6);
      for (const zz of etages) {
        f.boite(R, ep, L - ep, ep, D - 1, zz, zz + 0.75, caisse, b.m);
        const n = Math.max(1, Math.floor((L - 4) / 4.2));
        for (let i = 0; i < n; i++) {
          const s = ep + 2.4 + i * 4.2, t = D / 2;
          f.cyl(R, "z", s, t, zz + 0.75 + 1.7, 1.45, 3.4, f.perso(i % 3 === 2 ? "cafe" : "ceramique"), "blanc", undefined, undefined, 1.55);
          f.boite(R, s + 1.4, s + 2.1, t - 0.18, t + 0.18, zz + 1.5, zz + 3.4, f.perso(i % 3 === 2 ? "cafe" : "ceramique"), "blanc");
        }
      }
      // tablette coulissante et machine à espresso
      const plateau = f.pivot(0, 0, 0);
      const op = plateau.position.clone();
      f.boite(plateau, ep + 0.3, L - ep - 0.3, ep + 0.5, D - 1.5, z0 + 0.1, z0 + 0.8, f.mat("bois"), "bois", op, id);
      const sm = Math.min(L / 2, ep + 7.5), tm = D / 2;
      f.boite(plateau, sm - 5.5, sm + 5.5, tm - 5, tm + 4, z0 + 0.8, z0 + 14.5, f.perso("cafe"), "noir", op, id);
      f.boite(plateau, sm - 5.5, sm + 5.5, tm + 4, tm + 4.3, z0 + 3, z0 + 13.5, inox, "inox", op, id);
      f.boite(plateau, sm - 2, sm + 2, tm + 4.3, tm + 5.5, z0 + 9.5, z0 + 10.6, inox, "inox", op, id);
      f.cyl(plateau, "z", sm, tm + 3.2, z0 + 2.4, 1.3, 3.2, f.perso("ceramique"), "blanc", op, id);
      f.cyl(plateau, "z", sm - 3, tm - 1, z0 + 15.8, 2.3, 2.6, f.perso("translucide"), "verre", op, id);
      if (L - ep > sm + 10) {
        f.cyl(plateau, "z", sm + 9, tm, z0 + 4, 2.4, 6.4, metal, "poignees", op, id);
        f.cyl(plateau, "z", sm + 9, tm, z0 + 7.6, 2.5, 0.6, metal, "poignees", op, id);
      }
      // portes escamotables : pivotent de 90°, puis rentrent le long des côtés
      const deux = L > 26;
      const portes = deux ? [{ s: 0, l: L / 2, sens: 1 }, { s: L, l: L / 2, sens: -1 }] : [{ s: 0, l: L, sens: 1 }];
      const groupes = portes.map((pt) => {
        const pg = f.pivot(pt.s, D, 0);
        const o = pg.position.clone();
        const a = pt.sens > 0 ? pt.s + 0.06 : pt.s - pt.l + 0.06, z = pt.sens > 0 ? pt.s + pt.l - 0.06 : pt.s - 0.06;
        f.boite(pg, a, z, 0, 0.75, z0 + 0.1, z1 - 0.1, caisse, b.m, o, id);
        // cadre shaker
        for (const [x0, x1, y0, y1] of [[a, a + 2.5, z0 + 0.1, z1 - 0.1], [z - 2.5, z, z0 + 0.1, z1 - 0.1], [a, z, z0 + 0.1, z0 + 2.6], [a, z, z1 - 2.6, z1 - 0.1]] as const) f.boite(pg, x0, x1, 0.75, 1, y0, y1, caisse, b.m, o, id);
        const sp = pt.sens > 0 ? z - 1.6 : a + 1.6;
        f.cyl(pg, "z", sp, 1.9, z0 + 8, 0.3, 8, metal, "poignees", o, id);
        return { pg, o, sens: pt.sens };
      });
      const course = Math.max(0, Math.min(D - 2.5, (deux ? L / 2 : L) - 1));
      out.ouvrants.push({ o: ouvrantDe(g, "porte"), groupe: groupes[0].pg, anime: (e) => {
        const k = Math.min(1, e / 0.55), r = Math.max(0, (e - 0.55) / 0.45);
        for (const { pg, o, sens } of groupes) {
          pg.rotation.y = -f.sgn * sens * (Math.PI / 2) * k;
          pg.position.set(o.x, o.y, o.z - f.sgn * course * r);
        }
        plateau.position.z = op.z + f.sgn * 8 * r;
        return true;
      } });
      break;
    }
    // ---------------------------------------------------------------- évier atelier
    case "evierAtelier": {
      const { s0, s1, t0, t1 } = g;
      const W = s1 - s0, z = 36.2;
      f.boite(R, s0, s1, t0 + 0.2, t0 + 0.8, z - 0.1, z + 0.15, inox, "inox");
      f.boite(R, s0, s1, t1 - 0.8, t1 - 0.2, z - 0.1, z + 0.15, inox, "inox");
      // égouttoir (barreaux) à droite
      const e0 = s0 + W * 0.52;
      for (let s = e0; s < s1 - 0.4; s += 0.9) f.boite(R, s, s + 0.22, t0 + 0.4, t1 - 0.4, z + 0.15, z + 0.4, inox, "inox");
      f.boite(R, e0, s1 - 0.3, t0 + 0.4, t0 + 0.9, z + 0.15, z + 0.45, inox, "inox");
      f.boite(R, e0, s1 - 0.3, t1 - 0.9, t1 - 0.4, z + 0.15, z + 0.45, inox, "inox");
      // planche à découper (glisse sur les rebords)
      const pl = f.pivot(0, 0, 0);
      const o = pl.position.clone();
      f.boite(pl, s0 + 0.3, s0 + W * 0.46, t0 + 0.3, t1 - 0.3, z + 0.15, z + 0.95, f.mat("bois"), "bois", o, id);
      f.boite(pl, s0 + 1.1, s0 + W * 0.46 - 0.8, t0 + 1.1, t0 + 1.4, z + 0.95, z + 0.97, f.perso("cafe"), "bois", o, id);
      out.ouvrants.push({ o: ouvrantDe(g), groupe: pl, anime: (e) => { pl.position.x = o.x + W * 0.28 * e; return true; } });
      break;
    }
    // ---------------------------------------------------------------- robinets, savon, broyeur, barre de prises
    case "robinetCapteur": {
      const s = (g.s0 + g.s1) / 2;
      f.boite(R, s - 0.65, s + 0.65, 2.75, 3.1, 37, 38.3, f.perso("ecran"), "noir");
      f.cyl(R, "t", s, 3.15, 37.65, 0.2, 0.12, f.perso("ledBleue"), "noir");
      break;
    }
    case "robinetAppoint": {
      const s = (g.s0 + g.s1) / 2, t = 2;
      f.cyl(R, "z", s, t, 36.2, 0.75, 0.4, metal, "poignees");
      f.cyl(R, "z", s, t, 40.8, 0.38, 9, metal, "poignees");
      f.cyl(R, "t", s, t + 2, 45.3, 0.32, 4.2, metal, "poignees");
      f.cyl(R, "z", s, t + 4, 44.6, 0.3, 1.4, metal, "poignees");
      f.boite(R, s - 0.2, s + 0.2, t - 2, t, 41.5, 42, metal, "poignees");
      if (g.variante === "eauBouillante") {
        f.cyl(R, "z", s, t, 37.2, 0.42, 0.5, f.perso("rouge"), "noir");
        f.cyl(R, "z", s - 1, 11, 17, 3.4, 12, f.perso("plastique"), "blanc");
        f.cyl(R, "z", s - 1, 11, 23.3, 1.2, 0.6, f.perso("cafe"), "noir");
      } else {
        f.cyl(R, "z", s - 1, 10, 18, 1.8, 10, f.perso("plastique"), "blanc");
        f.boite(R, s - 3, s + 1, 9, 11, 23, 24.5, f.perso("cafe"), "noir");
      }
      break;
    }
    case "savon": {
      const s = (g.s0 + g.s1) / 2, t = 2.2;
      f.cyl(R, "z", s, t, 36.15, 0.85, 0.3, metal, "poignees");
      f.cyl(R, "z", s, t, 37.6, 0.5, 2.6, metal, "poignees");
      f.cyl(R, "z", s, t, 39.3, 0.62, 0.9, metal, "poignees");
      f.cyl(R, "t", s, t + 1, 39.4, 0.2, 2, metal, "poignees");
      f.cyl(R, "z", s, t, 27, 1.6, 6, f.perso("translucide"), "verre");
      break;
    }
    case "broyeur": {
      const s = (g.s0 + g.s1) / 2, t = 2;
      f.cyl(R, "z", s, t, 36.25, 0.8, 0.5, inox, "inox");
      f.cyl(R, "z", s, t, 36.55, 0.55, 0.15, inox, "inox");
      // appareil sous la bonde (on le voit en ouvrant l'armoire de l'évier), tout entier SOUS le fond de cuve (27 po) :
      // il traversait la cuve et se voyait dedans (QA 2026-12-05)
      const [sc, tb] = g.drain ?? [s - 10, 11];
      f.cyl(R, "z", sc, tb, 25.1, 1.9, 1.8, inox, "inox");
      f.cyl(R, "z", sc, tb, 18.6, 3.4, 11.5, noir, "noir");
      f.cyl(R, "s", sc + 4.5, tb, 21, 0.75, 5, f.perso("plastique"), "blanc");
      break;
    }
    case "barrePrises": {
      const { s0, s1, t0, t1, z0, z1 } = g;
      f.boite(R, s0, s1, t0, t1, z0, z1, inox, "inox");
      for (let s = s0 + 5; s < s1 - 3; s += 12) {
        f.boite(R, s - 1.3, s + 1.3, t0 + 0.3, t1 - 0.3, z0 - 0.04, z0, f.perso("plastique"), "blanc");
        for (const ds of [-0.6, 0.6]) f.boite(R, s + ds - 0.05, s + ds + 0.05, (t0 + t1) / 2 - 0.25, (t0 + t1) / 2 + 0.25, z0 - 0.06, z0 - 0.04, noir, "noir");
      }
      break;
    }
  }
  return out;
}
