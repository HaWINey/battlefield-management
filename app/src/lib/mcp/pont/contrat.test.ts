/**
 * Plan 22 — entrées du connecteur pour le contrat d'entreprise + garantie (modules/contrat.ts). Lecture STATIQUE de la
 * source (importer le module chargerait les actions serveur, next-auth et Prisma), comme approbation-ville.test.ts.
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CATEGORIES_SENSIBLES, type ActionMcp, type CategorieAction } from "./types";

// Même règle que executer.ts (estSensible), sans charger le catalogue.
const estSensible = (a: Pick<ActionMcp, "categorie" | "approbation">) => a.approbation === true || CATEGORIES_SENSIBLES.has(a.categorie);
const source = readFileSync(path.join(__dirname, "modules/contrat.ts"), "utf8");

/** Entrées du module, lues entre deux « nom: ». */
const entrees = [...source.matchAll(/^\s+nom: "([^"]+)",$/gm)].map((m, i, tous) => {
  const bloc = source.slice(m.index!, i + 1 < tous.length ? tous[i + 1].index! : source.length);
  return {
    nom: m[1],
    outil: bloc.match(/^\s+outil: "([^"]+)",$/m)?.[1],
    categorie: bloc.match(/^\s+categorie: "([^"]+)",$/m)?.[1] as CategorieAction,
    approbation: /^\s+approbation: true,$/m.test(bloc) ? (true as const) : undefined,
  };
});
const parOutil = new Map(entrees.filter((e) => e.outil).map((e) => [e.outil!, e]));

describe("connecteur : contrat + garantie", () => {
  it("les 5 outils dédiés existent avec les bons noms", () => {
    expect([...parOutil.keys()].sort()).toEqual(["contrat_apercu", "contrat_garantie_modifier", "contrat_signe_lire", "contrat_valider", "garanties_actives"]);
    expect(parOutil.get("contrat_apercu")?.nom).toBe("contrat.apercu");
    expect(parOutil.get("contrat_garantie_modifier")?.nom).toBe("contrat.modifierGaranties");
    expect(parOutil.get("contrat_valider")?.nom).toBe("contrat.valider");
    expect(parOutil.get("contrat_signe_lire")?.nom).toBe("contrat.signeLire");
    expect(parOutil.get("garanties_actives")?.nom).toBe("contrat.garantiesActives");
  });
  it("une entrée par action exportée de contrat-actions.ts", () => {
    const actions = readFileSync(path.resolve(__dirname, "../../../app/(app)/devis/contrat-actions.ts"), "utf8");
    const exportees = [...actions.matchAll(/action\(\{ nom: "([^"]+)"/g)].map((m) => m[1]);
    expect(exportees.length).toBe(6);
    for (const n of exportees) expect(entrees.map((e) => e.nom), n).toContain(n);
  });
  it("contrat_valider et l'envoi du certificat passent par l'approbation de l'admin", () => {
    for (const e of entrees) expect(estSensible(e), e.nom).toBe(e.nom === "contrat.valider" || e.nom === "contrat.envoyerCertificat");
    expect(parOutil.get("contrat_valider")?.categorie).toBe("interne");
  });
  it("les lectures sont de catégorie lecture", () => {
    for (const o of ["contrat_apercu", "contrat_signe_lire", "garanties_actives"]) expect(parOutil.get(o)?.categorie, o).toBe("lecture");
    expect(parOutil.get("contrat_garantie_modifier")?.categorie).toBe("interne");
  });
  it("le module est au catalogue et gardé par la page /devis", () => {
    expect(readFileSync(path.join(__dirname, "catalogue.ts"), "utf8")).toMatch(/\.\.\.ACTIONS_CONTRAT,/);
    expect(readFileSync(path.join(__dirname, "executer.ts"), "utf8")).toMatch(/contrat: "\/devis",/);
  });
});

// Le module importe les actions serveur et la base : remplacés pour tester la fusion (code pur).
vi.mock("@/app/(app)/devis/contrat-actions", () => ({}));
vi.mock("@/lib/contrat/service", () => ({}));
vi.mock("@/lib/contrat/lecture", () => ({}));
vi.mock("@/lib/contrat/ia", () => ({ titreClause: () => "" }));

describe("contrat_garantie_modifier : fusion avec les lignes existantes", () => {
  const ligne = (typeTravaux: string, dureeMois: number) => ({ id: `id-${typeTravaux}`, typeTravaux, libelle: `Travaux ${typeTravaux}`, dureeMois, couverture: "Main-d'œuvre", exclusions: "", visitesMax: 2, ordre: 0, confirmee: true });
  const existantes = [ligne("HARDSCAPE", 36), ligne("BOIS_EXT", 12)];

  it("une ligne au même typeTravaux reprend les champs absents et redevient à confirmer", async () => {
    const { fusionnerLignes } = await import("./modules/contrat");
    const r = fusionnerLignes(existantes, [{ typeTravaux: "HARDSCAPE", dureeMois: 60 }], false);
    expect(r).toEqual([{ typeTravaux: "HARDSCAPE", libelle: "Travaux HARDSCAPE", dureeMois: 60, couverture: "Main-d'œuvre", exclusions: "", visitesMax: 2, confirmee: false }]);
  });
  it("garderLesAutres garde les lignes non mentionnées telles quelles, à leur place", async () => {
    const { fusionnerLignes } = await import("./modules/contrat");
    const r = fusionnerLignes(existantes, [{ typeTravaux: "BOIS_EXT", dureeMois: 24, confirmee: true }, { libelle: "Clôture", dureeMois: 0 }], true);
    expect(r.map((l) => [l.typeTravaux, l.dureeMois, l.confirmee])).toEqual([["HARDSCAPE", 36, true], ["BOIS_EXT", 24, true], [undefined, 0, false]]);
  });
});
