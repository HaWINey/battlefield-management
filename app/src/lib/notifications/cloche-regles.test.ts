import { describe, expect, it } from "vitest";
import { depuisTexteAlerte, hrefSur, lireTypesCoupes } from "./cloche-regles";

const BASE = "https://crm.example.com";

describe("cloche : texte d'alerte → notification", () => {
  it("le lien du CRM devient le chemin, il est retiré du titre", () => {
    const n = depuisTexteAlerte(`🎉 Soumission SOU-2026-0101 SIGNÉE par Julie Roy. ${BASE}/devis/abc123`, BASE);
    expect(n.href).toBe("/devis/abc123");
    expect(n.titre).toBe("🎉 Soumission SOU-2026-0101 SIGNÉE par Julie Roy.");
    expect(n.corps).toBeNull();
  });
  it("un lien externe n'est jamais gardé comme chemin", () => {
    const n = depuisTexteAlerte("Voir https://exemple.com/x et rien d'autre", BASE);
    expect(n.href).toBeNull();
    expect(n.titre).not.toContain("http");
  });
  it("texte long : titre de 120 caractères, la suite dans le corps", () => {
    const n = depuisTexteAlerte(`${"a".repeat(150)}\nligne deux ${BASE}/leads/1?onglet=conversation`, BASE);
    expect(n.titre).toHaveLength(120);
    expect(n.corps).toContain("ligne deux");
    expect(n.href).toBe("/leads/1?onglet=conversation");
  });
});

describe("cloche : garde-fous", () => {
  it("chemin interne seulement", () => {
    expect(hrefSur("/leads/1")).toBe("/leads/1");
    expect(hrefSur("//mechant.com")).toBeNull();
    expect(hrefSur("https://mechant.com")).toBeNull();
    expect(hrefSur(null)).toBeNull();
  });
  it("types coupés : seulement les types connus", () => {
    expect(lireTypesCoupes('["lead","nimporte"]')).toEqual(["lead"]);
    expect(lireTypesCoupes("pas du json")).toEqual([]);
    expect(lireTypesCoupes(null)).toEqual([]);
  });
});
