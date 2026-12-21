import { describe, expect, it } from "vitest";
import demoCuisine from "@/lib/configurateur-3d/fixtures/demo-cuisine.json";
import cuisineL from "@/lib/configurateur-3d/fixtures/cuisine-l-ilot-carrousel.json";
import type { ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import { codeCompletMilmonde, traduireMilmonde, STANDARDS_MILMONDE as S } from "./traduire";
import { accessoiresMilmonde, familleAccessoire, modulesMilmonde } from "./catalogue";

const catalogue = modulesMilmonde();
const traduire = (scene: unknown, extra: Partial<Parameters<typeof traduireMilmonde>[0]> = {}) =>
  traduireMilmonde({ scene: scene as ConfigScene, catalogue, ...extra });

describe("catalogue Milmonde", () => {
  it("44 modules et 9 accessoires (catalogue fictif), aucun validé d'avance", () => {
    expect(catalogue).toHaveLength(44);
    expect(accessoiresMilmonde()).toHaveLength(9);
    expect(catalogue.every((m) => m.valide === false)).toBe(true);
    expect(new Set(catalogue.map((m) => m.code)).size).toBe(44);
  });
  it("familles d'accessoires", () => {
    expect(familleAccessoire("PAN")).toBe("panneau");
    expect(familleAccessoire("CFO90")).toBe("filler");
    expect(familleAccessoire("F")).toBe("filler");
    expect(familleAccessoire("WMS-A")).toBe("tablette");
    expect(familleAccessoire("HCB")).toBe("autre");
  });
});

describe("code complet au format Milmonde (exemples du spec book)", () => {
  it("largeur seule si hauteur et profondeur standard", () => {
    expect(codeCompletMilmonde("B", 15, S.hauteurBas, S.profondeurBas, { hauteur: S.hauteurBas, profondeur: S.profondeurBas })).toBe("B15");
    expect(codeCompletMilmonde("SB-TD", 36, S.hauteurBas, S.profondeurBas, { hauteur: S.hauteurBas, profondeur: S.profondeurBas })).toBe("SB-TD36");
  });
  it("« - » entre un code qui finit par un chiffre et la largeur", () => {
    expect(codeCompletMilmonde("DB4", 18, S.hauteurBas, S.profondeurBas, { hauteur: S.hauteurBas, profondeur: S.profondeurBas })).toBe("DB4-18");
  });
  it("largeur-hauteur-profondeur sinon, en décimal", () => {
    expect(codeCompletMilmonde("W", 36, 18, 24.75, {})).toBe("W36-18-24.75");
    expect(codeCompletMilmonde("P", 30, 90, 24.75, {})).toBe("P30-90-24.75");
    expect(codeCompletMilmonde("W", 29.25, 36, 12.75, {})).toBe("W29.25-36-12.75");
    expect(codeCompletMilmonde("MOC", 36, 90, 24.75, {})).toBe("MOC36-90-24.75");
  });
});

describe("traduction de la cuisine Démo", () => {
  const t = traduire(demoCuisine);
  it("chaque code existe au catalogue", () => {
    const codes = new Set(catalogue.map((m) => m.code));
    for (const l of t.lignes) expect(codes.has(l.code), l.codeComplet).toBe(true);
    expect(t.avertissements.filter((a) => a.message.includes("absent du catalogue"))).toEqual([]);
  });
  it("bas au standard Milmonde (34-3/4 × 23-3/4) : largeur seule", () => {
    const bas = t.lignes.filter((l) => l.zone === "bas" && l.code.startsWith("BD"));
    expect(bas.length).toBeGreaterThan(0);
    for (const l of bas) {
      expect(l.hauteur).toBe(S.hauteurBas);
      expect(l.profondeur).toBe(S.profondeurBas);
      expect(l.codeComplet).toBe(`BD${l.largeur}`);
    }
  });
  it("évier, four sous la plaque, armoire au-dessus du frigo", () => {
    expect(t.lignes.some((l) => l.code === "SB-FD")).toBe(true);
    expect(t.lignes.some((l) => l.code === "BO")).toBe(true);
    const frigo = t.lignes.find((l) => l.description.includes("frigo"));
    expect(frigo?.code).toBe("W");
    expect(frigo?.profondeur).toBe(S.profondeurHautFrigo);
  });
  it("les rangées longues sont découpées en caissons d'au plus 54 po ; un seul SB-FD par cuve", () => {
    for (const l of t.lignes) expect(l.largeur, l.codeComplet).toBeLessThanOrEqual(54);
    expect(t.lignes.filter((l) => l.code === "SB-FD").length).toBe(1);
    expect(t.lignes.some((l) => l.description.includes("caisson 1 de"))).toBe(true);
  });
  it("lignes numérotées dans l'ordre, pentures à confirmer", () => {
    expect(t.lignes.map((l) => l.ligne)).toEqual(t.lignes.map((_, i) => i + 1));
    expect(t.lignes.filter((l) => l.pentures).every((l) => l.penturesAConfirmer)).toBe(true);
    expect(t.avertissements.some((a) => a.message.startsWith("Pentures déduites"))).toBe(true);
  });
  it("plinthe en longueurs de 96 po, fiches des électros exigées", () => {
    const pl = t.accessoires.find((a) => a.code === "BB-100");
    expect(pl?.qte).toBeGreaterThan(0);
    expect(t.entete.electros).toBe(true);
    expect(t.avertissements.some((a) => a.niveau === "bloquant" && a.message.includes("Fiches techniques"))).toBe(true);
  });
  it("lignes du catalogue non validées : signalées (info)", () => {
    expect(t.avertissements.some((a) => a.niveau === "info" && a.message.includes("pas encore validée"))).toBe(true);
    const valide = traduire(demoCuisine, { catalogue: catalogue.map((m) => ({ ...m, valide: true })) });
    expect(valide.avertissements.some((a) => a.message.includes("pas encore validée"))).toBe(false);
  });
});

describe("traduction de la cuisine en L avec îlot et carrousel", () => {
  const t = traduire(cuisineL);
  it("coins, colonne micro-ondes, panneau de lave-vaisselle, boîte de hotte", () => {
    const codes = t.lignes.map((l) => l.code);
    expect(codes).toContain("BER");
    expect(codes).toContain("WCD");
    expect(codes).toContain("SMO");
    expect(t.accessoires.some((a) => a.code === "PANNEAU LV")).toBe(true);
    expect(t.accessoires.some((a) => a.code === "HCB")).toBe(true);
  });
  it("banc de tiroirs de l'îlot : DB3 par colonne, bouts de l'îlot finis", () => {
    const ilot = t.lignes.filter((l) => l.zone === "ilot");
    expect(ilot.length).toBeGreaterThanOrEqual(2);
    expect(ilot.every((l) => l.code === "DB3")).toBe(true);
    expect(ilot[0].cotesFinis).toContain("G");
    expect(ilot[ilot.length - 1].cotesFinis).toContain("D");
  });
  it("dessous des armoires du haut fini (B) sauf au-dessus du frigo", () => {
    const hauts = t.lignes.filter((l) => l.code === "W" && !l.description.includes("frigo") && l.hauteur > 30);
    expect(hauts.some((l) => l.cotesFinis.includes("B"))).toBe(true);
  });
});

describe("finis : traduction Milmonde obligatoire", () => {
  it("fini sans refFabricant = avertissement bloquant ; avec = en-tête remplie", () => {
    const sans = traduire(demoCuisine, { finis: { armoiresBas: { cle: "grege", nom: "Grège" } } });
    expect(sans.avertissements.some((a) => a.niveau === "bloquant" && a.message.includes("Grège"))).toBe(true);
    const avec = traduire(demoCuisine, {
      enteteDefaut: { construction: "Mélamine blanche MB (uni 555)" },
      finis: { armoiresBas: { cle: "grege", nom: "Grège", ref: { modele: "Shaker 2 pièces (Howse)", materiau: "MDF", couleur: "H2O-BC-502", lustre: "10%" } } },
    });
    expect(avec.avertissements.some((a) => a.message.includes("Grège"))).toBe(false);
    expect(avec.entete).toMatchObject({ materiel: "MDF", lustre: "10%", styleBas: "Shaker 2 pièces (Howse)", construction: "Mélamine blanche MB (uni 555)" });
    expect(avec.entete.couleur).toContain("H2O-BC-502");
  });
});
