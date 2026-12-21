import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { clesConception, correspondancesOptions, imagesConception, lireConception, memesChoix, type ConceptionSoumission } from "./conception-soumission";

const base: ConceptionSoumission = {
  configurateurId: "cfg1", version: 7, titre: "Cuisine", source: "client",
  vues: [{ cle: "org/a.jpg", legende: "Cuisine" }, { cle: "org/b.jpg", legende: "Îlot" }],
  realiste: { cle: "org/r.jpg", legende: "Image réaliste" },
  recap: ["Armoires du bas : Vert forêt", "Comptoir : Quartz blanc"],
  correspondances: [],
};

describe("correspondancesOptions", () => {
  const opts = [{ numero: 1, titre: "Quartz" }, { numero: 2, titre: "Stratifié" }];
  it("associe dans l'ordre quand le nombre est le même et garde les lignes qui distinguent", () => {
    const r = correspondancesOptions(opts, [
      { libelle: "Option A", recap: ["Armoires : Blanc", "Comptoir : Quartz"] },
      { libelle: "Option B", recap: ["Armoires : Blanc", "Comptoir : Stratifié"] },
    ]);
    expect(r).toEqual([
      { option: 1, titreOption: "Quartz", combinaison: "Option A", lignes: ["Comptoir : Quartz"] },
      { option: 2, titreOption: "Stratifié", combinaison: "Option B", lignes: ["Comptoir : Stratifié"] },
    ]);
  });
  it("rien quand ce n'est pas simple (nombre différent, une seule combinaison)", () => {
    expect(correspondancesOptions(opts, [{ libelle: "A", recap: [] }])).toEqual([]);
    expect(correspondancesOptions(opts, [{ libelle: "A", recap: [] }, { libelle: "B", recap: [] }, { libelle: "C", recap: [] }])).toEqual([]);
  });
});

describe("lireConception (brouillon de soumission)", () => {
  it("relit une conception et ignore ce qui est inattendu", () => {
    expect(lireConception(null)).toBeNull();
    expect(lireConception({ configurateurId: "x" })).toBeNull();
    const r = lireConception({ ...base, vues: [...base.vues, { cle: 3 }, { cle: "org/c.jpg", legende: "Frigo" }, { cle: "org/d.jpg" }], recap: [...base.recap, 42] });
    expect(r?.vues.map((v) => v.cle)).toEqual(["org/a.jpg", "org/b.jpg", "org/c.jpg"]);
    expect(r?.recap).toEqual(base.recap);
  });
  it("images dans l'ordre d'affichage (réaliste d'abord) et clés à effacer", () => {
    expect(imagesConception(base).map((i) => i.cle)).toEqual(["org/r.jpg", "org/a.jpg", "org/b.jpg"]);
    expect(clesConception(base).sort()).toEqual(["org/a.jpg", "org/b.jpg", "org/r.jpg"]);
    expect(clesConception(null)).toEqual([]);
  });
  it("memesChoix ignore l'ordre des clés et les objets vides", () => {
    expect(memesChoix({ variantes: {}, finis: { a: "1", b: "2" }, murs: {} }, { finis: { b: "2", a: "1" }, variantes: {} })).toBe(true);
    expect(memesChoix({ finis: { a: "1" } }, { finis: { a: "2" } })).toBe(false);
  });
});

describe("PDF de soumission : section « Votre conception »", () => {
  it("ajoutée seulement quand la conception existe (sinon gabarit inchangé)", async () => {
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { SoumissionPdf } = await import("@/lib/pdf/soumission-pdf");
    const { draft, EMISSION, textePdf } = await import("@/lib/marque/rendu-gabarits.test-helper");
    const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
    // image minuscule (PNG 1×1) : react-pdf accepte PNG et JPEG
    const jpeg = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const props = { identite: IDENTITE_OPERATRICE, d: draft(), type: "RENOVATION_INTERIEURE" as const, durees: [3, null], emission: EMISSION, numero: "SOU-2026-0001" };
    const sans = await textePdf(Buffer.from(await renderToBuffer(createElement(SoumissionPdf, props) as never)));
    expect(sans).not.toContain("Votre conception");
    const avec = await textePdf(Buffer.from(await renderToBuffer(createElement(SoumissionPdf, {
      ...props,
      conception: { titre: "Cuisine", realiste: { src: jpeg, legende: "Image réaliste" }, vues: [{ src: jpeg, legende: "Cuisine" }, { src: jpeg, legende: "Îlot" }], recap: base.recap, correspondances: [{ option: 1, titreOption: "Quartz", combinaison: "Option A", lignes: ["Comptoir : Quartz"] }] },
    }) as never)));
    expect(avec).toContain("Votre conception");
    expect(avec).toContain("Vert forêt");
    expect(avec).toContain("OPTION 1");
    expect(avec).toContain("Maquette d'intention");
  }, 60_000);
});
