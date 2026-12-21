// Plan 18 (porte-à-porte), chantier A : la liste de départ des règles couvre tout le territoire, sans lien direct inventé.
import { describe, expect, it } from "vitest";
import { REGLEMENTS_DEPART, matriculeDecoupe } from "./reglements";
import { CODES_TERRITOIRE, TERRITOIRE, categorieRetenue, normaliserCode } from "./territoire";

describe("règles municipales de départ", () => {
  it("une fiche par ville du territoire, et rien d'autre", () => {
    expect(new Set(REGLEMENTS_DEPART.map((r) => r.codeMunicipalite))).toEqual(new Set(CODES_TERRITOIRE));
    expect(REGLEMENTS_DEPART).toHaveLength(TERRITOIRE.length);
  });
  it("heures et jours de l'étude ; aucun lien direct ; liens en https sauf CIBGM", () => {
    for (const r of REGLEMENTS_DEPART) {
      expect(r.jours).toEqual([1, 2, 3, 4, 5, 6]);
      expect([r.heureDebut, r.heureFin]).toEqual(["09:00", "20:00"]);
      expect(r.lienRoleDirect).toBe(false);
      if (r.lienRole && !r.lienRole.includes("cibgm.ca")) expect(r.lienRole.startsWith("https://")).toBe(true);
    }
    const q = REGLEMENTS_DEPART.find((r) => r.ville === "Québec")!;
    expect(q.dureePermisJours).toBe(90);
    expect(q.lienReglement).toContain("R.V.Q.42");
  });
  it("matricule découpé 4-2-4-1-3-4", () => {
    expect(matriculeDecoupe("617210236500000000")).toBe("6172-10-2365-0-000-0000");
    expect(matriculeDecoupe("123")).toBeNull();
  });
});

describe("territoire", () => {
  it("codes sur 5 chiffres, uniques", () => {
    expect(TERRITOIRE.every((m) => /^\d{5}$/.test(m.code))).toBe(true);
    expect(CODES_TERRITOIRE.size).toBe(TERRITOIRE.length);
    expect(normaliserCode("1023")).toBe("01023");
  });
  it("catégories", () => {
    expect(categorieRetenue("RESI", 1)).toBe(true);
    expect(categorieRetenue("SERV", 3)).toBe(true);
    expect(categorieRetenue("SERV", null)).toBe(false);
    expect(categorieRetenue("TEVA", 1)).toBe(false);
  });
});
