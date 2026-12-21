import { describe, expect, it } from "vitest";
import sharp from "sharp";
import demoCuisine from "@/lib/configurateur-3d/fixtures/demo-cuisine.json";
import cuisineL from "@/lib/configurateur-3d/fixtures/cuisine-l-ilot-carrousel.json";
import type { ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import { traduireMilmonde } from "./milmonde/traduire";
import { modulesMilmonde } from "./milmonde/catalogue";
import { croquisParLigne, droiteDe, elevationsFabricant, murDerriere, planFabricantSvg } from "./plans-svg";
import { livraisonDepuisAdresse } from "./demande";

for (const [nom, brut] of [["Démo", demoCuisine], ["cuisine en L", cuisineL]] as const) {
  const scene = brut as unknown as ConfigScene;
  const t = traduireMilmonde({ scene, catalogue: modulesMilmonde() });
  describe(`plans pour le fabricant : ${nom}`, () => {
    it("chaque ligne a sa géométrie et paraît dans UNE élévation exactement", () => {
      expect(t.lignes.every((l) => l.geo)).toBe(true);
      const elevs = elevationsFabricant(scene, null, t.lignes, t.accessoires);
      const vues = elevs.flatMap((e) => e.lignes);
      expect([...vues].sort((a, b) => a - b)).toEqual(t.lignes.map((l) => l.ligne));
      const croquis = croquisParLigne(elevs);
      expect(t.lignes.every((l) => /^E\d+$/.test(croquis.get(l.ligne) ?? ""))).toBe(true);
      for (const e of elevs) for (const n of e.lignes) expect(e.svg).toContain(t.lignes[n - 1].codeComplet);
    });
    it("plan : chaque code étiqueté, SVG valide pour sharp", async () => {
      const svg = planFabricantSvg(scene, null, t.lignes, { titre: "OPERATRICE-TEST" });
      for (const l of t.lignes) expect(svg).toContain(l.codeComplet);
      const m = await sharp(Buffer.from(svg)).png().toBuffer().then((b) => sharp(b).metadata());
      expect(m.width).toBe(1600);
    });
  });
}

describe("outils", () => {
  it("droite de l'observateur selon la face", () => {
    expect(droiteDe("y+")).toEqual([1, 0]);
    expect(droiteDe("x-")).toEqual([0, 1]);
  });
  it("rangée libre adossée à un mur : rattachée à ce mur ; îlot : à aucun", () => {
    const scene = demoCuisine as unknown as ConfigScene;
    const murs = { murs: [{ id: "m", de: [0, 0] as [number, number], a: [100, 0] as [number, number] }] } as unknown as ConfigScene;
    expect(murDerriere(murs, { x0: 10, x1: 40, y0: 1, y1: 25, z0: 0, z1: 34, face: "y+" })).toBe("m");
    expect(murDerriere(murs, { x0: 10, x1: 40, y0: 60, y1: 84, z0: 0, z1: 34, face: "y+" })).toBeNull();
    void scene;
  });
  it("adresse de Exemple découpée pour la livraison", () => {
    expect(livraisonDepuisAdresse("100, rue Principale", "Québec, QC G1A 1A1", "418 555-0142")).toEqual({
      noCivique: "100", rue: "rue Principale", ville: "Québec", province: "QC", pays: "Canada", codePostal: "G1A 1A1", telephone: "418 555-0142",
    });
  });
  it("PDF des plans : une page par image", async () => {
    const { pdfPlansFabricant } = await import("@/lib/pdf/fabricant-plans-pdf");
    const png = await sharp({ create: { width: 400, height: 200, channels: 3, background: "#fff" } }).png().toBuffer();
    const pdf = await pdfPlansFabricant("OPERATRICE-TEST", "Cuisine", [{ titre: "Vue en plan", png, largeur: 400, hauteur: 200 }, { titre: "E1", png, largeur: 400, hauteur: 200 }]);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect((pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length).toBe(2);
  });
});
