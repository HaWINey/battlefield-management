import { describe, expect, it } from "vitest";
import {
  aimanter, analyserEtage, basculerMiroir, EPAISSEUR_CLOISON_MM, EPAISSEUR_EXTERIEUR_MM, epaisseurCommune, placementLibre, placerPiece,
  preparerPiece, tournerAutourDuCentre, tournerDe90, transformer, type PieceMaison, type PlacementPiece,
} from "./assemblage";
import { centroide } from "./commun";
import { ok, porte, rectangle } from "./fixtures.test-utils";
import type { FicheSaisie } from "../types";

const piece = (id: string, saisie: FicheSaisie, placement: Partial<PlacementPiece> = {}, etageId = "e1"): PieceMaison => ({
  id, ficheId: `f-${id}`, nom: saisie.nom, type: saisie.type, etageId,
  placement: { xMm: 0, yMm: 0, rotationDeg: 0, miroir: false, ...placement }, locale: preparerPiece(saisie),
});
const proche = (a: number, b: number, tol = 0.5) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe("pose d'une pièce", () => {
  it("garde l'aire et place le contour selon x, y, rotation et miroir", () => {
    const p = piece("a", rectangle("A", 3000, 4000), { xMm: 1000, yMm: 500 });
    const pl = placerPiece(p);
    expect(pl.aireMm2).toBe(12_000_000);
    expect(pl.contour[0]).toEqual([1000, 500]);
    expect(pl.contour[2]).toEqual([4000, 4500]);
    // Normale extérieure du mur du haut : vers le haut.
    proche(pl.murs[0].nExt[0], 0, 1e-9);
    proche(pl.murs[0].nExt[1], -1, 1e-9);
  });

  it("rotation de 90° : le mur du haut devient le mur de droite, normale extérieure vers la droite", () => {
    const pl = placerPiece(piece("a", rectangle("A", 3000, 4000), { rotationDeg: 90 }));
    const [a, b] = [pl.murs[0].a, pl.murs[0].b];
    proche(a[0], 0); proche(a[1], 0); proche(b[0], 0, 1e-6); proche(b[1], 3000);
    proche(pl.murs[0].nExt[0], 1, 1e-9);
  });

  it("miroir : le contour est retourné et les normales extérieures restent vers l'extérieur", () => {
    const pl = placerPiece(piece("a", rectangle("A", 3000, 4000), { miroir: true }));
    expect(transformer([3000, 0], pl.placement)).toEqual([-3000, 0]);
    // Mur du bas (m3) : sa normale extérieure pointe vers le bas, même retourné gauche-droite.
    proche(pl.murs[2].nExt[1], 1, 1e-9);
    // Mur de droite d'origine (m2), désormais à gauche : normale vers la gauche.
    proche(pl.murs[1].nExt[0], -1, 1e-9);
  });

  it("tourner autour du centre et basculer le miroir ne déplacent pas le centre", () => {
    const p = piece("a", rectangle("A", 3000, 4000), { xMm: 2000, yMm: 1000 });
    const c0 = centroide(placerPiece(p).contour);
    const tourne = { ...p, placement: tournerAutourDuCentre(p, 90) };
    const c1 = centroide(placerPiece(tourne).contour);
    proche(c1[0], c0[0], 1); proche(c1[1], c0[1], 1);
    const m = { ...p, placement: basculerMiroir(p) };
    const c2 = centroide(placerPiece(m).contour);
    proche(c2[0], c0[0], 1); proche(c2[1], c0[1], 1);
    expect(tournerDe90({ xMm: 0, yMm: 0, rotationDeg: 270, miroir: false }).rotationDeg).toBe(0);
    expect(tournerDe90({ xMm: 0, yMm: 0, rotationDeg: 0, miroir: false }, -1).rotationDeg).toBe(270);
  });
});

describe("épaisseur commune", () => {
  it("cloison 4 1/2 po par défaut, extérieur 6 1/2 po, relevée d'abord, 0 pour une aire ouverte", () => {
    const base = { epaisseurReleveeMm: null, nature: null, genre: "PLEIN" as const };
    expect(epaisseurCommune(base, base)).toBe(EPAISSEUR_CLOISON_MM);
    expect(epaisseurCommune({ ...base, nature: "EXTERIEUR" }, base)).toBe(EPAISSEUR_EXTERIEUR_MM);
    expect(epaisseurCommune({ ...base, epaisseurReleveeMm: 140 }, { ...base, epaisseurReleveeMm: 120 })).toBe(140);
    expect(epaisseurCommune({ ...base, genre: "OUVERT" }, base)).toBe(0);
  });
});

