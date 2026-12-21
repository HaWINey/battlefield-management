/** Plan 18 (T2.1) — distance, cap et prochaine porte du bandeau de l'appli vendeur. */
import { describe, expect, it } from "vitest";
import { boiteDe, capDegres, pointCardinal, prochainePorte, rotationFleche, texteDistance, tuilesDe } from "./geo";

const ici = { lat: 46.85, lng: -71.25 };

describe("géographie du bandeau", () => {
  it("cap vers le nord, l'est, le sud", () => {
    expect(capDegres(ici, { lat: 46.86, lng: -71.25 })).toBeCloseTo(0, 0);
    expect(capDegres(ici, { lat: 46.85, lng: -71.24 })).toBeCloseTo(90, 0);
    expect(capDegres(ici, { lat: 46.84, lng: -71.25 })).toBeCloseTo(180, 0);
    expect(pointCardinal(44)).toBe("le nord-est");
    expect(pointCardinal(359)).toBe("le nord");
  });

  it("flèche relative à la marche", () => {
    expect(rotationFleche(90, null)).toBe(90);
    expect(rotationFleche(90, 120)).toBe(330);
  });

  it("texte de distance", () => {
    expect(texteDistance(4)).toBe("ici");
    expect(texteDistance(37)).toBe("35 m");
    expect(texteDistance(1234)).toBe("1,2 km");
  });

  it("prochaine porte : la plus proche non cognée, non bloquée, ou revisite due", () => {
    const maintenant = new Date("2026-11-21T18:00:00Z");
    const pts = [
      { id: "a", lat: 46.8501, lng: -71.25, donnees: { statutCode: "PAS_INTERESSE" } },
      { id: "b", lat: 46.8502, lng: -71.25, donnees: { bloquee: true } },
      { id: "c", lat: 46.8510, lng: -71.25, donnees: {} },
      { id: "d", lat: 46.8505, lng: -71.25, donnees: { statutCode: "PAS_LA", prochaineVisite: "2026-11-21T17:00:00Z" } },
      { id: "e", lat: 46.8503, lng: -71.25, donnees: { statutCode: "PAS_LA", prochaineVisite: "2026-11-22T17:00:00Z" } },
    ];
    expect(prochainePorte(pts, ici, new Set(), maintenant)?.porte.id).toBe("d");
    expect(prochainePorte(pts, ici, new Set(["d"]), maintenant)?.porte.id).toBe("c");
    expect(prochainePorte(pts, null)).toBeNull();
    const r = prochainePorte(pts, ici, new Set(["d"]), maintenant)!;
    expect(r.distanceM).toBeGreaterThan(100);
    expect(r.cap).toBeCloseTo(0, 0);
  });

  it("boîte et tuiles d'un territoire", () => {
    const b = boiteDe([{ coordinates: [[[-71.26, 46.84], [-71.24, 46.84], [-71.24, 46.86], [-71.26, 46.84]]] }])!;
    expect(b).toEqual({ minLat: 46.84, maxLat: 46.86, minLng: -71.26, maxLng: -71.24 });
    const t = tuilesDe(b, 14);
    expect(t.length).toBeGreaterThan(0);
    expect(t.length).toBeLessThan(10);
    expect(t.every(([z]) => z === 14)).toBe(true);
  });
});
