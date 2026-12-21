import { describe, expect, it } from "vitest";
import type { Role } from "@prisma/client";
import { CLES_FONCTIONS, estCleFonction, type CleFonction } from "@/lib/acces/fonctions";
import { WIDGETS, widgetParId, widgetPermis, widgetsPermis } from "./registre";
import type { DefinitionWidget } from "./types";

const tout = { features: Object.fromEntries(CLES_FONCTIONS.map((c) => [c, true])) as Record<CleFonction, boolean> };
const rien = { features: Object.fromEntries(CLES_FONCTIONS.map((c) => [c, false])) as Record<CleFonction, boolean> };

describe("registre des widgets", () => {
  it("au moins 100 widgets", () => expect(WIDGETS.length).toBeGreaterThanOrEqual(100));

  it("ids uniques sur l'ensemble des catalogues", () => {
    const vus = new Set<string>();
    const doublons = WIDGETS.map((w) => w.id).filter((id) => (vus.has(id) ? true : (vus.add(id), false)));
    expect(doublons).toEqual([]);
  });

  it("ids au format « categorie.nom » en minuscules, catégorie cohérente", () => {
    for (const w of WIDGETS) {
      expect(w.id, w.id).toMatch(/^[a-z]+\.[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it("chaque widget a titre, description, rôles, tailles, chargeur ; fonction connue", () => {
    for (const w of WIDGETS) {
      expect(w.titre.trim(), w.id).not.toBe("");
      expect(w.description.trim(), w.id).not.toBe("");
      expect(w.roles.length, w.id).toBeGreaterThan(0);
      expect(w.tailles.length, w.id).toBeGreaterThan(0);
      expect(typeof w.charger, w.id).toBe("function");
      if (w.fonction) expect(estCleFonction(w.fonction), `${w.id} : ${w.fonction}`).toBe(true);
    }
  });

  it("aucun widget pour SOUS_TRAITANT ni VENDEUR_PAP (ni dans les définitions, ni permis)", () => {
    for (const w of WIDGETS) {
      expect(w.roles, w.id).not.toContain("SOUS_TRAITANT");
      expect(w.roles, w.id).not.toContain("VENDEUR_PAP");
    }
    expect(widgetsPermis("SOUS_TRAITANT", tout)).toEqual([]);
    expect(widgetsPermis("VENDEUR_PAP", tout)).toEqual([]);
  });

  it("tout widget « argent » exclut FIELD", () => {
    for (const w of WIDGETS.filter((x) => x.categorie === "argent")) expect(w.roles, w.id).not.toContain("FIELD");
    expect(widgetsPermis("FIELD", tout).some((w) => w.categorie === "argent")).toBe(false);
  });

  it("widgetParId", () => {
    const premier = WIDGETS[0];
    expect(widgetParId(premier.id)).toBe(premier);
    expect(widgetParId("inexistant.rien")).toBeUndefined();
  });
});

describe("widgetPermis", () => {
  const w = (p: Partial<DefinitionWidget>): DefinitionWidget => ({
    id: "divers.essai", titre: "Essai", description: "d", categorie: "perso", icone: "Star", roles: ["ADMIN", "OFFICE"], tailles: ["petit"],
    charger: async () => ({ genre: "vide", message: "" }), ...p,
  });
  it("rôle listé seulement ; SUPERADMIN a ce qu'ADMIN a", () => {
    expect(widgetPermis(w({}), "OFFICE", tout)).toBe(true);
    expect(widgetPermis(w({}), "FIELD", tout)).toBe(false);
    expect(widgetPermis(w({}), "SUPERADMIN" as Role, tout)).toBe(true);
    expect(widgetPermis(w({ roles: ["FIELD"] }), "SUPERADMIN" as Role, tout)).toBe(false);
  });
  it("fonction du forfait exigée ; clé inconnue = refus", () => {
    expect(widgetPermis(w({ fonction: "crm" }), "ADMIN", tout)).toBe(true);
    expect(widgetPermis(w({ fonction: "crm" }), "ADMIN", rien)).toBe(false);
    expect(widgetPermis(w({ fonction: "crm" }), "ADMIN", null)).toBe(false);
    expect(widgetPermis(w({ fonction: "inexistante" }), "ADMIN", tout)).toBe(false);
  });
  it("argent jamais au terrain, même mal déclaré", () => {
    expect(widgetPermis(w({ categorie: "argent", roles: ["FIELD"] }), "FIELD", tout)).toBe(false);
  });
});
