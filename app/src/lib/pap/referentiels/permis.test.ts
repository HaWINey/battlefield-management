// Plan 18 (porte-à-porte), chantier A, T5.1 : tests de la lecture des permis de la Ville de Québec.
import { describe, expect, it } from "vitest";
import { fusionnerPermis, lireLignePermis, type LignePermis } from "./permis";

const l = (p: Partial<LignePermis> = {}): LignePermis => ({
  NUMERO_PERMIS: "20260715-044D", DATE_DELIVRANCE: "2026-10-16", ADRESSE_TRAVAUX: "1591 Rue Annette-Leclerc  Québec Québec G2G2K8",
  DOMAINE: "Constructions et aménagements accessoires", TYPE_PERMIS: "Permis de construction", ARRONDISSEMENT: "Sainte-Foy–Sillery–Cap-Rouge",
  RAISON: "Installation d'une piscine creusée", LONGITUDE: "-71.35573674670565", LATITUDE: "46.779089309750866", ...p,
});

describe("lireLignePermis", () => {
  it("lit une ligne", () => {
    expect(lireLignePermis(l())).toMatchObject({ id: "20260715-044D", date: "2026-10-16", adresse: "1591 Rue Annette-Leclerc Québec Québec G2G2K8", lat: 46.779089309750866, lng: -71.35573674670565 });
  });
  it("sans position → lat/lng null ; sans numéro ou date → null", () => {
    expect(lireLignePermis(l({ LATITUDE: "", LONGITUDE: "" }))).toMatchObject({ lat: null, lng: null });
    expect(lireLignePermis(l({ NUMERO_PERMIS: "" }))).toBeNull();
    expect(lireLignePermis(l({ DATE_DELIVRANCE: "16/10/2026" }))).toBeNull();
  });
  it("fusionne les raisons d'un même permis sans doublon", () => {
    const a = lireLignePermis(l())!;
    const b = lireLignePermis(l({ RAISON: "Abattage d'arbre", DATE_DELIVRANCE: "2026-10-20" }))!;
    const f = fusionnerPermis(fusionnerPermis(a, b), a);
    expect(f.raison).toBe("Installation d'une piscine creusée ; Abattage d'arbre");
    expect(f.date).toBe("2026-10-16");
  });
});
