import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: { todo: { create: vi.fn(), updateMany: vi.fn(), findMany: vi.fn(async () => []) } },
  annulerSuivisRestants: vi.fn(),
  annulerSuivisLead: vi.fn(),
}));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: h.db }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_principale" }));
vi.mock("@/lib/actions/soumission-followup", () => ({ annulerSuivisRestants: h.annulerSuivisRestants }));
vi.mock("@/lib/actions/lead-followup", () => ({ annulerSuivisLead: h.annulerSuivisLead }));

import { appliquerEtape, lireDateRappel } from "./etapes";

const MAINTENANT = new Date("2026-11-17T15:00:00Z");
const LEAD = { id: "lead1", title: "Cuisine Tremblay", assignedToId: "u_assistant" };

beforeEach(() => {
  vi.clearAllMocks();
  h.db.todo.create.mockResolvedValue({});
  h.db.todo.updateMany.mockResolvedValue({ count: 0 });
});

describe("lireDateRappel", () => {
  it("AAAA-MM-JJ → 9 h heure de Québec", () => {
    expect(lireDateRappel("2026-12-01", MAINTENANT)?.toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });
  it("L2A-07 : 9 h à Québec l'été aussi (13 h UTC en juillet, 14 h UTC en janvier)", () => {
    expect(lireDateRappel("2027-07-02", MAINTENANT)?.toISOString()).toBe("2027-07-02T13:00:00.000Z");
    expect(lireDateRappel("2027-01-15", MAINTENANT)?.toISOString()).toBe("2027-01-15T14:00:00.000Z");
  });
  it("illisible, vide ou passé → null", () => {
    expect(lireDateRappel("demain", MAINTENANT)).toBeNull();
    expect(lireDateRappel("", MAINTENANT)).toBeNull();
    expect(lireDateRappel(undefined, MAINTENANT)).toBeNull();
    expect(lireDateRappel("2026-10-01", MAINTENANT)).toBeNull();
  });
});

describe("appliquerEtape", () => {
  it("Plus tard avec date → suivis arrêtés + tâche « Recontacter » à la date, assignée", async () => {
    const le = new Date("2027-03-01T14:00:00Z");
    const r = await appliquerEtape(LEAD, "SOUMISSION", "PLUS_TARD", le, MAINTENANT);
    expect(r).toEqual({ suivisArretes: true, tacheLe: le });
    expect(h.annulerSuivisRestants).toHaveBeenCalledWith("lead1");
    expect(h.annulerSuivisLead).toHaveBeenCalledWith("lead1");
    const data = h.db.todo.create.mock.calls[0][0].data;
    expect(data.titre).toBe("📞 Recontacter Cuisine Tremblay (plus tard)");
    expect(data.echeance).toEqual(le);
    expect(data.assignedToId).toBe("u_assistant");
    expect(data.assignations).toEqual({ create: [{ userId: "u_assistant", organizationId: "org_principale" }] });
  });

  it("Pas sûr sans date → délai par défaut de 14 jours", async () => {
    const r = await appliquerEtape(LEAD, "SOUMISSION", "PAS_SUR", null, MAINTENANT);
    expect(r.tacheLe?.getTime()).toBe(MAINTENANT.getTime() + 14 * 86_400_000);
  });

  it("À relancer → tâche HAUTE pour aujourd'hui", async () => {
    await appliquerEtape({ ...LEAD, assignedToId: null }, "EN_ATTENTE", "A_RELANCER", null, MAINTENANT);
    const data = h.db.todo.create.mock.calls[0][0].data;
    expect(data.titre).toBe("📞 Rappeler Cuisine Tremblay");
    expect(data.priorite).toBe("HAUTE");
    expect(data.echeance).toEqual(MAINTENANT);
    expect(data.assignations).toBeUndefined();
  });

  it("En attente → rien ne change (les suivis de soumission continuent)", async () => {
    const r = await appliquerEtape(LEAD, "SOUMISSION", "EN_ATTENTE", null, MAINTENANT);
    expect(r).toEqual({ suivisArretes: false, tacheLe: null });
    expect(h.annulerSuivisRestants).not.toHaveBeenCalled();
    expect(h.db.todo.create).not.toHaveBeenCalled();
    expect(h.db.todo.updateMany).not.toHaveBeenCalled();
  });

  it("sortie de Plus tard → la tâche de rappel ouverte est fermée", async () => {
    await appliquerEtape(LEAD, "PLUS_TARD", "SOUMISSION", null, MAINTENANT);
    expect(h.db.todo.updateMany).toHaveBeenCalledWith({ where: { leadId: "lead1", statut: { not: "FAIT" }, titre: { startsWith: "📞 " } }, data: { statut: "FAIT" } });
    expect(h.db.todo.create).not.toHaveBeenCalled();
  });
});
