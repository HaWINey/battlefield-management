import { describe, expect, it, vi } from "vitest";
import type { CtxWidget, DefinitionWidget } from "./types";

vi.mock("@/lib/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));
vi.mock("@/lib/acces/droits", () => ({ droitsDe: vi.fn() }));
vi.mock("@/lib/finances-privees/verrou", () => ({ accesBanqueCourant: vi.fn() }));

function def(id: string, p: Partial<DefinitionWidget>): DefinitionWidget {
  return { id, titre: id, description: "d", categorie: "perso", icone: "Star", roles: ["OFFICE"], tailles: ["petit"], charger: async () => ({ genre: "vide", message: "" }), ...p };
}
const vus: Record<string, unknown>[] = [];
vi.mock("./catalogue/terrain", () => ({ WIDGETS_TERRAIN: [] }));
vi.mock("./catalogue/ventes", () => ({ WIDGETS_VENTES: [] }));
vi.mock("./catalogue/projets", () => ({ WIDGETS_PROJETS: [] }));
vi.mock("./catalogue/argent", () => ({ WIDGETS_ARGENT: [] }));
vi.mock("./catalogue/divers", () => ({
  WIDGETS_DIVERS: [
    def("divers.ok", {
      options: [{ cle: "n", libelle: "N", type: "nombre", defaut: 3 }],
      charger: async (_c, o) => {
        vus.push(o);
        return { genre: "chiffre", valeur: String(o.n), libelle: "n" };
      },
    }),
    def("divers.lent", { charger: () => new Promise((r) => setTimeout(() => r({ genre: "texte", texte: "tard" }), 200)) }),
    def("divers.casse", { charger: async () => { throw new Error("SELECT secret"); } }),
    def("divers.bureau", { roles: ["ADMIN"] }),
  ],
}));

const { executerWidget, executerPoses } = await import("./charger");

const ctx = { db: {} as never, organizationId: "org", utilisateur: { id: "u", role: "OFFICE", nom: null, resourceId: null }, maintenant: new Date(), peutBanque: false } as CtxWidget;
const pose = (widgetId: string, p: Record<string, unknown> = {}) => ({ cle: widgetId, widgetId, taille: "petit" as const, options: {}, ...p });

describe("executerWidget", () => {
  it("applique les défauts des options et le titre personnalisé", async () => {
    const r = await executerWidget(pose("divers.ok", { titre: "À moi" }), ctx, null);
    expect(r).toMatchObject({ titre: "À moi", icone: "Star", donnees: { genre: "chiffre", valeur: "3" } });
    await executerWidget(pose("divers.ok", { options: { n: 7 } }), ctx, null);
    expect(vus.at(-1)).toEqual({ n: 7 });
  });
  it("trop long → « Trop long, réessaie »", async () => {
    const r = await executerWidget(pose("divers.lent"), ctx, null, 20);
    expect(r.donnees).toEqual({ genre: "vide", message: "Trop long, réessaie" });
  });
  it("erreur → message neutre, aucun détail technique", async () => {
    const r = await executerWidget(pose("divers.casse"), ctx, null);
    expect(r.donnees.genre).toBe("vide");
    expect(JSON.stringify(r)).not.toContain("SELECT");
  });
  it("widget inconnu ou non permis au rôle → vide, chargeur jamais appelé", async () => {
    expect((await executerWidget(pose("divers.disparu"), ctx, null)).donnees.genre).toBe("vide");
    expect((await executerWidget(pose("divers.bureau"), ctx, null)).donnees).toEqual({ genre: "vide", message: "Pas offert pour ton compte." });
  });
  it("executerPoses garde l'ordre", async () => {
    const r = await executerPoses([pose("divers.ok"), pose("divers.casse"), pose("divers.bureau")], ctx, null, 2);
    expect(r.map((x) => x.cle)).toEqual(["divers.ok", "divers.casse", "divers.bureau"]);
  });
});
