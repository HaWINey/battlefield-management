import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import demoCuisine from "@/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { configSceneSchema } from "@/lib/configurateur-3d/scene/schema";
import { CATALOGUE_PILOTE } from "@/lib/configurateur-3d/materials/catalogue";
import { listeCaissons } from "@/lib/configurateur-3d/caissons-ebeniste";
import { CaissonsPdf } from "./caissons-pdf";

describe("PDF des caissons pour l'ébéniste (H4)", () => {
  it("se rend pour la cuisine Démo (tableau + élévations)", async () => {
    const liste = listeCaissons(configSceneSchema.parse(demoCuisine), null, CATALOGUE_PILOTE);
    const el = createElement(CaissonsPdf, { data: { entete: ["Liste des caissons — Cuisine, secteur Québec", "Conception 3D, version 3 signée"], liste, imprimeLe: "3 déc. 2026" } }) as unknown as Parameters<typeof renderToBuffer>[0];
    const pdf = await renderToBuffer(el);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.length).toBeGreaterThan(3000);
    if (process.env.CAISSONS_PDF_SORTIE) writeFileSync(process.env.CAISSONS_PDF_SORTIE, pdf); // aperçu à la main
  }, 30000);
});
