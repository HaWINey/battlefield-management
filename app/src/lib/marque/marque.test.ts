/**
 * Module 13 §7 : la marque de Exemple (BrandKit inséré par la migration) redonne EXACTEMENT les palettes d'avant ;
 * une autre organisation reçoit des palettes dérivées de SA couleur.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { IDENTITE_FICTIVE, IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { PALETTE } from "@/lib/soumission-identite";
import { OPERATRICE } from "@/lib/pdf/identite-operatrice";
import { M } from "@/lib/sous-traitants/gabarits-prix";
import { accentDocuments, BRANDKIT_OPERATEUR, consigneTon, lavis, marqueDepuis, paletteDossier, paletteInfolettre, paletteSoumission, cheminFichierMarque, COULEUR_PLATEFORME } from "./marque";

const OPERATRICE_M = IDENTITE_OPERATRICE.marque;

describe("Exemple : palettes identiques à avant", () => {
  it("soumission (PDF, DOCX, courriel)", () => expect(paletteSoumission(OPERATRICE_M)).toEqual(PALETTE));
  it("dossier de plans", () => expect(paletteDossier(OPERATRICE_M)).toEqual(OPERATRICE));
  it("infolettre", () => {
    expect(paletteInfolettre(OPERATRICE_M)).toEqual({ rose: "#d04c6c", deep: "#b23a58", texteSurDeep: "#ffffff", wash: "#f8edf0", bright: "#f294aa", vif: "#fc4167" });
  });
  it("facture / devis simple, page de signature, demande de prix", () => {
    expect(accentDocuments(OPERATRICE_M)).toBe("#db2777");
    expect(lavis(OPERATRICE_M)).toBe("#f8edf0");
    expect([paletteSoumission(OPERATRICE_M).rose, paletteSoumission(OPERATRICE_M).roseFonce]).toEqual([M.rose, M.action]);
  });
  it("logos d'origine, signature « Exemple », aucune consigne de ton ajoutée", () => {
    expect(OPERATRICE_M.logosIntegres).toBe(true);
    expect(OPERATRICE_M.operatrice).toBe(true);
    expect(IDENTITE_OPERATRICE.signature).toBe("Exemple");
    expect(consigneTon(OPERATRICE_M)).toBe("");
    expect(consigneTon(undefined)).toBe("");
  });
  it("la migration insère exactement BRANDKIT_OPERATEUR", () => {
    const dossier = path.resolve(__dirname, "../../../prisma/migrations");
    const m = readdirSync(dossier).find((d) => d.endsWith("_brand_kit"))!;
    const sql = readFileSync(path.join(dossier, m, "migration.sql"), "utf8");
    const k = BRANDKIT_OPERATEUR;
    expect(sql).toContain(`'${k.couleurPrimaire}', '${k.couleurSecondaire}', '${k.couleurAccent}', '${k.couleurTexteSurPrimaire}'`);
    expect(sql).toContain(`'${k.policeTitres}', '${k.policeTexte}', '${k.rayonBordure}', NULL, '${k.signatureCourriel}'`);
    expect(JSON.parse(/'(\{"lavis"[^']+)'::jsonb/.exec(sql)![1])).toEqual(k.nuances);
    expect(sql.trim().endsWith("SELECT public.rls_appliquer_organisation();")).toBe(true);
  });
});

describe("autre organisation", () => {
  const F = IDENTITE_FICTIVE.marque;
  it("palettes dérivées de sa couleur, sans aucune teinte de Exemple", () => {
    const p = paletteSoumission(F);
    expect(p.rose).toBe("#225588");
    expect(p.roseFonce).toBe("#163a5f");
    const toutes = JSON.stringify([p, paletteInfolettre(F), paletteDossier(F), accentDocuments(F), lavis(F)]).toLowerCase();
    for (const h of ["#d04c6c", "#b23a58", "#fbeef1", "#f8edf0", "#f294aa", "#fc4167", "#db2777", "#e91e63", "#be185d"]) expect(toutes).not.toContain(h);
    expect(F.logosIntegres).toBe(false);
    expect(consigneTon(F)).toContain("Direct et sobre");
    expect(IDENTITE_FICTIVE.signature).toBe("Toto");
  });
  it("sans BrandKit : couleur des paramètres, sinon celle de la plateforme ; nuances inconnues ignorées", () => {
    expect(marqueDepuis(null, { operatrice: false, couleurParametres: "#123456" }).primaire).toBe("#123456");
    expect(marqueDepuis(null, { operatrice: false }).primaire).toBe(COULEUR_PLATEFORME);
    const m = marqueDepuis({ ...BRANDKIT_OPERATEUR, nuances: { lavis: "pas une couleur", inconnue: "#000000" } }, { operatrice: false });
    expect(m.nuances).toEqual({});
    expect(m.rayon).toBe("0.75rem");
    expect(marqueDepuis({ ...BRANDKIT_OPERATEUR, rayonBordure: "1rem;}body{x" }, { operatrice: false }).rayon).toBeNull();
  });
  it("chemin public d'un logo : seulement avec un document et une organisation", () => {
    const m = marqueDepuis({ ...BRANDKIT_OPERATEUR, logoDocumentId: "cdoc123456789012345678901" }, { operatrice: false, organisationId: "corg12345678901234567890123" });
    expect(cheminFichierMarque(m, "logo")).toBe("/api/marque/corg12345678901234567890123/logo?v=cdoc123456789012345678901");
    expect(cheminFichierMarque(m, "icone")).toBeNull();
    expect(cheminFichierMarque(OPERATRICE_M, "logo")).toBeNull();
  });
});
