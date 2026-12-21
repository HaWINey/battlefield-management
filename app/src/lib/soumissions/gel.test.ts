import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn(async () => ({ db: { quote: { findUnique: h.findUnique } }, orgId: "org" })) }));

import { MESSAGE_SOUMISSION_SIGNEE, refusSiSignee, refusSiSigneeDe } from "./gel";

describe("soumission signée gelée (L1-03)", () => {
  beforeEach(() => h.findUnique.mockReset());

  it("partie pure : signée → refus ; non signée ou introuvable → rien", () => {
    expect(refusSiSigneeDe({ signedAt: new Date() })).toBe(MESSAGE_SOUMISSION_SIGNEE);
    expect(refusSiSigneeDe({ signedAt: null })).toBeNull();
    expect(refusSiSigneeDe(null)).toBeNull();
  });

  it("le message dit quoi faire (avenant ou nouvelle soumission)", () => {
    expect(MESSAGE_SOUMISSION_SIGNEE).toMatch(/avenant/);
    expect(MESSAGE_SOUMISSION_SIGNEE).toMatch(/nouvelle soumission/);
  });

  it("par id : lit seulement signedAt de l'entreprise courante", async () => {
    h.findUnique.mockResolvedValueOnce({ signedAt: new Date("2026-12-10T15:00:00Z") });
    expect(await refusSiSignee("q1")).toBe(MESSAGE_SOUMISSION_SIGNEE);
    expect(h.findUnique).toHaveBeenCalledWith({ where: { id: "q1" }, select: { signedAt: true } });
    h.findUnique.mockResolvedValueOnce({ signedAt: null });
    expect(await refusSiSignee("q2")).toBeNull();
    h.findUnique.mockResolvedValueOnce(null);
    expect(await refusSiSignee("q3")).toBeNull();
  });
});
