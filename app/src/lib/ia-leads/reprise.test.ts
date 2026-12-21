import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: { leadMessage: { findMany: vi.fn() }, appointment: { findFirst: vi.fn() } } }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: h.db, orgId: "org_principale" }) }));

import { assistantPeutReprendre } from "./reprise";

const recent = new Date(Date.now() - 3600_000).toISOString();
const lead = (qd: Record<string, unknown>, statut = "HANDOFF") => ({ id: "l1", engagementStatus: statut, qualificationData: qd });

beforeEach(() => {
  h.db.leadMessage.findMany.mockResolvedValue([]);
  h.db.appointment.findFirst.mockResolvedValue(null);
});

describe("reprise d'Jean après un passage à l'humain", () => {
  it("reprend après un passage pour l'horaire, si personne n'a écrit depuis", async () => {
    expect(await assistantPeutReprendre(lead({ handoff_type: "creneaux", handoff_at: recent }))).toBe(true);
  });
  it("les rappels automatiques ne comptent pas comme une réponse de l'admin", async () => {
    h.db.leadMessage.findMany.mockResolvedValue([{ body: "Rappel : votre rendez-vous est demain" }]);
    expect(await assistantPeutReprendre(lead({ handoff_type: "creneaux", handoff_at: recent }))).toBe(true);
  });
  it("se tait si l'admin a écrit, si un rendez-vous a été pris, ou si le passage avait une autre raison", async () => {
    h.db.leadMessage.findMany.mockResolvedValue([{ body: "Salut, je t'appelle demain" }]);
    expect(await assistantPeutReprendre(lead({ handoff_type: "creneaux", handoff_at: recent }))).toBe(false);
    h.db.leadMessage.findMany.mockResolvedValue([]);
    h.db.appointment.findFirst.mockResolvedValue({ id: "r1" });
    expect(await assistantPeutReprendre(lead({ handoff_type: "creneaux", handoff_at: recent }))).toBe(false);
    h.db.appointment.findFirst.mockResolvedValue(null);
    expect(await assistantPeutReprendre(lead({ handoff_type: "autre", handoff_at: recent }))).toBe(false);
    expect(await assistantPeutReprendre(lead({ handoff_type: "creneaux", handoff_at: recent }, "QUALIFIE"))).toBe(false);
  });
});
