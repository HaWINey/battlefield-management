import { describe, expect, it } from "vitest";
import { courrielValide, genererCleApi, genererMotDePasse, lireFiche, marqueurEspace, nomEspace, normaliserCourriel } from "./espace-pur";
import { OUTILS_POSTIZ_ENTREPRISE, OUTILS_OPERATEUR, outilPermis } from "@/lib/mcp/serveur";
import { FEATURES } from "@/lib/acces/fonctions";

describe("espace Postiz — partie pure (lot I2)", () => {
  it("clé d'API : 64 caractères hexadécimaux, jamais deux fois la même", () => {
    const a = genererCleApi();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(genererCleApi()).not.toBe(a);
  });
  it("mot de passe : 24 caractères aléatoires", () => {
    const m = genererMotDePasse();
    expect(m).toMatch(/^[\w-]{24}$/);
    expect(genererMotDePasse()).not.toBe(m);
  });
  it("marqueur, nom, courriel", () => {
    expect(marqueurEspace("org_x")).toBe("battlefield:org_x");
    expect(nomEspace("  ")).toBe("Entreprise");
    expect(nomEspace("x".repeat(300))).toHaveLength(120);
    expect(normaliserCourriel("  Julie@Exemple.CA ")).toBe("julie@exemple.ca");
    expect(courrielValide("julie@exemple.ca")).toBe(true);
    expect(courrielValide("julie@exemple")).toBe(false);
  });
  it("fiche : JSON valide seulement", () => {
    expect(lireFiche(null)).toBeNull();
    expect(lireFiche("{pas du json")).toBeNull();
    expect(lireFiche(JSON.stringify({ v: 2, postizOrgId: "a", postizUserId: "b" }))).toBeNull();
    expect(lireFiche(JSON.stringify({ v: 1, postizOrgId: "a", postizUserId: "b", courriel: "c" }))?.postizOrgId).toBe("a");
  });
});

describe("connecteur Claude — outils Postiz d'une entreprise", () => {
  it("Exemple : tout, comme avant ; autre entreprise : outils Postiz seulement avec son espace", () => {
    for (const n of OUTILS_OPERATEUR) expect(outilPermis(n, "org_principale")).toBe(true);
    expect(outilPermis("canaux_postiz", "org_b")).toBe(false);
    expect(outilPermis("canaux_postiz", "org_b", true)).toBe(true);
    // Outils de Exemple hors Postiz : jamais, même avec un espace.
    for (const n of ["performance_publications", "tableau_marketing", "idees_contenu", "requete_sql", "chatbot_stats"]) expect(outilPermis(n, "org_b", true)).toBe(false);
    // Outil ordinaire : inchangé.
    expect(outilPermis("list_leads", "org_b")).toBe(true);
  });
  it("chaque outil Postiz ouvert est un outil de l'opératrice, couvert par « Publications sociales »", () => {
    const couverts = FEATURES.publications_sociales.outilsMcp as readonly string[];
    for (const n of OUTILS_POSTIZ_ENTREPRISE) {
      expect(OUTILS_OPERATEUR.has(n), n).toBe(true);
      expect(couverts, n).toContain(n);
    }
  });
});
