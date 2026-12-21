import { describe, expect, it, vi } from "vitest";
import type { DefinitionWidget } from "./types";

// Catalogues simulés : la planche est testée sans dépendre du contenu réel des catalogues.
function def(id: string, p: Partial<DefinitionWidget> = {}): DefinitionWidget {
  return {
    id, titre: id, description: "d", categorie: id.split(".")[0] as DefinitionWidget["categorie"], icone: "Star",
    roles: ["ADMIN", "OFFICE", "FIELD"], tailles: ["petit", "moyen"], charger: async () => ({ genre: "vide", message: "" }), ...p,
  };
}
vi.mock("./catalogue/terrain", () => ({
  WIDGETS_TERRAIN: [
    def("terrain.ma-journee", { roles: ["FIELD"], tailles: ["moyen", "grand"] }),
    def("terrain.pointage", { roles: ["FIELD", "ADMIN"] }),
    def("terrain.mes-taches", { roles: ["FIELD"] }),
  ],
}));
vi.mock("./catalogue/ventes", () => ({
  WIDGETS_VENTES: [
    def("ventes.a-repondre", { roles: ["ADMIN", "OFFICE"], fonction: "crm" }),
    def("ventes.rdv-du-jour", {
      roles: ["ADMIN", "OFFICE"],
      options: [
        { cle: "lignes", libelle: "Lignes", type: "nombre", defaut: 5, min: 1, max: 12 },
        { cle: "qui", libelle: "Qui", type: "choix", defaut: "miens", choix: [{ valeur: "miens", libelle: "Les miens" }, { valeur: "tous", libelle: "Tous" }] },
        { cle: "passes", libelle: "Passés", type: "bascule", defaut: false },
        { cle: "filtre", libelle: "Filtre", type: "texte", defaut: "", max: 10 },
      ],
    }),
  ],
}));
vi.mock("./catalogue/projets", () => ({ WIDGETS_PROJETS: [] }));
vi.mock("./catalogue/argent", () => ({ WIDGETS_ARGENT: [def("argent.a-recevoir", { roles: ["ADMIN"] })] }));
vi.mock("./catalogue/divers", () => ({ WIDGETS_DIVERS: [def("divers.raccourcis", { roles: ["ADMIN", "OFFICE", "FIELD"] })] }));

const { validerPlanche, plancheParDefaut, nettoyerPlanche, optionsEffectives, lirePlanche, enregistrerPlanche, MAX_WIDGETS } = await import("./planche");
const { widgetParId } = await import("./registre");

const droits = { features: { crm: true } } as never;
const pose = (p: Record<string, unknown> = {}) => ({ cle: "a", widgetId: "ventes.rdv-du-jour", taille: "moyen", options: {}, ...p });

