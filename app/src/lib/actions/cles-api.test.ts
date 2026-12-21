/**
 * Audit de l'API publique (docs/audit-api-v1.md), constat M3 : une session support de la console ne crée pas de clé d'API.
 * Sans base : action(), prismaOrg et le journal sont simulés ; seule la logique de creerCleApi est vérifiée.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  db: {
    cleApi: { count: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("@/server/action", () => {
  class ErreurChamp extends Error {
    constructor(public champ: string, message: string) {
      super(message);
    }
  }
  return {
    ErreurChamp,
    // Le contrôle de rôle et de session support d'action() est testé dans server/action.test.ts : ici, l'utilisateur
    // de la session (support compris) est passé tel quel à la fonction.
    action: (_o: unknown, fabrique: () => Promise<(...a: unknown[]) => Promise<unknown>> | ((...a: unknown[]) => Promise<unknown>)) =>
      async (...args: unknown[]) => (await fabrique())(h.user, ...args),
  };
});
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: h.db, orgId: "org_b" }) }));
vi.mock("@/lib/journal", () => ({ journal: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { creerCleApi } from "./cles-api";

const support = { id: "s1", reelUid: "u-plateforme", reelNom: "Agent", cibleNom: "Julie", orgCibleId: "org_b", orgCibleNom: "B", lectureSeule: false, expireLe: Date.now() + 3_600_000 };

beforeEach(() => {
  vi.clearAllMocks();
  h.db.cleApi.count.mockResolvedValue(0);
  h.db.cleApi.create.mockResolvedValue({ id: "cle1" });
  h.db.auditLog.create.mockResolvedValue({});
});

describe("creerCleApi — session support (M3)", () => {
  it("[M3] session support en écriture : refus clair, aucune clé créée ni rendue", async () => {
    h.user = { id: "u-julie", role: "ADMIN", orgId: "org_b", support };
    const r = await creerCleApi({ nom: "Zapier" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/session support/i);
    expect(r.cle).toBeUndefined();
    expect(h.db.cleApi.create).not.toHaveBeenCalled();
  });

  it("témoin : le même administrateur sans session support obtient sa clé (montrée une fois)", async () => {
    h.user = { id: "u-julie", role: "ADMIN", orgId: "org_b" };
    const r = await creerCleApi({ nom: "Zapier" });
    expect(r.ok).toBe(true);
    expect(r.cle).toMatch(/^bm_/);
    expect(h.db.cleApi.create).toHaveBeenCalledTimes(1);
  });
});
