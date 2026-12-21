import { describe, expect, it } from "vitest";
import { lireAdresse, lireRangee, signalDuPermis } from "./permis-quebec";

const rangee = (o: Partial<Record<string, string>> = {}) => ({
  NUMERO_PERMIS: "20260811-069D", DATE_DELIVRANCE: "2026-09-04", ADRESSE_TRAVAUX: "3512 Chemin Sainte-Foy Québec Québec G1X1S8",
  DOMAINE: "Constructions et aménagements accessoires", TYPE_PERMIS: "Certificat d'autorisation", ARRONDISSEMENT: "Sainte-Foy–Sillery–Cap-Rouge",
  RAISON: "Installation d'une piscine creusée ou semi-creusée", LONGITUDE: "-71.329", LATITUDE: "46.767", ...o,
});
const depuis = new Date("2026-06-01T00:00:00Z");

describe("signalDuPermis", () => {
  it("retient les permis utiles à Exemple, avec la bonne priorité", () => {
    expect(signalDuPermis("Installation d'une piscine creusée ou semi-creusée")?.cle).toBe("piscine-creusee");
    expect(signalDuPermis("Construction d'un nouveau bâtiment d'habitation de 1 à 3 logements")?.cle).toBe("maison-neuve");
    expect(signalDuPermis("Ajout d'un garage attaché à la résidence")?.cle).toBe("garage");
    expect(signalDuPermis("Transformation d'un abri d'auto en garage")?.cle).toBe("garage");
    expect(signalDuPermis("Agrandissement d'un bâtiment résidentiel de 1 à 3 logements")?.cle).toBe("agrandissement");
    expect(signalDuPermis("Ajout, agrandissement ou remplacement d'une galerie, perron, balcon, terrasse, escalier ou toute autre construction similaire")?.cle).toBe("galerie");
    expect(signalDuPermis("Aménagement d'un mur de soutènement de 2 mètres et moins situé en cour latérale ou arrière")?.cle).toBe("mur-soutenement");
    expect(signalDuPermis("Installation d'une piscine hors terre")?.cle).toBe("piscine-hors-terre");
  });
  it("ignore ce qui ne mène pas à des travaux pour Exemple", () => {
    for (const r of ["Abattage d'arbre", "Installation d'un branchement d'aqueduc ou d'égout", "Installation ou modification d'une enseigne d'identification sur bâtiment",
      "Construction d'un nouveau bâtiment d'habitation multifamilial de 9 logements et plus", "Agrandissement d'un bâtiment industriel, commercial ou institutionnel",
      "Changement ou rénovation de fenêtres sans modification des dimensions"]) {
      expect(signalDuPermis(r)).toBeNull();
    }
  });
});

describe("lireAdresse", () => {
  it("sépare l'adresse et le code postal", () => {
    expect(lireAdresse("3512 Chemin Sainte-Foy Québec Québec G1X1S8")).toEqual({ adresse: "3512 Chemin Sainte-Foy, Québec", codePostal: "G1X 1S8" });
    expect(lireAdresse(" 12  Rue des Érables Québec Québec  ")).toEqual({ adresse: "12 Rue des Érables, Québec", codePostal: null });
  });
  it("refuse une adresse sans numéro civique (terrain, lot)", () => {
    expect(lireAdresse(" Chemin Sainte-Foy Québec Québec ")).toBeNull();
  });
});

describe("lireRangee", () => {
  it("permis retenu : signal, date, coordonnées", () => {
    const p = lireRangee(rangee(), depuis)!;
    expect(p.signal).toBe("piscine-creusee");
    expect(p.codePostal).toBe("G1X 1S8");
    expect(p.dateDelivrance.toISOString().slice(0, 10)).toBe("2026-09-04");
    expect(p.latitude).toBe(46.767);
  });
  it("écarte : trop ancien, sans adresse, sans signal, date illisible, numéro vide", () => {
    expect(lireRangee(rangee({ DATE_DELIVRANCE: "2026-01-04" }), depuis)).toBeNull();
    expect(lireRangee(rangee({ ADRESSE_TRAVAUX: " Chemin Sainte-Foy Québec Québec " }), depuis)).toBeNull();
    expect(lireRangee(rangee({ RAISON: "Abattage d'arbre" }), depuis)).toBeNull();
    expect(lireRangee(rangee({ DATE_DELIVRANCE: "n/d" }), depuis)).toBeNull();
    expect(lireRangee(rangee({ NUMERO_PERMIS: " " }), depuis)).toBeNull();
  });
  it("coordonnées absentes → null (pas 0)", () => {
    const p = lireRangee(rangee({ LATITUDE: "", LONGITUDE: "0" }), depuis)!;
    expect(p.latitude).toBeNull();
    expect(p.longitude).toBeNull();
  });
});
