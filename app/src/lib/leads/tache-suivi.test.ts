import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: { todo: { findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), create: vi.fn() } } }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: h.db, orgId: "org_principale" }) }));

import { creerTacheSuiviLead, estTacheSuivi } from "./tache-suivi";

const base = { organizationId: "org_principale", leadId: "L1", statut: "A_FAIRE" as const };

beforeEach(() => {
  vi.clearAllMocks();
  h.db.todo.create.mockResolvedValue({ id: "nouvelle" });
});

describe("estTacheSuivi", () => {
  it("reconnaît les tâches automatiques, pas celles écrites à la main", () => {
    expect(estTacheSuivi({ titre: "📲 Réponse de Jean à traiter" })).toBe(true);
    expect(estTacheSuivi({ titre: "✍️ Appeler Jean" })).toBe(true);
    expect(estTacheSuivi({ titre: "Commander la céramique", origine: null })).toBe(false);
    expect(estTacheSuivi({ titre: "Client à rappeler", origine: "SUIVI" })).toBe(true);
    expect(estTacheSuivi({ titre: "x", origine: "SIGNATURE" })).toBe(true);
  });
});

describe("creerTacheSuiviLead", () => {
  it("aucune tâche ouverte : crée, origine SUIVI", async () => {
    h.db.todo.findMany.mockResolvedValue([]);
    expect(await creerTacheSuiviLead({ ...base, titre: "📲 Réponse de Jean à traiter" })).toEqual({ id: "nouvelle", fusion: null });
    expect(h.db.todo.create.mock.calls[0][0].data.origine).toBe("SUIVI");
    expect(h.db.todo.updateMany).not.toHaveBeenCalled();
  });

  it("même titre déjà ouvert : pas de doublon, échéance la plus proche, priorité la plus haute", async () => {
    h.db.todo.findMany.mockResolvedValue([{ id: "a", titre: "📲 Réponse de Jean à traiter", origine: null, echeance: new Date("2026-12-08"), priorite: "NORMALE" }]);
    const r = await creerTacheSuiviLead({ ...base, titre: "📲 Réponse de Jean à traiter", echeance: new Date("2026-12-06"), priorite: "HAUTE", description: "Nouveau message" });
    expect(r).toEqual({ id: "a", fusion: "doublon" });
    expect(h.db.todo.create).not.toHaveBeenCalled();
    expect(h.db.todo.update.mock.calls[0][0].data).toMatchObject({ echeance: new Date("2026-12-06"), priorite: "HAUTE", description: "Nouveau message" });
  });

  it("autre titre : la nouvelle remplace les tâches de suivi ouvertes (fermées, titres recopiés)", async () => {
    h.db.todo.findMany.mockResolvedValue([
      { id: "a", titre: "📞 Recontacter Jean (plus tard)", origine: null, echeance: new Date("2027-01-10"), priorite: "NORMALE" },
      { id: "m", titre: "Acheter du bois", origine: null, echeance: null, priorite: "NORMALE" },
    ]);
    const r = await creerTacheSuiviLead({ ...base, titre: "📲 Réponse de Jean à traiter", description: "Message : « oui »" });
    expect(r.fusion).toBe("remplace");
    expect(h.db.todo.create.mock.calls[0][0].data.description).toContain("Remplace : « 📞 Recontacter Jean (plus tard) »");
    expect(h.db.todo.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a"] } }, data: { statut: "FAIT" } });
  });
});