describe("aimantation", () => {
  const A = piece("a", rectangle("A", 3000, 4000));
  const fixes = [placerPiece(A)];

  it("colle le mur à l'épaisseur de cloison et aligne les coins", () => {
    const B = piece("b", rectangle("B", 2000, 4000), { xMm: 3200, yMm: 80 });
    const r = aimanter(B, fixes);
    expect(r.placement.xMm).toBe(3000 + EPAISSEUR_CLOISON_MM);
    expect(r.placement.yMm).toBe(0);
    expect(r.coinAligne).toBe(true);
    expect(r.colles[0]).toMatchObject({ murMobile: "m4", pieceFixe: "a", murFixe: "m2", epaisseurMm: EPAISSEUR_CLOISON_MM });
  });

  it("prend l'épaisseur relevée sur la fiche", () => {
    const B = piece("b", rectangle("B", 2000, 4000, { m4: { epaisseur: ok(140) } }), { xMm: 3050, yMm: 0 });
    expect(aimanter(B, fixes).placement.xMm).toBe(3140);
  });

  it("aire ouverte (deux limites ouvertes) : les pièces se touchent", () => {
    const Ao = piece("a", rectangle("A", 3000, 4000, { m2: { genre: "OUVERT" } }));
    const B = piece("b", rectangle("B", 2000, 4000, { m4: { genre: "OUVERT" } }), { xMm: 3100, yMm: 0 });
    expect(aimanter(B, [placerPiece(Ao)]).placement.xMm).toBe(3000);
  });

  it("trop loin : rien ne bouge", () => {
    const B = piece("b", rectangle("B", 2000, 4000), { xMm: 4200, yMm: 37 });
    const r = aimanter(B, fixes);
    expect(r.colles).toHaveLength(0);
    expect(r.placement).toEqual(B.placement);
  });

  it("ignore les pièces d'un autre étage", () => {
    const B = piece("b", rectangle("B", 2000, 4000), { xMm: 3200 }, "e2");
    expect(aimanter(B, fixes).colles).toHaveLength(0);
  });

  it("pièce en dessous : colle au mur du bas et glisse jusqu'au coin", () => {
    const B = piece("b", rectangle("B", 3000, 2000), { xMm: 150, yMm: 4200 });
    const r = aimanter(B, fixes);
    expect(r.placement).toMatchObject({ xMm: 0, yMm: 4000 + EPAISSEUR_CLOISON_MM });
  });
});

