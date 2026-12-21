import { describe, expect, it } from "vitest";
import * as THREE from "three";
import demoCuisine from "../fixtures/demo-cuisine.json";
import { construireBoites, type Boite } from "../build";
import { completerChoix, configSceneSchema } from "../scene/schema";
import { portesShakerV2 } from "./geometrie";
import {
  adoucir, ANGLE_PORTE, avancer, charniereDe, clesBoites, DEMI_JOINT, estArmoire, facadesDe, mouvement, ouvrantsDe,
  ouvrantsElectro, ouvrantsSimples, piecesCaisson, piecesElectro, piecesLaveVaisselle, piecesOuvrantElectro, piecesTiroir,
  pivotOuvrant, pivotPorte, profondeurTiroir, repereFace, tPivotElectro,
} from "./ouvrants";

const caisson = (face: Boite["face"], extra: Partial<Boite> = {}): Boite => ({ k: "caisson", x: 10, y: 20, z: 0, w: face?.[0] === "x" ? 26 : 36, d: face?.[0] === "x" ? 36 : 26, h: 34.5, m: "armoiresBas", face, module: "m1", ...extra });
const FACES = ["y+", "y-", "x+", "x-"] as const;

describe("portes et tiroirs : découpage", () => {
  it("caisson à tiroir de 36 po : 2 tiroirs + 2 portes, charnières à l'extérieur", () => {
    const f = facadesDe(caisson("y+"), "m1#0");
    expect(f.map((o) => o.id)).toEqual(["m1#0:t0", "m1#0:p0", "m1#0:t1", "m1#0:p1"]);
    expect(f.filter((o) => o.genre === "porte").map((o) => o.charniere)).toEqual(["a", "b"]);
    const t = f[0];
    expect(t.z1 - t.z0).toBeCloseTo(6);
    expect(f[1].z1).toBeCloseTo(t.z0 - 2 * DEMI_JOINT);
  });

  it("charnières : paires à l'extérieur, porte seule à l'opposé de sa poignée d'origine", () => {
    expect([0, 1, 2].map((i) => charniereDe(i, 3, "haut"))).toEqual(["a", "b", "b"]);
    expect(charniereDe(0, 1, "bas")).toBe("a");
    expect(charniereDe(0, 1, "haut")).toBe("b");
    expect(charniereDe(0, 1, "colonne")).toBe("b");
    expect([0, 1, 2, 3].map((i) => charniereDe(i, 4, "bas"))).toEqual(["a", "b", "a", "b"]);
  });

  it("les façades et leurs joints couvrent toute la face (même fond sombre qu'avant)", () => {
    for (const face of FACES) {
      const e = caisson(face, { portes: 3 });
      const r = repereFace(e);
      const portes = facadesDe(e, "k").filter((o) => o.genre === "porte").sort((a, b) => a.a - b.a);
      expect(portes[0].a - DEMI_JOINT).toBeCloseTo(r.start);
      expect(portes[portes.length - 1].b + DEMI_JOINT).toBeCloseTo(r.start + r.len);
      for (let i = 1; i < portes.length; i++) expect(portes[i].a - portes[i - 1].b).toBeCloseTo(2 * DEMI_JOINT);
    }
  });

  it("lave-vaisselle : une porte qui bascule (F4) ; armoire sans portes : rien ne s'ouvre", () => {
    const lv = ouvrantsDe({ ...caisson("y+"), k: "lv" }, "k");
    expect(lv.map((o) => [o.id, o.genre])).toEqual([["k:lv", "abattant"]]);
    expect(ouvrantsSimples({ ...caisson("y+"), k: "lv" }, "k").map((o) => [o.id, o.genre])).toEqual([["k:lv", "abattant"]]);
    expect(ouvrantsDe(caisson("y+", { sansPortes: true }), "k")).toEqual([]);
  });

  it("mode simple : une porte par colonne, mêmes identifiants que les portes du réaliste", () => {
    const e = caisson("y+");
    expect(ouvrantsSimples(e, "k").map((o) => o.id)).toEqual(ouvrantsDe(e, "k").filter((o) => o.genre === "porte").map((o) => o.id));
  });

  it("clés stables : module + rang de la boîte dans le module", () => {
    const scene = configSceneSchema.parse(demoCuisine);
    const a = clesBoites(construireBoites(scene, completerChoix(scene, null)));
    const b = clesBoites(construireBoites(scene, completerChoix(scene, null)));
    expect([...a.values()]).toEqual([...b.values()]);
    expect(new Set(a.values()).size).toBe(a.size);
    expect(a.size).toBeGreaterThan(5);
  });
});

