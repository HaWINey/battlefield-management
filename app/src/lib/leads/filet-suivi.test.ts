import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ findMany: vi.fn(async (_args: unknown) => [] as unknown[]) }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: { lead: { findMany: h.findMany } }, orgId: "org_principale" }) }));
vi.mock("@/lib/reglages", () => ({ reglagesDe: () => ({ lire: async () => null }) }));
vi.mock("./cadences", () => ({ lireCadences: async () => ({ lead: [2, 4, 7], soumission: [2, 5, 10], filet: true }) }));
vi.mock("./prochain-pas", () => ({ prochainsPas: async () => new Map() }));
vi.mock("./tache-suivi", () => ({ creerTacheSuiviLead: vi.fn() }));
import { traiterFilet } from "./filet-suivi";

describe("filet de suivi du matin", () => {
  it("lead archivé (L1-01) : jamais relu, donc jamais de tâche « 📞 Appeler »", async () => {
    expect(await traiterFilet(new Date("2026-12-16T14:00:00Z"))).toBe(0);
    const args = h.findMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(args.where).toMatchObject({ archivedAt: null });
  });
});
