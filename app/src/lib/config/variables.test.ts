/**
 * Garde-fous de configuration :
 *  1. toute variable lue dans le code (process.env.X) est déclarée dans variables.ts ;
 *  2. le conteneur reçoit tout .env (env_file) — sinon une variable réglée dans .env serait ignorée ;
 *  3. verifierConfig bloque sur une variable requise, avertit sur une importante.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { NOMS_VARIABLES, VARIABLES } from "./variables";
import { bilanConfig, verifierConfig } from "./verifier";

const RACINE_SRC = path.resolve(__dirname, "../..");
const RACINE_APP = path.resolve(RACINE_SRC, "..");

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const p = path.join(dossier, n);
    if (statSync(p).isDirectory()) return fichiers(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe("registre des variables d'environnement", () => {
  it("toute variable lue par le code est déclarée", () => {
    const lues = new Set<string>();
    const ici = path.join(RACINE_SRC, "lib", "config");
    for (const f of [...fichiers(RACINE_SRC), ...fichiers(path.join(RACINE_APP, "prisma"))].filter((f) => !f.startsWith(ici))) {
      for (const m of readFileSync(f, "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) lues.add(m[1]);
    }
    lues.delete("NEXT_RUNTIME");
    const nonDeclarees = [...lues].filter((n) => !NOMS_VARIABLES.has(n)).sort();
    expect(nonDeclarees, "à déclarer dans src/lib/config/variables.ts").toEqual([]);
  });

  it("aucun doublon", () => {
    expect(NOMS_VARIABLES.size).toBe(VARIABLES.length);
  });

  // Contrôle « serveur » : docker-compose.yml n'est pas dans l'image (build Docker) → sauté là, actif via npm run check.
  const CHEMIN_COMPOSE = path.resolve(RACINE_APP, "../docker-compose.yml");
  it.skipIf(!existsSync(CHEMIN_COMPOSE))("docker-compose transmet tout .env à crm-app (env_file)", () => {
    const compose = readFileSync(CHEMIN_COMPOSE, "utf8");
    const bloc = compose.slice(compose.indexOf("  crm-app:"));
    expect(bloc).toMatch(/env_file:\s*\n\s*-\s*\.env/);
  });

  it("verifierConfig : requis absent = erreur, important absent = avertissement", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(() => verifierConfig({ AUTH_SECRET: "x" } as unknown as NodeJS.ProcessEnv)).toThrow(/DATABASE_URL/);
    const complet = Object.fromEntries(VARIABLES.map((x) => [x.nom, "x"])) as NodeJS.ProcessEnv;
    expect(bilanConfig(complet)).toEqual({ manquantesRequises: [], manquantesImportantes: [] });
    const sansTwilio = { ...complet, TWILIO_AUTH_TOKEN: "" };
    expect(verifierConfig(sansTwilio).manquantesImportantes).toEqual(["TWILIO_AUTH_TOKEN"]);
    expect(warn.mock.calls.flat().join(" ")).not.toContain("=x");
    warn.mockRestore();
    log.mockRestore();
  });

  it("DATABASE_URL_APP : requise en production (défaut d'APP_ENV), optionnelle en staging et en test (audit M4)", () => {
    const complet = Object.fromEntries(VARIABLES.map((x) => [x.nom, "x"])) as NodeJS.ProcessEnv;
    const sans = (appEnv?: string) => {
      const e: NodeJS.ProcessEnv = { ...complet, DATABASE_URL_APP: "" };
      if (appEnv === undefined) delete e.APP_ENV;
      else e.APP_ENV = appEnv;
      return bilanConfig(e);
    };
    expect(sans("production").manquantesRequises).toEqual(["DATABASE_URL_APP"]);
    expect(sans(undefined).manquantesRequises).toEqual(["DATABASE_URL_APP"]);
    expect(sans("staging")).toEqual({ manquantesRequises: [], manquantesImportantes: [] });
    expect(sans("test")).toEqual({ manquantesRequises: [], manquantesImportantes: [] });
  });
});
