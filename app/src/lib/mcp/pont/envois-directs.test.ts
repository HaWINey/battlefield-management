/** Envois directs de l'admin : lecture STATIQUE des modules (importer le catalogue chargerait tout le CRM). */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ENVOIS_DIRECTS_ADMIN, lireValeurEnvoisDirects } from "./envois-directs";

const DOSSIER = path.resolve(__dirname, "modules");
const tout = readdirSync(DOSSIER).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).map((f) => readFileSync(path.join(DOSSIER, f), "utf8")).join("\n");

describe("envois directs de l'admin (sans approbation)", () => {
  it("chaque nom existe et est un envoi (catégorie sortant), jamais argent, suppression ni banque", () => {
    for (const nom of ENVOIS_DIRECTS_ADMIN) {
      const i = tout.indexOf(`nom: "${nom}",`);
      expect({ nom, existe: i >= 0 }).toEqual({ nom, existe: true });
      const suite = tout.slice(i + 1);
      const bloc = suite.slice(0, suite.search(/\n\s+nom: "/) >= 0 ? suite.search(/\n\s+nom: "/) : undefined);
      expect({ nom, sortant: /categorie: "sortant"/.test(bloc) }).toEqual({ nom, sortant: true });
      expect({ nom, banque: /banquePrivee/.test(bloc) }).toEqual({ nom, banque: false });
    }
  });
});

describe("réglage par compagnie « mcp:envois-directs » (audit 2e organisation, M9)", () => {
  it("« proprietaire », liste JSON, liste séparée par des virgules, ou personne", () => {
    expect(lireValeurEnvoisDirects("proprietaire")).toEqual({ proprietaire: true });
    expect(lireValeurEnvoisDirects(" Propriétaire ")).toEqual({ proprietaire: true });
    expect(lireValeurEnvoisDirects('["u1", "u2"]')).toEqual({ ids: ["u1", "u2"] });
    expect(lireValeurEnvoisDirects("u1, u2")).toEqual({ ids: ["u1", "u2"] });
    for (const v of ["", "aucun", "[]"]) expect(lireValeurEnvoisDirects(v)).toEqual({ ids: [] });
  });
});
