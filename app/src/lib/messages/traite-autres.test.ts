import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  referrer: vi.fn(),
  sousTraitant: vi.fn(),
  upsert: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/contexte", () => ({
  getOrgId: async () => "org_a",
  prismaPourOrg: () => ({
    referrer: { findFirst: h.referrer },
    sousTraitant: { findFirst: h.sousTraitant },
    messageTraite: { upsert: h.upsert },
  }),
}));

import { marquerAutreTraite } from "./traite-autres";

beforeEach(() => {
  h.referrer.mockReset().mockResolvedValue({ id: "p1" });
  h.sousTraitant.mockReset().mockResolvedValue({ id: "s1" });
  h.upsert.mockReset().mockResolvedValue({});
});

describe("« Traité » des canaux hors leads (passe 17)", () => {
  it("partenaire de l'organisation : MessageTraite PARTENAIRE, rien d'autre", async () => {
    const r = await marquerAutreTraite("partenaires", "p1", "u1");
    expect(r.ok).toBe(true);
    expect(h.referrer).toHaveBeenCalledWith({ where: { id: "p1", organizationId: "org_a" }, select: { id: true } });
    const arg = h.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ organizationId_canal_refId: { organizationId: "org_a", canal: "PARTENAIRE", refId: "p1" } });
    expect(arg.create).toMatchObject({ organizationId: "org_a", canal: "PARTENAIRE", refId: "p1", userId: "u1" });
  });

  it("partenaire ou sous-traitant d'une autre organisation : introuvable, aucune écriture", async () => {
    h.referrer.mockResolvedValue(null);
    h.sousTraitant.mockResolvedValue(null);
    expect(await marquerAutreTraite("partenaires", "x", "u1")).toEqual({ ok: false, error: "Partenaire introuvable." });
    expect(await marquerAutreTraite("sous-traitants", "x", "u1")).toEqual({ ok: false, error: "Sous-traitant introuvable." });
    expect(h.upsert).not.toHaveBeenCalled();
  });

  it("sous-traitant : canal SOUS_TRAITANT", async () => {
    await marquerAutreTraite("sous-traitants", "s1", null);
    expect(h.upsert.mock.calls[0][0].create).toMatchObject({ canal: "SOUS_TRAITANT", refId: "s1", userId: null });
  });

  it("Messenger / Instagram : canal SOCIAL ; id de forme invalide refusé", async () => {
    await marquerAutreTraite("instagram", "42", "u1");
    expect(h.upsert.mock.calls[0][0].create).toMatchObject({ canal: "SOCIAL", refId: "42" });
    expect((await marquerAutreTraite("messenger", "a b;c", "u1")).ok).toBe(false);
    expect(h.upsert).toHaveBeenCalledTimes(1);
  });
});
