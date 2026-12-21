import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Module 16 — l'ancienne tâche générique « Réalisation — <projet> » (conversion d'un lead, création d'un projet
 * depuis un devis) n'existe plus : le plan vient de startProject. Seul lib/projects/start.ts garde le préfixe, comme
 * constante de nettoyage. Le motif est assemblé ici pour que ce fichier ne se trouve pas lui-même.
 */
const MOTIF = "Réalisation — " + "${";
const SRC = path.resolve(__dirname, "../..");
const PERMIS = new Set([path.join("lib", "projects", "start.ts")]);

function fichiers(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) return n === "node_modules" ? [] : fichiers(p);
    return /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

describe("ancienne tâche générique", () => {
  it(`le motif « ${MOTIF} » n'apparaît nulle part dans app/src (hors constante de nettoyage)`, () => {
    const trouves = fichiers(SRC).filter((f) => !PERMIS.has(path.relative(SRC, f)) && readFileSync(f, "utf8").includes(MOTIF)).map((f) => path.relative(SRC, f));
    expect(trouves).toEqual([]);
  });
});
