/**
 * Couverture du pont MCP (plan 18, BLOQUANT au build) : chaque action serveur exportée d'un fichier "use server" doit
 * être importée par un module du catalogue (modules/*.ts) ou exclue avec sa raison (exclusions.ts).
 * → Une nouvelle fonction du CRM sans entrée MCP fait échouer le build.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ACTIONS_EXCLUES, DOSSIERS_EXCLUS } from "./exclusions";

const SRC = path.resolve(__dirname, "../../..");

function fichiers(d: string): string[] {
  return readdirSync(d).flatMap((n) => {
    const p = path.join(d, n);
    if (n === "node_modules" || n.startsWith(".")) return [];
    return statSync(p).isDirectory() ? fichiers(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

const rel = (p: string) => path.relative(SRC, p).replace(/\\/g, "/").replace(/\.tsx?$/, "");

/** « chemin#nom » de chaque action exportée par un fichier "use server". */
const actions: string[] = [];
for (const f of fichiers(SRC)) {
  const s = readFileSync(f, "utf8");
  if (!/^\s*["']use server["'];?/.test(s)) continue;
  for (const m of s.matchAll(/^export (?:const ([A-Za-z0-9_]+)\s*=|async function ([A-Za-z0-9_]+))/gm)) actions.push(`${rel(f)}#${m[1] ?? m[2]}`);
}

/** Imports des modules du catalogue, résolus en « chemin#nom ». */
const couvertes = new Set<string>();
const MODULES = path.join(__dirname, "modules");
for (const n of readdirSync(MODULES).filter((x) => x.endsWith(".ts"))) {
  const s = readFileSync(path.join(MODULES, n), "utf8");
  for (const m of s.matchAll(/import\s*\{([^}]+)\}\s*from\s*"@\/([^"]+)"/g)) {
    for (const brut of m[1].split(",")) {
      const nom = brut.replace(/\btype\b/, "").split(/\s+as\s+/)[0].trim();
      if (nom) couvertes.add(`${m[2]}#${nom}`);
    }
  }
}

const exclue = (a: string) => a in ACTIONS_EXCLUES || Object.keys(DOSSIERS_EXCLUS).some((d) => a.startsWith(d));

describe("couverture MCP de toutes les actions du CRM", () => {
  it("trouve les actions", () => expect(actions.length).toBeGreaterThan(200));
  it("chaque action est pilotable par le MCP (catalogue) ou exclue avec une raison (exclusions.ts)", () => {
    const manquantes = actions.filter((a) => !couvertes.has(a) && !exclue(a));
    expect(
      manquantes,
      "Nouvelle action sans contrôle MCP : l'ajouter à app/src/lib/mcp/pont/modules/<module>.ts (voir CLAUDE.md « Contrôle MCP »), ou dans exclusions.ts avec la raison",
    ).toEqual([]);
  });
  it("aucune exclusion périmée (action disparue)", () => {
    for (const a of Object.keys(ACTIONS_EXCLUES)) expect(actions, a).toContain(a);
  });
  it("une action exclue n'est pas aussi au catalogue", () => {
    for (const a of Object.keys(ACTIONS_EXCLUES)) expect(couvertes.has(a), a).toBe(false);
  });
});
