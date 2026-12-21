/**
 * Lots I4 / I3 — appels Google Ads / Meta des liaisons (simulés) : invitation du MCC bloquée hors production et bien
 * formée en production, statut du lien, lecture via le MCC, messages sans jeton.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ gaql: [] as { requete: string; client: string }[], mutate: [] as { client: string; service: string; corps: unknown }[], lignes: [] as unknown[] }));
vi.mock("@/lib/marketing/google-ads", () => ({
  accesGooglePlateforme: async () => ({ token: "jeton-plateforme", customerId: "5550009876", loginCustomerId: "5550009876" }),
  gaql: async (_a: unknown, requete: string, _n: string, client: string) => (h.gaql.push({ requete, client }), h.lignes),
  mutateGoogle: async (_a: unknown, client: string, service: string, corps: unknown) => (h.mutate.push({ client, service, corps }), { result: { resourceName: "customers/5550009876/customerClientLinks/1234567890~42" } }),
}));

import { inviterGoogle, lienGoogle, testerGoogle, testerMeta } from "./acces-pub";

beforeEach(() => {
  h.gaql.length = 0;
  h.mutate.length = 0;
  h.lignes = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google Ads par le MCC", () => {
  it("invitation BLOQUÉE hors production : aucun appel", async () => {
    vi.stubEnv("APP_ENV", "test");
    const r = await inviterGoogle("123-456-7890");
    expect(r.ok).toBe(false);
    expect(h.mutate).toEqual([]);
  });
  it("invitation en production : création PENDING sur le MCC vers le compte client", async () => {
    vi.stubEnv("APP_ENV", "production");
    const r = await inviterGoogle("123-456-7890");
    expect(r).toEqual({ ok: true, ressource: "customers/5550009876/customerClientLinks/1234567890~42" });
    expect(h.mutate).toEqual([{ client: "5550009876", service: "customerClientLinks", corps: { operation: { create: { clientCustomer: "customers/1234567890", status: "PENDING" } } } }]);
  });
  it("statut du lien : lu sur le MCC, le plus avancé gagne", async () => {
    h.lignes = [{ customerClientLink: { status: "CANCELED", resourceName: "a" } }, { customerClientLink: { status: "ACTIVE", resourceName: "b" } }];
    expect(await lienGoogle("1234567890")).toEqual({ statut: "ACTIVE", ressource: "b" });
    expect(h.gaql[0].client).toBe("5550009876");
    expect(h.gaql[0].requete).toContain("customers/1234567890");
    h.lignes = [];
    expect(await lienGoogle("1234567890")).toBeNull();
  });
  it("test d'accès : lecture du compte client (login = MCC)", async () => {
    h.lignes = [{ customer: { id: "1234567890", descriptiveName: "Toitures B", currencyCode: "CAD" } }];
    const r = await testerGoogle("1234567890");
    expect(r).toMatchObject({ ok: true, nomCompte: "Toitures B" });
    expect(h.gaql[0].client).toBe("1234567890");
  });
});

describe("Meta par le jeton système", () => {
  it("sans jeton système : rien n'est appelé", async () => {
    vi.stubEnv("META_SYSTEM_USER_TOKEN", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect((await testerMeta("META_COMPTE_PUB", "42")).ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
  it("compte pub lu : nom, statut, propriétaire ; erreur : jamais le jeton dans le message", async () => {
    vi.stubEnv("META_SYSTEM_USER_TOKEN", "EAAB-jeton-tres-secret");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      expect(url).toContain("act_42");
      return new Response(JSON.stringify({ name: "Pubs B", account_status: 1, business: { id: "9", name: "B inc." } }), { status: 200 });
    }));
    expect(await testerMeta("META_COMPTE_PUB", "42")).toMatchObject({ ok: true, nomCompte: "Pubs B", proprietaire: "B inc. (9)" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Bad url ?access_token=EAAB-jeton-tres-secret&x=1" } }), { status: 400 })));
    const r = await testerMeta("META_PIXEL", "55");
    expect(r.ok).toBe(false);
    expect(r.message).not.toContain("jeton-tres-secret");
  });
});
