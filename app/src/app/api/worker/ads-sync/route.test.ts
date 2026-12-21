import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ meta: vi.fn(), google: vi.fn(), noter: vi.fn() }));
vi.mock("@/lib/marketing/meta-ads", () => ({ syncMetaInsights: h.meta }));
vi.mock("@/lib/marketing/google-ads", () => ({ syncGoogleInsights: h.google }));
vi.mock("@/lib/securite/secret", () => ({ appelInterneValide: () => true }));
vi.mock("@/lib/organisation/taches", () => ({ tacheOperatrice: (fn: () => Promise<unknown>) => fn() }));
vi.mock("@/lib/organisation/contexte", () => ({ avecOrganisation: (_o: string, fn: () => Promise<unknown>) => fn(), getOrgId: async () => "org-principale" }));
vi.mock("@/lib/integrations/liaisons-pub-db", () => ({ organisationsAvecLiaisonActive: async () => [] }));
vi.mock("@/lib/integrations/liaisons-pub-flux", () => ({ suivreLiaisonsEnAttente: async () => ({}) }));
vi.mock("@/lib/marketing/etat-synchro", async (orig) => ({ ...(await orig<typeof import("@/lib/marketing/etat-synchro")>()), noterResultatSynchro: h.noter }));

import { POST } from "./route";

const appel = () => POST(new Request("http://localhost/api/worker/ads-sync", { method: "POST" }));

describe("POST /api/worker/ads-sync (L2A-40)", () => {
  afterEach(() => {
    h.meta.mockReset();
    h.google.mockReset();
    h.noter.mockReset();
  });
  it("erreur Meta → compteur d'échecs noté pour meta, ok: false ; Google réussi noté", async () => {
    h.meta.mockRejectedValue(new Error("API 500 Meta"));
    h.google.mockResolvedValue({ rows: 1, pubs: 1, entites: 1 });
    const res = await appel();
    const corps = await res.json();
    expect(corps.ok).toBe(false);
    expect(corps.meta).toEqual({ error: "API 500 Meta" });
    expect(h.noter).toHaveBeenCalledWith("org-principale", "meta", "API 500 Meta");
    expect(h.noter).toHaveBeenCalledWith("org-principale", "google", null);
  });
  it("tout réussi → ok: true", async () => {
    h.meta.mockResolvedValue({ rows: 0, pubs: 0, entites: 0 });
    h.google.mockResolvedValue({ rows: 0, pubs: 0, entites: 0 });
    expect((await (await appel()).json()).ok).toBe(true);
  });
  it("coupure voulue de Meta (.env) → pas un échec", async () => {
    h.meta.mockRejectedValue(new Error("Synchro Meta Ads coupée (META_INSIGHTS_ENABLED=false)."));
    h.google.mockResolvedValue({ rows: 0, pubs: 0, entites: 0 });
    expect((await (await appel()).json()).ok).toBe(true);
  });
});
