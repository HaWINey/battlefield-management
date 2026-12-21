import { describe, expect, it } from "vitest";
import { CLAUSES_V1 } from "./bibliotheque-v1";
import { proposerClauses } from "./regles";
import type { ContexteContrat } from "./types";

const base: ContexteContrat = { typeSoumission: null, codesAssemblages: [], lignes: [], categorie: null, anneeConstruction: null, nbLogements: null, unite: null, montant: 10000, dureeJours: null };
const analyser = (c: Partial<ContexteContrat>, choix: Record<string, boolean> = {}) => proposerClauses({ ...base, ...c }, CLAUSES_V1, choix);
const retenues = (a: ReturnType<typeof analyser>) => a.propositions.filter((p) => p.inclure).map((p) => p.code);
const raison = (a: ReturnType<typeof analyser>, code: string) => a.propositions.find((p) => p.code === code)!.raison;

describe("proposerClauses — règles des étiquettes de l'annexe A", () => {
  it("pavé extérieur : Info-Excavation, installations privées, limites, gazon, béton/asphalte, imprévus d'excavation, porosité, gel-dégel", () => {
    const a = analyser({ typeSoumission: "EXTERIEUR", codesAssemblages: ["PATIO_PAVE"], lignes: ["Option 1 — Pavé-uni Techo-Bloc 450 pi²"], dureeJours: 4 });
    const r = retenues(a);
    for (const code of ["LOC_INFO_EXCAVATION", "CG_INSTALLATIONS_PRIVEES", "CG_LIMITES_PROPRIETE", "CG_GAZON", "CG_BETON_ASPHALTE", "IMPREVUS_EXT", "CG_SOL", "CG_POROSITE_PAVE", "CG_MATERIAUX_NATURELS", "EX_FONDATION", "EX_ASSISES", "CG_ETANCHEITE"]) expect(r, code).toContain(code);
    for (const code of ["IMPREVUS_RENO", "IMPREVUS_AMIANTE", "EX_OUVERTURE_MURS", "EX_ARMOIRES_PLANCHER", "EX_TERRASSE_BOIS", "CG_COPROPRIETE", "CG_TOILETTE"]) expect(r, code).not.toContain(code);
    expect(raison(a, "CG_POROSITE_PAVE")).toBe("Proposée parce que la ligne « Option 1 — Pavé-uni Techo-Bloc 450 pi² » contient du pavé, de la pierre ou de la maçonnerie.");
    expect(a.typesTravaux).toEqual(["HARDSCAPE"]);
    expect(a.etiquettes.PAVE.active && a.etiquettes.EXT.active).toBe(true);
  });

  it("cuisine dans une maison de 1975 : imprévus de rénovation, ouverture des murs, amiante EN ÉVIDENCE, rien d'extérieur", () => {
    const a = analyser({ typeSoumission: "RENOVATION_INTERIEURE", codesAssemblages: ["DEMOLITION_INTERIEURE", "INSTALL_ARMOIRES", "COMPTOIR_QUARTZ"], lignes: ["Option 1 — Rénovation complète de la cuisine", "Démolition des armoires et du dosseret"], anneeConstruction: 1975, dureeJours: 9 });
    const r = retenues(a);
    for (const code of ["IMPREVUS_RENO", "EX_OUVERTURE_MURS", "EX_ARMOIRES_PLANCHER", "IMPREVUS_AMIANTE", "CG_MATERIAUX_NATURELS", "CG_TOILETTE", "CG_ETANCHEITE"]) expect(r, code).toContain(code);
    for (const code of ["LOC_INFO_EXCAVATION", "CG_INSTALLATIONS_PRIVEES", "CG_GAZON", "IMPREVUS_EXT", "CG_POROSITE_PAVE", "EX_FONDATION"]) expect(r, code).not.toContain(code);
    expect(a.amianteEnEvidence).toBe(true);
    expect(raison(a, "IMPREVUS_AMIANTE")).toContain("bâtiment de 1975, avant 1990");
    expect(raison(a, "LOC_INFO_EXCAVATION")).toMatch(/^Retirée : aucun travail extérieur/);
    expect(a.typesTravaux).toEqual(["RENO_CUISINE"]);
  });

  it("démolition intérieure, année inconnue : amiante en évidence ; maison de 2005 : clause présente sans encadré", () => {
    const inconnue = analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Démolition de la salle de bain"] });
    expect(inconnue.amianteEnEvidence).toBe(true);
    expect(raison(inconnue, "IMPREVUS_AMIANTE")).toContain("année de construction inconnue");
    const recente = analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Démolition de la salle de bain"], anneeConstruction: 2005 });
    expect(retenues(recente)).toContain("IMPREVUS_AMIANTE");
    expect(recente.amianteEnEvidence).toBe(false);
    // Correction de l'équipe : l'année saisie remplace celle du référentiel.
    expect(analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Démolition de la cuisine"], anneeConstruction: 2005, corrections: { anneeConstruction: 1962 } }).amianteEnEvidence).toBe(true);
  });

  it("sous-sol avec drain français : exclusion d'étanchéité gardée ; imperméabilisation incluse : retirée et signalée", () => {
    const a = analyser({ typeSoumission: "RENOVATION_INTERIEURE", codesAssemblages: ["FINITION_SOUS_SOL"], lignes: ["Finition du sous-sol", "Remplacement du drain français intérieur"], anneeConstruction: 1998 });
    expect(retenues(a)).toContain("CG_ETANCHEITE");
    expect(raison(a, "CG_ETANCHEITE")).toContain("l'étanchéité n'est pas incluse");
    expect(a.etancheiteIncluse).toBe(false);
    expect(a.typesTravaux).toEqual(["RENO_SOUS_SOL"]);
    const b = analyser({ typeSoumission: "EXTERIEUR", lignes: ["Excavation du périmètre", "Imperméabilisation de la fondation et membrane d'étanchéité"] });
    expect(retenues(b)).not.toContain("CG_ETANCHEITE");
    expect(b.etancheiteIncluse).toBe(true);
    expect(raison(b, "CG_ETANCHEITE")).toMatch(/^Retirée : l'étanchéité fait partie de la soumission/);
  });

  it("condo : approbation du syndicat de copropriété (unité ou plusieurs logements)", () => {
    const unite = analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Rénovation de la salle de bain"], unite: "304", anneeConstruction: 2012 });
    expect(retenues(unite)).toContain("CG_COPROPRIETE");
    expect(raison(unite, "CG_COPROPRIETE")).toContain("numéro d'unité (304)");
    expect(retenues(analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Cuisine"], nbLogements: 6 }))).toContain("CG_COPROPRIETE");
    expect(retenues(analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Cuisine"], nbLogements: 1 }))).not.toContain("CG_COPROPRIETE");
    // L'équipe corrige une adresse mal détectée.
    expect(retenues(analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Cuisine"], unite: "304", corrections: { copropriete: false } }))).not.toContain("CG_COPROPRIETE");
  });

  it("construction neuve : étiquette NEUF (plan de garantie des bâtiments résidentiels neufs dans la section garantie)", () => {
    const a = analyser({ typeSoumission: "EXTERIEUR", lignes: ["Construction neuve d'une maison unifamiliale", "Excavation et fondation"], dureeJours: 60 });
    expect(a.etiquettes.NEUF.active).toBe(true);
    expect(a.typesTravaux).toContain("CONSTRUCTION_NEUVE");
    expect(retenues(a)).toContain("CG_TOILETTE");
    expect(analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Plancher neuf dans la cuisine"] }).etiquettes.NEUF.active).toBe(false);
  });

  it("petit job d'une journée : pas de toilette chimique, avec la raison", () => {
    const a = analyser({ typeSoumission: "EXTERIEUR", codesAssemblages: ["NETTOYAGE_POLYMERE"], lignes: ["Nettoyage du pavé et sable polymère"], dureeJours: 1 });
    expect(retenues(a)).not.toContain("CG_TOILETTE");
    expect(raison(a, "CG_TOILETTE")).toBe("Retirée : le projet dure 1 jour ouvrable, 5 ou moins.");
    expect(raison(analyser({ dureeJours: null }), "CG_TOILETTE")).toMatch(/durée du projet inconnue/);
    expect(retenues(analyser({ typeSoumission: "EXTERIEUR", lignes: ["Muret"], dureeJours: 5 }))).not.toContain("CG_TOILETTE");
    expect(retenues(analyser({ typeSoumission: "EXTERIEUR", lignes: ["Muret"], dureeJours: 6 }))).toContain("CG_TOILETTE");
  });

  it("terrasse en bois : exemple de la charpente existante ; comptoir de pierre d'une cuisine : pas de pavé", () => {
    const a = analyser({ typeSoumission: "EXTERIEUR", lignes: ["Réfection de la terrasse en bois traité (planches et garde-corps)"] });
    expect(retenues(a)).toContain("EX_TERRASSE_BOIS");
    expect(a.typesTravaux).toEqual(["BOIS_EXT"]);
    const cuisine = analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Comptoir de pierre et dalle de béton du sous-sol"] });
    expect(cuisine.etiquettes.PAVE.active).toBe(false);
    expect(retenues(cuisine)).not.toContain("CG_POROSITE_PAVE");
  });

  it("soumission mixte pavé + cuisine : les deux familles de clauses et deux types de travaux", () => {
    const a = analyser({ typeSoumission: "EXTERIEUR", lignes: ["Entrée en pavé-uni", "Rénovation de la cuisine : armoires et céramique"] });
    expect(retenues(a)).toEqual(expect.arrayContaining(["LOC_INFO_EXCAVATION", "CG_POROSITE_PAVE", "IMPREVUS_RENO", "EX_OUVERTURE_MURS"]));
    expect(a.typesTravaux).toEqual(["HARDSCAPE", "RENO_CUISINE"]);
  });

  it("une clause obligatoire ne se retire jamais ; l'équipe peut ajouter ou retirer une clause facultative", () => {
    const a = analyser({ typeSoumission: "RENOVATION_INTERIEURE", lignes: ["Cuisine"] }, { CG_SIGNATURE: false, LOC_INFO_EXCAVATION: true, IMPREVUS_RENO: false });
    expect(retenues(a)).toContain("CG_SIGNATURE");
    expect(a.propositions.find((p) => p.code === "LOC_INFO_EXCAVATION")).toMatchObject({ inclure: true, source: "manuel" });
    expect(a.propositions.find((p) => p.code === "IMPREVUS_RENO")).toMatchObject({ inclure: false, source: "manuel" });
    expect(a.propositions.find((p) => p.code === "CG_SIGNATURE")).toMatchObject({ source: "obligatoire" });
  });

  it("chaque clause du modèle reçoit une proposition avec une raison lisible", () => {
    const a = analyser({ typeSoumission: "EXTERIEUR", lignes: ["Pavé"] });
    expect(a.propositions).toHaveLength(CLAUSES_V1.length);
    for (const p of a.propositions) expect(p.raison.length, p.code).toBeGreaterThan(10);
  });
});

describe("bibliothèque v2 (pancarte + réseaux sociaux)", () => {
  it("garde toutes les clauses de la v1 et ajoute CG_PANCARTE, obligatoire", async () => {
    const { CLAUSES_V2 } = await import("./bibliotheque-v2");
    const codesV1 = CLAUSES_V1.map((c) => c.code);
    expect(CLAUSES_V2.map((c) => c.code).filter((c) => c !== "CG_PANCARTE")).toEqual(codesV1);
    const pancarte = CLAUSES_V2.find((c) => c.code === "CG_PANCARTE");
    expect(pancarte?.obligatoire).toBe(true);
    expect(CLAUSES_V2.find((c) => c.code === "CG_AUTORISATION_PHOTO")?.corpsMarkdown).toMatch(/réseaux sociaux/);
  });
});