describe("validerPlanche", () => {
  it("accepte une planche correcte et nettoie le titre", () => {
    const r = validerPlanche([pose({ titre: "  Mes   RDV ", options: { lignes: "8", qui: "tous", passes: true, filtre: " abc " } })], "OFFICE", droits);
    expect(r).toEqual({ ok: true, widgets: [{ cle: "a", widgetId: "ventes.rdv-du-jour", taille: "moyen", options: { lignes: 8, qui: "tous", passes: true, filtre: "abc" }, titre: "Mes RDV" }] });
  });
  it("refuse : pas une liste, trop de widgets, clé double ou invalide", () => {
    expect(validerPlanche({}, "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche(Array.from({ length: MAX_WIDGETS + 1 }, (_, i) => pose({ cle: `k${i}` })), "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose(), pose()], "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose({ cle: "a b" })], "OFFICE", droits).ok).toBe(false);
  });
  it("refuse : widget inconnu, non permis au rôle, fonction absente du forfait", () => {
    expect(validerPlanche([pose({ widgetId: "ventes.rien" })], "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose()], "FIELD", droits).ok).toBe(false);
    expect(validerPlanche([pose({ widgetId: "ventes.a-repondre" })], "OFFICE", { features: { crm: false } } as never).ok).toBe(false);
    expect(validerPlanche([pose({ widgetId: "argent.a-recevoir" })], "FIELD", droits).ok).toBe(false);
  });
  it("refuse : taille non offerte, options non conformes", () => {
    expect(validerPlanche([pose({ taille: "grand" })], "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose({ options: { lignes: 99 } })], "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose({ options: { qui: "autre" } })], "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose({ options: { passes: "oui" } })], "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose({ options: { filtre: "x".repeat(11) } })], "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose({ options: { inconnue: 1 } })], "OFFICE", droits).ok).toBe(false);
    expect(validerPlanche([pose({ titre: "x".repeat(61) })], "OFFICE", droits).ok).toBe(false);
  });
});

describe("planche par défaut et options", () => {
  it("terrain : ma journée (grand), pointage, tâches, raccourcis ; ids absents sautés", () => {
    const p = plancheParDefaut("FIELD", droits);
    expect(p.map((x) => [x.widgetId, x.taille])).toEqual([
      ["terrain.ma-journee", "grand"], ["terrain.pointage", "petit"], ["terrain.mes-taches", "moyen"], ["divers.raccourcis", "moyen"],
    ]);
    expect(new Set(p.map((x) => x.cle)).size).toBe(p.length);
  });
  it("bureau : selon le rôle et le forfait", () => {
    expect(plancheParDefaut("ADMIN", droits).map((x) => x.widgetId)).toEqual(["ventes.a-repondre", "ventes.rdv-du-jour", "argent.a-recevoir", "divers.raccourcis"]);
    expect(plancheParDefaut("OFFICE", { features: {} } as never).map((x) => x.widgetId)).toEqual(["ventes.rdv-du-jour", "divers.raccourcis"]);
  });
  it("options effectives = défauts + valeurs posées connues", () => {
    expect(optionsEffectives(widgetParId("ventes.rdv-du-jour")!, { lignes: 3, autre: 1 })).toEqual({ lignes: 3, qui: "miens", passes: false, filtre: "" });
  });
  it("nettoyer garde seulement ce qui reste valide", () => {
    expect(nettoyerPlanche([pose(), pose({ cle: "b", widgetId: "disparu.x" }), "n'importe"], "OFFICE", droits).map((x) => x.cle)).toEqual(["a"]);
    expect(nettoyerPlanche(null, "OFFICE", droits)).toEqual([]);
  });
});

describe("lecture et enregistrement (base simulée)", () => {
  const qui = { organizationId: "org", userId: "u1", role: "OFFICE" as const };
  it("rien d'enregistré → planche par défaut", async () => {
    const db = { plancheWidgets: { findUnique: vi.fn().mockResolvedValue(null) } };
    const r = await lirePlanche(db as never, qui, "bureau", droits);
    expect(r.parDefaut).toBe(true);
    expect(r.widgets.length).toBeGreaterThan(0);
  });
  it("planche enregistrée → nettoyée", async () => {
    const db = { plancheWidgets: { findUnique: vi.fn().mockResolvedValue({ widgets: [pose(), pose({ cle: "z", widgetId: "terrain.ma-journee" })], updatedAt: new Date(0) }) } };
    const r = await lirePlanche(db as never, qui, "telephone", droits);
    expect(r).toMatchObject({ parDefaut: false, widgets: [{ cle: "a" }] });
  });
  it("enregistrer : refus sans écrire ; succès = upsert par la clé unique", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const db = { plancheWidgets: { upsert } };
    expect((await enregistrerPlanche(db as never, qui, "bureau", [pose({ taille: "grand" })], droits)).ok).toBe(false);
    expect(upsert).not.toHaveBeenCalled();
    expect((await enregistrerPlanche(db as never, qui, "bureau", [pose()], droits)).ok).toBe(true);
    expect(upsert.mock.calls[0][0].where).toEqual({ organizationId_userId_ecran: { organizationId: "org", userId: "u1", ecran: "bureau" } });
  });
});
