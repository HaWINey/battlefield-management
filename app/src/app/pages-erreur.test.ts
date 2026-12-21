/**
 * L3-02 — pages d'erreur et « Introuvable » : retour à l'accueil du rôle dans le CRM, page publique à l'identité OPERATRICE.
 * Lecture des sources (next/font/local et la base ne se chargent pas sous vitest).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const lire = (f: string) => readFileSync(path.join(__dirname, f), "utf8");

describe("pages d'erreur (L3-02)", () => {
  it("CRM : error et not-found retournent à l'accueil du rôle, plus à /dashboard en dur", () => {
    for (const f of ["(app)/error.tsx", "(app)/not-found.tsx"]) {
      const code = lire(f);
      expect(code).toContain("useAccueil()");
      expect(code).toContain("href={accueil}");
      expect(code).not.toContain('href="/dashboard"');
    }
    expect(lire("(app)/layout.tsx")).toMatch(/<FournisseurAccueil accueil=\{accueilDuRole\(user\.role\)\}>/);
  });
  it("page publique « Introuvable » : en français, identité OPERATRICE, sans composants poste/", () => {
    const code = lire("not-found.tsx");
    expect(code).toContain("Page introuvable");
    expect(code).toContain("LOGO_SVG");
    expect(code).toContain("montserrat");
    expect(code).not.toMatch(/components\/poste/);
    expect(code).not.toMatch(/PageHeader/);
  });
  it("erreur d'une page publique : en français, identité OPERATRICE, sans composants poste/ ni détail technique", () => {
    const code = lire("error.tsx");
    expect(code.startsWith('"use client"')).toBe(true);
    expect(code).toContain("Cette page n&apos;a pas pu s&apos;afficher");
    // Audit 2e organisation (F4) : composant client, la compagnie du lien y est inconnue → aucune identité de Exemple en dur.
    expect(code).not.toContain("LOGO_SVG");
    expect(code).not.toMatch(/components\/poste/);
    expect(code).not.toMatch(/error\.message|error\.stack/);
  });
  it("erreur globale : document autonome <html lang=\"fr\"><body>, sans dépendance au thème", () => {
    const code = lire("global-error.tsx");
    expect(code).toContain('<html lang="fr">');
    expect(code).toContain("<body");
    expect(code).not.toMatch(/from "@\//);
  });
});