describe("murs communs, portes et chevauchements", () => {
  const A = (elements = [porte("pa", "m2", 1000)]) => piece("a", rectangle("Cuisine", 3000, 4000, {}, elements));
  // Le mur de gauche de B (m4) monte depuis le bas : une porte en y ∈ [1000, 1810] y est à 4000 − 1810 = 2190 de son début.
  const B = (elements = [porte("pb", "m4", 2190)], h = 4000) => piece("b", rectangle("Salon", 2000, h, {}, elements), { xMm: 3000 + EPAISSEUR_CLOISON_MM });

  it("trouve le mur commun, sa longueur et son épaisseur", () => {
    const r = analyserEtage([A(), B()]);
    expect(r.communs).toHaveLength(1);
    expect(r.communs[0]).toMatchObject({ a: { pieceId: "a", murRef: "m2" }, b: { pieceId: "b", murRef: "m4" }, longueurMm: 4000, epaisseurPlanMm: 114, ecartEpaisseurMm: 0, surA: [0, 4000], surB: [0, 4000] });
    expect(r.constats).toHaveLength(0);
  });

  it("mur commun partiel", () => {
    const r = analyserEtage([A([]), B([], 2500)]);
    expect(r.communs[0].longueurMm).toBe(2500);
    expect(r.communs[0].surA).toEqual([0, 2500]);
    expect(r.communs[0].surB).toEqual([0, 2500]);
  });

  it("porte des deux côtés au même endroit : appariée, aucun constat", () => {
    const r = analyserEtage([A(), B()]);
    expect(r.paires).toHaveLength(1);
    expect(r.paires[0]).toMatchObject({ ecartPositionMm: 0, ecartLargeurMm: 0, incertaine: false });
  });

  it("porte décalée : constat avec l'écart en mm", () => {
    const r = analyserEtage([A(), B([porte("pb", "m4", 2150)])]);
    const c = r.constats.find((x) => x.genre === "porte-decalee");
    expect(c?.ecartMm).toBe(40);
    expect(c?.gravite).toBe("erreur");
    expect(c?.message).toMatch(/40 mm/);
  });

  it("porte plus étroite d'un côté : constat de largeur", () => {
    const r = analyserEtage([A(), B([porte("pb", "m4", 2190, 760)])]);
    expect(r.constats.find((x) => x.genre === "porte-largeur")?.ecartMm).toBe(-50);
  });

  it("porte d'un seul côté : constat « absente »", () => {
    const r = analyserEtage([A(), B([])]);
    const c = r.constats.find((x) => x.genre === "porte-absente");
    expect(c?.message).toMatch(/Salon/);
  });

  it("porte pas mesurée : constat seulement indicatif", () => {
    const sansPos = porte("pb", "m4", 0, 810, { position: { mm: null, etat: "NON_MESUREE" } });
    const r = analyserEtage([A(), B([sansPos])]);
    expect(r.constats.every((c) => c.gravite === "info")).toBe(true);
  });

  it("pièces trop rapprochées : constat d'épaisseur", () => {
    const Bp = piece("b", rectangle("Salon", 2000, 4000), { xMm: 3050 });
    const r = analyserEtage([A([]), Bp]);
    const c = r.constats.find((x) => x.genre === "epaisseur");
    expect(c?.ecartMm).toBe(-64);
    expect(c?.gravite).toBe("erreur");
  });

  it("statuts différents des deux côtés d'un mur commun", () => {
    const Bs = piece("b", rectangle("Salon", 2000, 4000, { m4: { statut: "A_DEMOLIR" } }), { xMm: 3114 });
    expect(analyserEtage([A([]), Bs]).constats.some((c) => c.genre === "statut-mur")).toBe(true);
  });

  it("chevauchement détecté avec son aire", () => {
    const Bc = piece("b", rectangle("Salon", 2000, 4000), { xMm: 2500 });
    const r = analyserEtage([A([]), Bc]);
    expect(r.chevauchements).toHaveLength(1);
    expect(Math.abs(r.chevauchements[0].aireMm2 - 2_000_000) / 2_000_000).toBeLessThan(0.03);
    expect(r.constats.some((c) => c.genre === "chevauchement")).toBe(true);
  });

  it("deux pièces qui se touchent seulement ne se chevauchent pas", () => {
    const Bt = piece("b", rectangle("Salon", 2000, 4000, { m4: { genre: "OUVERT" } }), { xMm: 3000 });
    const At = piece("a", rectangle("Cuisine", 3000, 4000, { m2: { genre: "OUVERT" } }));
    expect(analyserEtage([At, Bt]).chevauchements).toHaveLength(0);
  });
});

describe("bilan d'un étage", () => {
  it("aire, périmètre extérieur et emprise de deux pièces collées", () => {
    const A = piece("a", rectangle("A", 3000, 4000));
    const B = piece("b", rectangle("B", 2000, 4000), { xMm: 3114 });
    const { bilan, pieces } = analyserEtage([A, B]);
    expect(bilan.aireMm2).toBe(20_000_000);
    expect(bilan.aireM2).toBe(20);
    expect(bilan.airePi2).toBe(215);
    // Hors tout : 165 + 3000 + 114 + 2000 + 165 = 5444 sur 4000 + 2 × 165 = 4330.
    expect(bilan.rectangle.largeurMm).toBe(5444);
    expect(bilan.rectangle.profondeurMm).toBe(4330);
    expect(bilan.perimetreExterieurMm).toBe(2 * (5444 + 4330));
    expect(Math.abs(bilan.empriseMm2 - 5444 * 4330)).toBeLessThan(2);
    // Murs non partagés : épaisseur extérieure ; mur commun : cloison.
    expect(pieces[0].murs[0].epaisseurMm).toBe(EPAISSEUR_EXTERIEUR_MM);
    expect(pieces[0].murs[1].epaisseurMm).toBe(EPAISSEUR_CLOISON_MM);
  });

  it("place une nouvelle pièce à droite sans chevauchement", () => {
    const A = placerPiece(piece("a", rectangle("A", 3000, 4000)));
    const loc = preparerPiece(rectangle("B", 2000, 2000));
    expect(placementLibre([A], "e1", loc)).toEqual({ xMm: 4000, yMm: 0, rotationDeg: 0, miroir: false });
    expect(placementLibre([A], "e2", loc)).toEqual({ xMm: 0, yMm: 0, rotationDeg: 0, miroir: false });
  });
});