describe("portes et tiroirs : mouvement", () => {
  it("une porte ouverte va vers la pièce, quel que soit le côté de la charnière et la face", () => {
    for (const face of FACES) {
      const e = caisson(face, { tiroir: false, portes: 2 });
      const r = repereFace(e);
      for (const o of ouvrantsDe(e, "k")) {
        const { angle } = mouvement(e, o);
        expect(Math.abs(angle)).toBeCloseTo(ANGLE_PORTE);
        // bord libre de la porte, en three.js (x, z), tourné de l'angle complet
        const libre = o.charniere === "a" ? o.b : o.a, [px, pz] = pivotPorte(e, o);
        const v = r.axe === "z" ? new THREE.Vector3(libre - px, 0, 0) : new THREE.Vector3(0, 0, libre - pz);
        v.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
        const versPiece = r.axe === "z" ? v.z * r.out : v.x * r.out;
        expect(versPiece).toBeGreaterThan(0.9 * (o.b - o.a));
      }
    }
  });

  it("un tiroir sort de 70 % de sa profondeur, vers la pièce", () => {
    for (const face of FACES) {
      const e = caisson(face);
      const t = ouvrantsDe(e, "k").find((o) => o.genre === "tiroir")!;
      const { course } = mouvement(e, t);
      const r = repereFace(e);
      const c = r.axe === "z" ? course[1] : course[0];
      expect(c * r.out).toBeCloseTo(0.7 * profondeurTiroir(e));
    }
  });

  it("animation : avance vers la cible, courbe douce bornée", () => {
    expect(avancer(0, 1, 175)).toBeCloseTo(0.5);
    expect(avancer(0.9, 1, 100)).toBe(1);
    expect(avancer(0.2, 0, 1000)).toBe(0);
    expect(avancer(0.3, 1, 10, 0)).toBe(1);
    expect(adoucir(0)).toBe(0);
    expect(adoucir(1)).toBe(1);
    expect(adoucir(0.5)).toBeCloseTo(0.5);
    expect(adoucir(2)).toBe(1);
  });
});

describe("caisson creux et tiroirs", () => {
  const dans = (p: { x: number; y: number; z: number; w: number; d: number; h: number }, e: Boite, marge = 1e-6) =>
    p.x >= e.x - marge && p.y >= e.y - marge && p.z >= e.z - marge && p.x + p.w <= e.x + e.w + marge && p.y + p.d <= e.y + e.d + marge && p.z + p.h <= e.z + e.h + marge;

  it("même enveloppe que le corps plein, ouvert du côté de la face", () => {
    for (const face of FACES) for (const k of ["caisson", "haut", "colonne"] as const) {
      const e = { ...caisson(face), k, h: k === "colonne" ? 90 : k === "haut" ? 42 : 34.5, z: k === "haut" ? 54 : 0 };
      const ps = piecesCaisson(e);
      for (const p of ps) expect(dans(p, e)).toBe(true);
      const x0 = Math.min(...ps.map((p) => p.x)), x1 = Math.max(...ps.map((p) => p.x + p.w));
      const y0 = Math.min(...ps.map((p) => p.y)), y1 = Math.max(...ps.map((p) => p.y + p.d));
      const z0 = Math.min(...ps.map((p) => p.z)), z1 = Math.max(...ps.map((p) => p.z + p.h));
      expect([x0, x1, y0, y1, z0, z1].map((v) => +v.toFixed(3))).toEqual([e.x, e.x + e.w, e.y, e.y + e.d, e.z, e.z + e.h].map((v) => +v.toFixed(3)));
      expect(ps.some((p) => p.role === "tablette")).toBe(true);
      // rien ne bouche la face entre le dessous et le dessus : aucune pièce pleine largeur collée à la face au milieu
      const r = repereFace(e), zm = (r.bas + r.top) / 2;
      const bouche = ps.filter((p) => p.z < zm && p.z + p.h > zm && (r.axe === "z" ? p.w : p.d) > r.len - 2)
        .filter((p) => r.axe === "z" ? (r.out > 0 ? p.y + p.d >= r.pos - 0.01 : p.y <= r.pos + 0.01) : (r.out > 0 ? p.x + p.w >= r.pos - 0.01 : p.x <= r.pos + 0.01));
      expect(bouche).toEqual([]);
    }
  });

  it("la boîte d'un tiroir tient dans la caisse, sous le dessus", () => {
    for (const face of FACES) {
      const e = caisson(face);
      for (const t of ouvrantsDe(e, "k").filter((o) => o.genre === "tiroir")) {
        const ps = piecesTiroir(e, t);
        expect(ps.length).toBe(5);
        for (const p of ps) { expect(dans(p, e)).toBe(true); expect(p.z + p.h).toBeLessThanOrEqual(e.z + e.h - 0.75); }
      }
    }
  });
});

