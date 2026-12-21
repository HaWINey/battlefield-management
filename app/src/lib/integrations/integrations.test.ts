/**
 * Lot I0 — intégrations par entreprise (sans base) : aperçu masqué, saisie (secret vide = gardé), choix
 * opératrice (.env, coffre jamais lu) / autre organisation (coffre seulement, jamais .env), Meta / Google Ads fermés.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ coffre: new Map<string, unknown>(), lectures: [] as string[], numeros: new Map<string, Record<string, string>>() }));
vi.mock("@/lib/integrations/liaisons-pub-db", () => ({ numerosPubDe: async (org: string) => h.numeros.get(org) ?? {} }));
vi.mock("@/lib/integrations/coffre", () => ({
  lireIntegration: async (org: string, nom: string) => {
    h.lectures.push(`${org}|${nom}`);
    return h.coffre.get(`${org}|${nom}`) ?? null;
  },
}));

import { apercuConfig, apercuMasque, fusionnerSaisie, SERVICES_SAISIS } from "./champs";
import { exigerIntegration, IntegrationAbsente, integrationDe } from "@/lib/organisation/integrations";

describe("aperçu masqué", () => {
  it("4 derniers caractères seulement", () => {
    expect(apercuMasque("sk_live_abcdef123456")).toBe("••••3456");
    expect(apercuMasque("sk_live_abcdef123456")).not.toContain("sk_live");
  });
  it("court ou vide : rien de révélé", () => {
    expect(apercuMasque("abc1234")).toBe("••••");
    expect(apercuMasque("")).toBe("");
    expect(apercuMasque(undefined)).toBe("");
  });
  it("champs secrets masqués, autres en clair", () => {
    const a = apercuConfig("twilio", { sid: "AC0123456789abcdef0123456789abcdef", token: "jeton-tres-secret-9876", from: "+15815551234" });
    expect(a).toEqual({ sid: "••••cdef", token: "••••9876", from: "+15815551234" });
    expect(JSON.stringify(a)).not.toContain("tres-secret");
  });
});

describe("saisie", () => {
  it("secret laissé vide = valeur actuelle gardée ; requis manquant = erreur", () => {
    const r = fusionnerSaisie("postiz", { apiUrl: "https://p.exemple.com/api/public/v1", apiKey: "" }, { apiKey: "ancienne-cle-123456" });
    expect(r).toEqual({ ok: true, config: { apiUrl: "https://p.exemple.com/api/public/v1", apiKey: "ancienne-cle-123456" } });
    expect(fusionnerSaisie("postiz", { apiUrl: "https://p.exemple.com", apiKey: "" }, null).ok).toBe(false);
  });
  it("Twilio : numéro international normalisé", () => {
    const r = fusionnerSaisie("twilio", { sid: "AC1", token: "t", from: "+1 (581) 555-1234" }, null);
    expect(r).toEqual({ ok: true, config: { sid: "AC1", token: "t", from: "+15815551234" } });
    expect(fusionnerSaisie("twilio", { sid: "AC1", token: "t", from: "581" }, null).ok).toBe(false);
  });
  it("Meta / Google Ads : pas de saisie de clés (accès partenaire)", () => {
    expect(SERVICES_SAISIS).toEqual(["postiz", "chatbotx", "twilio"]);
    expect(fusionnerSaisie("meta", {}, null).ok).toBe(false);
  });
});

describe("integrationDe : opératrice = .env, autre = coffre", () => {
  beforeEach(() => {
    h.coffre.clear();
    h.lectures.length = 0;
    vi.stubEnv("POSTIZ_API_KEY", "cle-postiz-op");
    vi.stubEnv("POSTIZ_API_URL", "http://postiz:5000/api/public/v1");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC-rose");
  });

  it("opératrice : configuration .env, coffre jamais lu", async () => {
    h.coffre.set("org_principale|postiz", { apiKey: "piege" });
    expect(await integrationDe("org_principale", "postiz")).toMatchObject({ apiKey: "cle-postiz-op", apiUrl: "http://postiz:5000/api/public/v1" });
    expect(h.lectures).toEqual([]);
  });

  it("autre organisation : SA configuration, jamais celle du .env", async () => {
    h.coffre.set("org_b|postiz", { apiUrl: "https://postiz-b.exemple.com", apiKey: "cle-b" });
    expect(await integrationDe("org_b", "postiz")).toEqual({ apiUrl: "https://postiz-b.exemple.com", apiKey: "cle-b" });
    expect(await exigerIntegration("org_b", "postiz")).not.toMatchObject({ apiKey: "cle-postiz-op" });
  });

  it("autre organisation sans configuration : null / IntegrationAbsente", async () => {
    expect(await integrationDe("org_b", "twilio")).toBeNull();
    await expect(exigerIntegration("org_b", "chatbotx")).rejects.toBeInstanceOf(IntegrationAbsente);
  });

  it("Meta et Google Ads : jamais lus dans le coffre ; sans liaison ACTIVE → null", async () => {
    h.numeros.clear();
    h.coffre.set("org_b|meta", { systemUserToken: "x" });
    h.coffre.set("org_b|google_ads", { customerId: "x" });
    expect(await integrationDe("org_b", "meta")).toBeNull();
    expect(await integrationDe("org_b", "google_ads")).toBeNull();
    expect(h.lectures).toEqual([]);
  });

  it("accès partenaire : identifiants de la plateforme + SES numéros, jamais ceux de Exemple", async () => {
    vi.stubEnv("META_SYSTEM_USER_TOKEN", "jeton-systeme");
    vi.stubEnv("META_AD_ACCOUNT_ID", "111111");
    vi.stubEnv("META_PAGE_ID", "222222");
    vi.stubEnv("META_PIXEL_ID", "333333");
    vi.stubEnv("GOOGLE_ADS_CUSTOMER_ID", "5550001234");
    vi.stubEnv("GOOGLE_ADS_LOGIN_CUSTOMER_ID", "5550009876");
    vi.stubEnv("GOOGLE_CLIENT_ID", "cid");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "csecret");
    h.numeros.set("org_b", { metaPageId: "777777", googleCustomerId: "1234567890" });
    const meta = await integrationDe("org_b", "meta");
    expect(meta).toMatchObject({ acces: "partenaire", systemUserToken: "jeton-systeme", pageId: "777777" });
    expect(meta?.adAccountId).toBeUndefined();
    expect(meta?.pixelId).toBeUndefined();
    expect(meta?.capiToken).toBeUndefined();
    const g = await integrationDe("org_b", "google_ads");
    expect(g).toMatchObject({ acces: "partenaire", customerId: "1234567890", loginCustomerId: "5550009876" });
    expect(JSON.stringify([meta, g])).not.toMatch(/111111|222222|333333|5550001234/);
    // Exemple : .env, inchangé.
    expect(await integrationDe("org_principale", "meta")).toMatchObject({ adAccountId: "111111", pageId: "222222", pixelId: "333333" });
    expect((await integrationDe("org_principale", "meta"))?.acces).toBeUndefined();
    // Autre entreprise sans liaison : rien.
    expect(await integrationDe("org_c", "meta")).toBeNull();
    vi.unstubAllEnvs();
  });
});
