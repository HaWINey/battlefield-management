import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ message: vi.fn(), job: vi.fn(), lead: vi.fn() }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_principale" }));
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({ db: { leadMessage: { create: h.message }, scheduledJob: { create: h.job }, lead: { update: h.lead } } }),
}));
import { planifierTextoApresSilence } from "./texto-differe";

beforeEach(() => { vi.useFakeTimers(); vi.stubEnv("QUIET_HOURS", "21-09"); h.message.mockReset(); h.job.mockReset(); h.lead.mockReset(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("planifierTextoApresSilence", () => {
  it("à 23 h (Québec) : rien n'est envoyé, le texto est planifié pour 9 h le lendemain", async () => {
    vi.setSystemTime(new Date("2026-11-27T04:00:00Z")); // 23 h le 26 nov., heure de Québec (HNE = UTC-5)
    const runAt = await planifierTextoApresSilence("lead1", "Bonjour", { aiGenerated: false });
    expect(runAt.toISOString()).toBe("2026-11-27T14:00:00.000Z"); // 9 h le 27 nov.
    expect(h.job.mock.calls[0][0].data).toMatchObject({ organizationId: "org_principale", type: "SEND_SMS", status: "PENDING", runAt, payload: { leadId: "lead1", body: "Bonjour" } });
    expect(h.message.mock.calls[0][0].data).toMatchObject({ leadId: "lead1", channel: "SMS", direction: "OUTBOUND", body: "Bonjour", aiGenerated: false });
    expect(h.lead.mock.calls[0][0].data.engagementStatus).toBe("CONTACTE_AUTO");
  });
  it("à 6 h (Québec) : planifié pour 9 h le jour même", async () => {
    vi.setSystemTime(new Date("2026-11-27T11:00:00Z"));
    expect((await planifierTextoApresSilence("lead1", "Bonjour", { aiGenerated: true })).toISOString()).toBe("2026-11-27T14:00:00.000Z");
  });
});