describe("portesShakerV2 : un groupe par porte et par tiroir", () => {
  const ctx = (groupe: THREE.Group) => ({ groupe, materiau: () => new THREE.MeshStandardMaterial(), cle: "m1#0" });

  it("fermé : les pièces restent où elles étaient ; ouvert : la porte sort devant la caisse", () => {
    for (const face of FACES) {
      const e = caisson(face, { tiroir: false, portes: 2 });
      const g = new THREE.Group();
      const fs = portesShakerV2(ctx(g), e);
      expect(fs.map((f) => f.o.id)).toEqual(["m1#0:p0", "m1#0:p1"]);
      const r = repereFace(e);
      for (const f of fs) {
        expect(f.fond).not.toBeNull();
        g.updateMatrixWorld(true);
        const ferme = new THREE.Box3().setFromObject(f.groupe);
        // fermée : à plat sur la face (épaisseur de la porte + poignée)
        const prof = r.axe === "z" ? ferme.max.z - ferme.min.z : ferme.max.x - ferme.min.x;
        expect(prof).toBeLessThan(3);
        f.groupe.rotation.y = mouvement(e, f.o).angle;
        g.updateMatrixWorld(true);
        const ouvert = new THREE.Box3().setFromObject(f.groupe);
        const sortie = r.axe === "z" ? (r.out > 0 ? ouvert.max.z - r.pos : r.pos - ouvert.min.z) : (r.out > 0 ? ouvert.max.x - r.pos : r.pos - ouvert.min.x);
        expect(sortie).toBeGreaterThan(0.9 * (f.o.b - f.o.a));
        f.groupe.rotation.y = 0;
      }
    }
  });

  it("les pièces d'une porte portent son identifiant (clic = ouvrir)", () => {
    const g = new THREE.Group();
    const fs = portesShakerV2(ctx(g), caisson("y+"));
    for (const f of fs) {
      expect(f.groupe.children.length).toBeGreaterThan(0);
      for (const c of f.groupe.children) expect(c.userData.ouvrant).toBe(f.o.id);
    }
  });

  it("armoires de la cuisine Démo : toutes ont des façades, aucune clé en double", () => {
    const scene = configSceneSchema.parse(demoCuisine);
    const boites = construireBoites(scene, completerChoix(scene, null));
    const cles = clesBoites(boites);
    const ids = boites.filter((b) => estArmoire(b) && !b.sansPortes && !b.rot).flatMap((b) => ouvrantsDe(b, cles.get(b)!).map((o) => o.id));
    expect(ids.length).toBeGreaterThan(10);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("électroménagers qui s'ouvrent (F4)", () => {
  const frigo = (face: NonNullable<Boite["face"]>): Boite => ({ k: "electro", x: 10, y: 20, z: 0, w: face[0] === "x" ? 30 : 36, d: face[0] === "x" ? 36 : 30, h: 70, m: "inox", module: "frigo", electro: { genre: "frigo", face, zt: 28 } });
  const cuisiniere = (face: NonNullable<Boite["face"]>): Boite => ({ k: "electro", x: 10, y: 20, z: 0, w: face[0] === "x" ? 26 : 30, d: face[0] === "x" ? 30 : 26, h: 36, m: "inox", module: "cuisiniere", electro: { genre: "four", face, z0: 8, z1: 28, marge: 2, retrait: 0 } });
  const four = (face: NonNullable<Boite["face"]>): Boite => ({ k: "caisson", x: 10, y: 20, z: 0, w: face[0] === "x" ? 24 : 30, d: face[0] === "x" ? 30 : 24, h: 34.5, m: "armoiresBas", face, sansPortes: true, module: "plaque", electro: { genre: "four", face, z0: 6, z1: 28, marge: 2, retrait: 0.4 } });
  const dans = (p: { x: number; y: number; z: number; w: number; d: number; h: number }, e: Boite, marge = 1e-6) =>
    p.x >= e.x - marge && p.y >= e.y - marge && p.z >= e.z - marge && p.x + p.w <= e.x + e.w + marge && p.y + p.d <= e.y + e.d + marge && p.z + p.h <= e.z + e.h + marge;
  /** Coordonnée t (vers la pièce, 0 = face du corps) du point le plus avancé d'une pièce. */
  const avant = (p: { x: number; y: number; w: number; d: number }, e: Boite) => {
    const r = repereFace(e);
    return r.axe === "z" ? (r.out > 0 ? p.y + p.d - r.pos : r.pos - p.y) : (r.out > 0 ? p.x + p.w - r.pos : r.pos - p.x);
  };

  it("frigo : deux portes françaises (charnières à l'extérieur) et le tiroir du congélateur", () => {
    const o = ouvrantsElectro(frigo("y+"), "frigo#0");
    expect(o.map((x) => [x.id, x.genre, x.charniere ?? null])).toEqual([["frigo#0:eg", "porte", "a"], ["frigo#0:ed", "porte", "b"], ["frigo#0:ec", "tiroir", null]]);
    expect(o[0].b).toBeCloseTo(o[1].a);
    expect(o[0].z0).toBe(28);
    expect(o[2].z1).toBe(28);
  });

  it("frigo : portes vers la pièce, tiroir qui sort, quelle que soit la face", () => {
    for (const face of FACES) {
      const e = frigo(face), r = repereFace(e);
      for (const o of ouvrantsElectro(e, "k")) {
        const mv = mouvement(e, o);
        if (o.genre === "tiroir") { expect((r.axe === "z" ? mv.course[1] : mv.course[0]) * r.out).toBeGreaterThan(8); continue; }
        expect(mv.axe).toBe("y");
        const libre = o.charniere === "a" ? o.b : o.a, [px, , pz] = pivotOuvrant(e, o, tPivotElectro(e));
        const v = r.axe === "z" ? new THREE.Vector3(libre - px, 0, 0) : new THREE.Vector3(0, 0, libre - pz);
        v.applyAxisAngle(new THREE.Vector3(0, 1, 0), mv.angle);
        expect(r.axe === "z" ? v.z * r.out : v.x * r.out).toBeGreaterThan(0.9 * (o.b - o.a));
      }
    }
  });

  it("four et lave-vaisselle : la porte bascule vers le bas, vers la pièce", () => {
    for (const face of FACES) for (const [e, o] of [[cuisiniere(face), ouvrantsElectro(cuisiniere(face), "k")[0]], [four(face), ouvrantsElectro(four(face), "k")[0]], [{ ...caisson(face), k: "lv" as const }, ouvrantsDe({ ...caisson(face), k: "lv" }, "k")[0]]] as const) {
      expect(o.genre).toBe("abattant");
      const r = repereFace(e), mv = mouvement(e, o);
      const [, py] = pivotOuvrant(e, o);
      expect(py).toBeCloseTo(o.z0);
      // le haut de la porte (vecteur vertical depuis l'axe) tourné : à plat (hauteur ≈ 0), vers la pièce
      const v = new THREE.Vector3(0, o.z1 - o.z0, 0).applyAxisAngle(new THREE.Vector3(mv.axe === "x" ? 1 : 0, 0, mv.axe === "z" ? 1 : 0), mv.angle);
      expect(Math.abs(v.y)).toBeLessThan(1e-6);
      expect((r.axe === "z" ? v.z : v.x) * r.out).toBeCloseTo(o.z1 - o.z0);
    }
  });

  it("corps ouverts : tout tient dans l'enveloppe, la face reste libre là où les portes s'ouvrent", () => {
    for (const face of FACES) {
      const f = frigo(face);
      const pf = piecesElectro(f);
      for (const p of pf) expect(dans(p, f)).toBe(true);
      expect(pf.filter((p) => p.role === "verreClair")).toHaveLength(3);
      expect(pf.some((p) => p.role === "bac") && pf.some((p) => p.role === "lumiere") && pf.some((p) => p.role === "interieur")).toBe(true);
      // devant (t > −2 : épaisseur des portes) : seulement le bas sous le congélateur
      expect(pf.filter((p) => avant(p, f) > -2 + 1e-6 && p.z + p.h > 3.25 + 1e-6)).toEqual([]);
      for (const e of [cuisiniere(face), four(face)]) {
        const ps = piecesElectro(e), el = e.electro as Extract<NonNullable<Boite["electro"]>, { genre: "four" }>;
        for (const p of ps) expect(dans(p, e)).toBe(true);
        expect(ps.filter((p) => p.role === "email").length).toBe(5);
        expect(ps.filter((p) => p.role === "grille").length).toBeGreaterThan(10);
        expect(ps.some((p) => p.role === "lampe")).toBe(true);
        // rien de la caisse dans la cavité (centre de la porte, à mi-profondeur)
        const r = repereFace(e), u = r.start + r.len / 2, zc = (el.z0 + el.z1) / 2, t = -r.prof / 2;
        const pt = r.axe === "z" ? { x: u, y: r.pos + r.out * t } : { x: r.pos + r.out * t, y: u };
        expect(ps.filter((p) => p.role === "caisse" && pt.x > p.x && pt.x < p.x + p.w && pt.y > p.y && pt.y < p.y + p.d && zc > p.z && zc < p.z + p.h)).toEqual([]);
        // la face devant la porte reste libre (le panneau de la porte y est)
        expect(ps.filter((p) => avant(p, e) > -el.retrait + 1e-6 && p.z < zc && p.z + p.h > zc && (r.axe === "z" ? p.x < u && p.x + p.w > u : p.y < u && p.y + p.d > u))).toEqual([]);
      }
      const lv = { ...caisson(face), k: "lv" as const }, pl = piecesLaveVaisselle(lv);
      for (const p of pl) expect(dans(p, lv)).toBe(true);
      expect(pl.filter((p) => p.role === "panier").length).toBeGreaterThan(20);
      expect(pl.some((p) => p.role === "tablette")).toBe(false);
    }
  });

  it("portes du frigo : panneau, contre-porte et 3 balconnets ; bac du congélateur dans la caisse", () => {
    const e = frigo("y+"), [g, , c] = ouvrantsElectro(e, "k");
    const pg = piecesOuvrantElectro(e, g);
    expect(pg.filter((p) => p.role === "caisse")).toHaveLength(1);
    expect(pg.filter((p) => p.role === "bac")).toHaveLength(12);
    for (const p of piecesOuvrantElectro(e, c)) expect(dans(p, e)).toBe(true);
    expect(piecesOuvrantElectro(cuisiniere("y+"), ouvrantsElectro(cuisiniere("y+"), "k")[0])).toEqual([]);
  });

  it("scène Démo : frigo, four et cuisinière portent leurs ouvrants ; pièces rapportées marquées", () => {
    const scene = configSceneSchema.parse(demoCuisine);
    const bs = construireBoites(scene, completerChoix(scene, null));
    const fr = bs.find((b) => b.electro?.genre === "frigo")!;
    expect(fr.module).toBe("frigo");
    expect(bs.filter((b) => b.module === "frigo" && b.pieceElectro === "porte")).toHaveLength(7);
    expect(bs.filter((b) => b.module === "frigo" && b.pieceElectro === "tiroir")).toHaveLength(2);
    const fours = bs.filter((b) => b.electro?.genre === "four");
    expect(fours.length).toBe(1);
    expect(bs.filter((b) => b.module === fours[0].module && b.pieceElectro === "porte")).toHaveLength(fours[0].k === "electro" ? 2 : 3);
    // clés stables pour les électros aussi
    expect(clesBoites(bs).get(fr)).toMatch(/^frigo#\d+$/);
  });
});
