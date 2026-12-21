import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CATEGORIES_SENSIBLES, type ActionMcp } from "./types";

// Même règle que executer.ts (estSensible), sans charger le catalogue (next-auth, Prisma).
const estSensible = (a: Pick<ActionMcp, "categorie" | "approbation">) => a.approbation === true || CATEGORIES_SENSIBLES.has(a.categorie);
const source = readFileSync(path.join(__dirname, "modules/pap.ts"), "utf8");
const bloc = (nom: string) => source.slice(source.indexOf(`nom: "${nom}"`), source.indexOf("appeler:", source.indexOf(`nom: "${nom}"`)));

describe("approbation explicite", () => {
  it("une action « interne » marquée approbation exige l'admin", () => {
    expect(estSensible({ categorie: "interne", approbation: true })).toBe(true);
    expect(estSensible({ categorie: "interne" })).toBe(false);
  });
  it("estSensible d'executer.ts applique le champ approbation", () => {
    expect(readFileSync(path.join(__dirname, "executer.ts"), "utf8")).toMatch(/a\.approbation === true \|\|/);
  });
  it("confirmer une ville par le MCP exige l'approbation ; la bloquer reste direct", () => {
    expect(bloc("pap.confirmerVille")).toMatch(/approbation: true/);
    expect(bloc("pap.bloquerVille")).not.toMatch(/approbation: true/);
  });
});
