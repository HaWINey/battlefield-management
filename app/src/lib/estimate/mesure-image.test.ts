import { describe, it, expect } from "vitest";
import { latLngVersPixel, lireRefImage, mesurerForme, metresParPixelCarte, piedsParPixelCarte, piedsParPixelPlan, pixelVersLatLng, total } from "./mesure-image";

describe("Mesure sur carte et sur plan (R22, R23)", () => {
  it("échelle Web Mercator : ~0,149 m/px au zoom 20 à l'équateur ; × cos(lat) à Québec ; scale 2 divise par 2", () => {
    expect(metresParPixelCarte(0, 20)).toBeCloseTo(0.1493, 4);
    expect(metresParPixelCarte(46.81, 20)).toBeCloseTo(0.1493 * Math.cos((46.81 * Math.PI) / 180), 4);
    expect(metresParPixelCarte(46.81, 20, 2)).toBeCloseTo(metresParPixelCarte(46.81, 20) / 2, 6);
  });
  it("pixel ↔ lat/lng : aller-retour exact, centre de l'image = centre de la carte", () => {
    const c = { lat: 46.8139, lng: -71.208 };
    const ll = pixelVersLatLng([320, 320], c, 20, 640);
    expect(ll[0]).toBeCloseTo(c.lat, 9);
    expect(ll[1]).toBeCloseTo(c.lng, 9);
    const p = latLngVersPixel(pixelVersLatLng([100, 500], c, 20, 640), c, 20, 640);
    expect(p[0]).toBeCloseTo(100, 6);
    expect(p[1]).toBeCloseTo(500, 6);
  });
  it("un carré de 100 px au zoom 20 à Québec ≈ (100 × pi/px)² pi²", () => {
    const k = piedsParPixelCarte(46.81, 20);
    const carre = { type: "surface" as const, points: [[0, 0], [100, 0], [100, 100], [0, 100]] as [number, number][] };
    expect(mesurerForme(carre, k)).toBeCloseTo((100 * k) ** 2, 6);
  });
  it("plan : 2 points à 200 px pour 20 pi → 0,1 pi/px ; rectangle 300 × 200 px = 600 pi² ; polyligne = 50 pi", () => {
    const k = piedsParPixelPlan([0, 0], [200, 0], 20)!;
    expect(k).toBe(0.1);
    expect(mesurerForme({ type: "surface", points: [[0, 0], [300, 0], [300, 200], [0, 200]] }, k)).toBeCloseTo(600, 6);
    expect(mesurerForme({ type: "longueur", points: [[0, 0], [300, 0], [300, 200]] }, k)).toBeCloseTo(50, 6);
    expect(piedsParPixelPlan([0, 0], [0, 0], 10)).toBeNull();
  });
  it("total : surfaces additionnées séparément des longueurs ; surface à moins de 3 points = 0", () => {
    const f = [
      { type: "surface" as const, points: [[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][] },
      { type: "surface" as const, points: [[0, 0], [10, 0]] as [number, number][] },
      { type: "longueur" as const, points: [[0, 0], [10, 0]] as [number, number][] },
    ];
    expect(total(f, "surface", 1)).toBe(100);
    expect(total(f, "longueur", 1)).toBe(10);
  });
  it("référence de ligne : seulement CARTE ou PLAN, JSON valide", () => {
    expect(lireRefImage("CARTE", JSON.stringify({ source: "CARTE", params: ["surface"], formes: [] }))?.params).toEqual(["surface"]);
    expect(lireRefImage("SAISIE", "{}")).toBeNull();
    expect(lireRefImage("PLAN", "x")).toBeNull();
  });
});
