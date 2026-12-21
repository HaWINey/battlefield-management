import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import demoCuisine from "@/lib/configurateur-3d/fixtures/demo-cuisine.json";
import type { ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import { cocher, ecrireCellule, remplirPresentationMilmonde, texteCellule, type DossierXlsx } from "./xlsx";
import { traduireMilmonde } from "./traduire";
import { ENTETE_DEFAUT_MILMONDE, modulesMilmonde } from "./catalogue";
import type { LigneModule } from "../types";

const CHEMIN_GABARIT = path.resolve(__dirname, "../../../../templates/fabricants/milmonde/page-presentation-fr.xlsx");
// Gabarit du fabricant non distribué (droits) : déposez-le à CHEMIN_GABARIT pour activer ces tests.
const GABARIT = existsSync(CHEMIN_GABARIT) ? readFileSync(CHEMIN_GABARIT) : Buffer.alloc(0);

function dossier(lignes?: LigneModule[]): DossierXlsx {
  const t = traduireMilmonde({ scene: demoCuisine as unknown as ConfigScene, catalogue: modulesMilmonde(), enteteDefaut: ENTETE_DEFAUT_MILMONDE });
  return {
    type: "SOUMISSION", distributeur: "Exemple Construction (1234-5678 Québec inc.)", reference: "OPERATRICE-TEST-cuisine", contact: "Alex Admin", dateRequise: "2026-12-18",
    livraison: { noCivique: "144", rue: "rue Principale", ville: "Québec", province: "QC", pays: "Canada", codePostal: "G3A 0A1", telephone: "418 555-0142", etage: "RDC", acces: "escalier" },
    entete: { ...t.entete, materiel: "MDF", couleur: "H2O-BC-502", lustre: "10%" },
    lignes: (lignes ?? t.lignes).map((l) => ({ ...l, croquis: "E1" })), accessoires: t.accessoires,
    verification: { presentation: true, plans: true, descriptions: true, options: false, moulures: true, fillers: true, electros: false, autre: false },
  };
}

const lire = (buf: Buffer) => XLSX.read(buf, { type: "buffer" });
const val = (wb: XLSX.WorkBook, feuille: string, ref: string) => wb.Sheets[feuille]?.[ref]?.v;

describe("outils XML", () => {
  it("cocher : le □ devant l'option devient ☒", () => {
    expect(cocher("□ 10%              □ 35% ", "10%")).toBe("☒ 10%              □ 35% ");
    expect(cocher("□ 10%              □ 35% ", "35%")).toBe("□ 10%              ☒ 35% ");
    expect(cocher("□ Intermat 110° \n□ Sensys 110° (fermeture en douceur)", "Sensys")).toBe("□ Intermat 110° \n☒ Sensys 110° (fermeture en douceur)");
    expect(cocher("□ Mélamine blanche MB", "melamine blanche")).toBe("☒ Mélamine blanche MB");
    expect(cocher("□ Oui", "Non")).toBe("□ Oui");
  });
  it("écrire une cellule garde son style ; crée la cellule ou la rangée au besoin", () => {
    const f = `<sheetData><row r="2"><c r="A2" s="3"/><c r="C2" s="4" t="s"><v>0</v></c></row></sheetData>`;
    const a = ecrireCellule(f, "A2", "Bonjour & <toi>");
    expect(a).toContain(`<c r="A2" s="3" t="inlineStr"><is><t xml:space="preserve">Bonjour &amp; &lt;toi&gt;</t></is></c>`);
    const b = ecrireCellule(a, "B2", 5);
    expect(b.indexOf(`r="B2"`)).toBeGreaterThan(b.indexOf(`r="A2"`));
    expect(b.indexOf(`r="B2"`)).toBeLessThan(b.indexOf(`r="C2"`));
    const c = ecrireCellule(b, "A4", "x");
    expect(c).toContain(`<row r="4"><c r="A4" t="inlineStr">`);
    expect(texteCellule(c, "C2", ["partagé"])).toBe("partagé");
  });
});

describe.skipIf(!existsSync(CHEMIN_GABARIT))("page de présentation Milmonde remplie", () => {
  it("valeurs, cases cochées, listes et vérification ; mise en page intacte", async () => {
    const wb = lire(await remplirPresentationMilmonde(GABARIT, dossier()));
    expect(wb.SheetNames).toEqual(["PAGE PRÉSENTATION fr", "LISTE MODULE", "LISTE ACC.", "LISTE VÉRIFICATION"]);
    const P = "PAGE PRÉSENTATION fr";
    expect(val(wb, P, "A1")).toBeUndefined();
    expect(val(wb, P, "A11")).toBe("☒ Soumission seulement");
    expect(val(wb, P, "A12")).toBe("□ Soumission pour commander");
    expect(val(wb, P, "B15")).toBe("Exemple Construction (1234-5678 Québec inc.)");
    expect(val(wb, P, "G15")).toBe("OPERATRICE-TEST-cuisine");
    expect(String(val(wb, P, "A17"))).toContain("☒ courriel");
    expect(val(wb, P, "C23")).toBe("Québec");
    expect(String(val(wb, P, "D28"))).toMatch(/☒ Escalier/);
    expect(val(wb, P, "B32")).toBe("MDF");
    expect(String(val(wb, P, "B38"))).toMatch(/^☒ 10%/);
    expect(String(val(wb, P, "E33"))).toMatch(/^☒ Mélamine blanche/);
    expect(String(val(wb, P, "G33"))).toMatch(/^☒ AvanTech/);
    expect(String(val(wb, P, "G34"))).toMatch(/☒ Anthracite/);
    expect(String(val(wb, P, "E39"))).toMatch(/☒ Sensys/);
    expect(String(val(wb, P, "E51"))).toBe("☒ Oui");
    expect(String(val(wb, P, "B54"))).toContain("Électros");
    const M = "LISTE MODULE";
    expect(val(wb, M, "A5")).toBe(1);
    expect(String(val(wb, M, "C5"))).toMatch(/^W/);
    expect(val(wb, M, "K5")).toBe("E1");
    expect(val(wb, M, "A3")).toBe("Ligne No. ");
    expect(String(val(wb, M, "A36"))).toContain("LISTE DE MODULES");
    expect(val(wb, "LISTE ACC.", "C6")).toBe("F");
    const V = "LISTE VÉRIFICATION";
    expect(val(wb, V, "B13")).toBe("þ");
    expect(val(wb, V, "B20")).toBe("r");
    expect(wb.Sheets[M]["!merges"]?.length).toBeGreaterThan(20);
  });
  it("plus de 30 modules : onglet LISTE MODULE 2 ajouté après le premier", async () => {
    const base = dossier().lignes[0];
    const lignes = Array.from({ length: 41 }, (_, i) => ({ ...base, ligne: i + 1 }));
    const wb = lire(await remplirPresentationMilmonde(GABARIT, dossier(lignes)));
    expect(wb.SheetNames).toEqual(["PAGE PRÉSENTATION fr", "LISTE MODULE", "LISTE MODULE 2", "LISTE ACC.", "LISTE VÉRIFICATION"]);
    expect(val(wb, "LISTE MODULE", "A34")).toBe(30);
    expect(val(wb, "LISTE MODULE", "A35")).toBe("FOURNIR LES PLANS ET ÉLÉVATIONS SI POSSIBLE");
    expect(val(wb, "LISTE MODULE 2", "A5")).toBe(31);
    expect(val(wb, "LISTE MODULE 2", "A15")).toBe(41);
    expect(val(wb, "LISTE MODULE 2", "A16")).toBeUndefined();
  });
});
