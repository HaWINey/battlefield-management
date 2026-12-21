import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/integrations/liaisons-pub-db", () => ({
  listerLiaisonsPlateforme: async () => [
    { type: "META_PAGE", etat: "ACTIVE", numero: "200", organizationId: "org_b" },
    { type: "META_PAGE", etat: "DEMANDEE", numero: "300", organizationId: "org_c" },
    { type: "GOOGLE_CLIENT", etat: "ACTIVE", numero: "123-456-7890", organizationId: "org_d" },
    { type: "META_PAGE", etat: "ACTIVE", numero: "100", organizationId: "org_x" },
  ],
}));
vi.mock("@/lib/marketing/meta-ads", () => ({ getMetaPageToken: async () => null, graphGet: async () => ({}) }));
vi.mock("@/lib/marketing/lead-ads-import", () => ({ importerLeadgen: async () => ({}), leadMetaDejaImporte: async () => null }));
vi.mock("@/lib/organisation/contexte", () => ({ avecOrganisation: async (_o: string, f: () => unknown) => f() }));
vi.mock("@/lib/prisma", () => ({ sqlOrg: () => ({ $executeRaw: async () => 1 }) }));

import { leadsAVerifier, pagesASurveiller, tranche } from "./rattrapage-leads-meta";

describe("rattrapage des leads Meta", () => {
  it("pages : Exemple + Pages partenaires ACTIVES seulement, sans doublon", async () => {
    expect(await pagesASurveiller({ META_PAGE_ID: "100" })).toEqual([
      { pageId: "100", orgId: "org_principale" },
      { pageId: "200", orgId: "org_b" },
    ]);
  });
  it("leads : fenêtre 72 h, rien de moins de 5 min (webhook en route), sans doublon, du plus ancien", () => {
    const maintenant = new Date("2026-11-20T20:00:00Z");
    const rep = {
      leadgen_forms: {
        data: [
          { id: "f1", leads: { data: [{ id: "a", created_time: "2026-11-19T23:08:18+0000" }, { id: "trop-vieux", created_time: "2026-11-17T19:00:00+0000" }] } },
          { id: "f2" },
          { id: "f3", leads: { data: [{ id: "trop-recent", created_time: "2026-11-20T19:57:00+0000" }, { id: "b", created_time: "2026-11-18T22:23:57+0000" }, { id: "a", created_time: "2026-11-19T23:08:18+0000" }] } },
        ],
      },
    };
    expect(leadsAVerifier(rep, maintenant).map((l) => l.id)).toEqual(["b", "a"]);
  });
  it("une tranche par quart d'heure", () => {
    expect(tranche(new Date("2026-11-21T16:44:59Z"))).toBe("2026-11-21T16:30");
    expect(tranche(new Date("2026-11-21T16:45:00Z"))).toBe("2026-11-21T16:45");
    expect(tranche(new Date("2026-11-21T16:05:00Z"))).toBe("2026-11-21T16:00");
  });
});
