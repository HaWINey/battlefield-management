/**
 * L2A-19 — « Client absent » : la date du RDV quitte la fiche du lead et ses rappels sont annulés ; « RDV fait » la garde.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const PASSE = new Date("2026-01-12T15:00:00.000Z");
const h = vi.hoisted(() => ({
  rdv: null as null | Record<string, unknown>,
  appointmentUpdate: vi.fn(async () => ({ count: 1 })),
  leadUpdate: vi.fn(async () => ({ count: 1 })),
  rappels: vi.fn(async () => 0),
}));

// Cadre action() : l'utilisateur du bureau est passé tel quel (le contrôle de rôle est testé dans server/action.test.ts).
vi.mock("@/server/action", () => ({
  action: (_o: unknown, fabrique: () => (user: unknown, ...a: unknown[]) => unknown) => (...a: unknown[]) => fabrique()({ id: "u1", role: "OFFICE" }, ...a),
}));
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    db: {
      appointment: { findFirst: async () => h.rdv, updateMany: h.appointmentUpdate },
      lead: { updateMany: h.leadUpdate },
    },
  }),
}));
vi.mock("@/lib/audit", () => ({ recordAudit: async () => undefined }));
vi.mock("@/lib/jobs/rappels-rdv", () => ({ planifierRappelsLead: h.rappels }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { marquerSuiviRdvAction } from "./rdv-suivi";

function rdv(statut: string, rdvAt: Date | null) {
  return { id: "a1", statut, dateHeure: PASSE, assigneeId: null, leadId: "l1", lead: { title: "X", assignedToId: null, rdvAt } };
}

beforeEach(() => {
  h.appointmentUpdate.mockClear();
  h.leadUpdate.mockClear();
  h.rappels.mockClear();
});

describe("marquerSuiviRdvAction", () => {
  it("NO_SHOW : rdvAt remis à null et rappels annulés", async () => {
    h.rdv = rdv("CONFIRME", PASSE);
    expect(await marquerSuiviRdvAction("a1", "NO_SHOW")).toEqual({ ok: true });
    expect(h.leadUpdate).toHaveBeenCalledWith({ where: { id: "l1", rdvAt: PASSE }, data: { rdvAt: null } });
    expect(h.rappels).toHaveBeenCalledWith("l1", null);
  });

  it("NO_SHOW alors que la fiche porte un AUTRE RDV : la fiche n'est pas touchée", async () => {
    h.rdv = rdv("CONFIRME", new Date("2031-01-01T15:00:00Z"));
    await marquerSuiviRdvAction("a1", "NO_SHOW");
    expect(h.leadUpdate).not.toHaveBeenCalled();
    expect(h.rappels).not.toHaveBeenCalled();
  });

  it("COMPLETE : la date reste sur la fiche", async () => {
    h.rdv = rdv("CONFIRME", PASSE);
    await marquerSuiviRdvAction("a1", "COMPLETE");
    expect(h.leadUpdate).not.toHaveBeenCalled();
  });

  it("correction NO_SHOW → CONFIRME : la date revient sur la fiche vide", async () => {
    h.rdv = rdv("NO_SHOW", null);
    await marquerSuiviRdvAction("a1", "CONFIRME");
    expect(h.leadUpdate).toHaveBeenCalledWith({ where: { id: "l1", rdvAt: null }, data: { rdvAt: PASSE } });
  });
});
