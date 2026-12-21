/**
 * Lots I4 / I3 — liaisons pub par accès partenaire, base JETABLE (scripts/tests-integration.sh, modes crm et crm_app/RLS).
 * Un numéro = UNE entreprise (code + index unique + contrainte) ; numéros de Exemple refusés ; C ne voit jamais les
 * liaisons de B ; rien n'est lu avant l'approbation ; une fois active, B lit SES comptes seulement (synchro Meta simulée) ;
 * Lead Ads routées par page ; Exemple inchangée ; refus = numéro libéré.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/environnement", async (orig) => ({ ...((await orig()) as object), envoiBloque: () => false }));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { orgDeLaPageMeta } from "@/lib/organisation/canaux";
import { syncMetaInsights } from "@/lib/marketing/meta-ads";
import { sendMetaConversion } from "@/lib/marketing/meta-conversions";
import { demanderLiaison, liaisonsDe, listerLiaisonsPlateforme, majLiaison, MSG_NUMERO_PRIS, numerosPubDe, organisationsAvecLiaisonActive } from "./liaisons-pub-db";

const OPERATRICE = "org_principale";
let B = "";
let C = "";
const ENV_OPERATRICE: Record<string, string> = {
  META_SYSTEM_USER_TOKEN: "jeton-systeme-plateforme",
  META_APP_ID: "app-1",
  META_AD_ACCOUNT_ID: "act_100100100",
  META_PAGE_ID: "200200200",
  META_PIXEL_ID: "300300300",
  META_CAPI_TOKEN: "capi-rose",
  GOOGLE_ADS_CUSTOMER_ID: "555-000-1234",
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: "555-000-9876",
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
};
const ENV_AVANT: Record<string, string | undefined> = {};
const appels: string[] = [];
const auteur = { id: "u-test", nom: "Admin test" };

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  for (const [k, v] of Object.entries(ENV_OPERATRICE)) {
    ENV_AVANT[k] = process.env[k];
    process.env[k] = v;
  }
  const t = Date.now();
  const creer = async (nom: string) => {
    const o = await prisma.organization.create({ data: { nom: `${nom} ${t}`, estOperateur: false } });
    await prismaPourOrg(prisma, o.id).organizationSettings.create({ data: { organizationId: o.id, raisonSociale: `${nom} inc.`, nomCommercial: nom } });
    return o.id;
  };
  B = await creer("Toitures Pub B");
  C = await creer("Paysages Pub C");
});

beforeEach(() => {
  appels.length = 0;
  // Aucun appel réseau réel : toute lecture Google / Meta passe par ce faux fetch (journalisé).
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    appels.push(String(url));
    if (String(url).includes("/insights")) {
      return new Response(JSON.stringify({ data: [{ campaign_id: "camp-b", campaign_name: "Campagne B", ad_id: "ad-b", adset_id: "set-b", date_start: new Date().toISOString().slice(0, 10), spend: "12.34", impressions: "100", clicks: "5", actions: [] }] }), { status: 200 });
    }
    if (String(url).includes("/campaigns")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  }));
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const [k, v] of Object.entries(ENV_AVANT)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await prisma.organization.deleteMany({ where: { id: { in: [B, C].filter(Boolean) } } });
  await prisma.$disconnect();
});

describe("demande et unicité", () => {
  it("B demande SA page et SON compte pub : DEMANDEE, rien lu chez Meta", async () => {
    const p = await demanderLiaison(B, "META_PAGE", "777000777", auteur);
    const c = await demanderLiaison(B, "META_COMPTE_PUB", "act_424242", auteur);
    expect(p.ok && p.liaison.etat).toBe("DEMANDEE");
    expect(c.ok && c.liaison.numero).toBe("424242");
    expect(appels).toEqual([]);
  });

  it("C ne peut pas demander un numéro détenu par B, ni ceux de Exemple / du MCC", async () => {
    expect(await demanderLiaison(C, "META_PAGE", "777000777", auteur)).toEqual({ ok: false, error: MSG_NUMERO_PRIS });
    expect(await demanderLiaison(C, "META_PAGE", "200200200", auteur)).toEqual({ ok: false, error: MSG_NUMERO_PRIS });
    expect(await demanderLiaison(C, "META_COMPTE_PUB", "100100100", auteur)).toEqual({ ok: false, error: MSG_NUMERO_PRIS });
    expect(await demanderLiaison(C, "GOOGLE_ADS_CLIENT", "555-000-1234", auteur)).toEqual({ ok: false, error: MSG_NUMERO_PRIS });
    expect(await demanderLiaison(C, "GOOGLE_ADS_CLIENT", "5550009876", auteur)).toEqual({ ok: false, error: MSG_NUMERO_PRIS });
    expect(await demanderLiaison(OPERATRICE, "META_PAGE", "123456", auteur)).toMatchObject({ ok: false });
    expect(await liaisonsDe(C)).toEqual([]);
  });

  it("la base refuse elle-même un doublon et un numéro « libre » sur une liaison vivante", async () => {
    await expect(
      prismaPlateforme.$executeRaw`INSERT INTO "LiaisonPub" ("id","organizationId","type","numero","numeroActif","etat","updatedAt")
        VALUES ('doublon-test', ${C}, 'META_PAGE', '777000777', '777000777', 'DEMANDEE', now())`,
    ).rejects.toThrow();
    await expect(
      prismaPlateforme.$executeRaw`INSERT INTO "LiaisonPub" ("id","organizationId","type","numero","numeroActif","etat","updatedAt")
        VALUES ('incoherent-test', ${C}, 'META_PIXEL', '1234567', NULL, 'ACTIVE', now())`,
    ).rejects.toThrow();
  });

  it("C ne voit JAMAIS les liaisons de B (RLS + organisation)", async () => {
    const deB = await liaisonsDe(B);
    expect(deB).toHaveLength(2);
    expect(await prismaPourOrg(prisma, C).liaisonPub.findMany({ where: { organizationId: C, id: { in: deB.map((l) => l.id) } } })).toEqual([]);
    expect(await numerosPubDe(C)).toEqual({});
  });
});

describe("rien n'est lu avant l'approbation", () => {
  it("demande en attente : integrationDe null, synchro refusée, aucun appel", async () => {
    expect(await integrationDe(B, "meta")).toBeNull();
    expect(await integrationDe(B, "google_ads")).toBeNull();
    await expect(avecOrganisation(B, () => syncMetaInsights(1))).rejects.toThrow();
    expect(await avecOrganisation(B, () => sendMetaConversion({ event_name: "Lead", email: "a@b.c" }))).toBe(false);
    expect(await orgDeLaPageMeta("777000777")).toBeNull();
    expect(appels).toEqual([]);
  });
});

describe("liaison active : B lit SES comptes, jamais ceux de Exemple", () => {
  it("après approbation (ACTIVE) : identifiants de la plateforme + numéros de B", async () => {
    for (const l of await liaisonsDe(B)) await majLiaison(B, l.id, { etat: "ACTIVE" });
    const m = await integrationDe(B, "meta");
    expect(m).toMatchObject({ acces: "partenaire", adAccountId: "424242", pageId: "777000777", systemUserToken: "jeton-systeme-plateforme" });
    expect(m?.pixelId).toBeUndefined();
    expect(m?.capiToken).toBeUndefined();
    expect(await integrationDe(C, "meta")).toBeNull();
    expect(await organisationsAvecLiaisonActive("meta", ["META_COMPTE_PUB"])).toEqual([B]);
    expect(await orgDeLaPageMeta("777000777")).toBe(B);
    expect(await orgDeLaPageMeta("200200200")).toBe(OPERATRICE);
  });

  it("synchro Meta de B : seulement act_424242, lignes rangées chez B", async () => {
    const r = await avecOrganisation(B, () => syncMetaInsights(1));
    expect(r.rows).toBe(1);
    expect(appels.length).toBeGreaterThan(0);
    expect(appels.every((u) => u.includes("act_424242"))).toBe(true);
    expect(appels.some((u) => u.includes("100100100"))).toBe(false);
    expect(await prismaPourOrg(prisma, B).adInsight.count({ where: { organizationId: B, campaignId: "camp-b" } })).toBe(1);
    expect(await prismaPourOrg(prisma, C).adInsight.count({ where: { organizationId: C } })).toBe(0);
    expect(await prismaPourOrg(prisma, OPERATRICE).adInsight.count({ where: { organizationId: OPERATRICE, campaignId: "camp-b" } })).toBe(0);
  });

  it("conversions de B sans pixel lié : rien envoyé (jamais au pixel de Exemple)", async () => {
    expect(await avecOrganisation(B, () => sendMetaConversion({ event_name: "Lead", email: "a@b.c" }))).toBe(false);
    expect(appels.some((u) => u.includes("300300300"))).toBe(false);
  });

  it("Exemple : .env, inchangée", async () => {
    expect(await integrationDe(OPERATRICE, "meta")).toMatchObject({ adAccountId: "act_100100100", pageId: "200200200", pixelId: "300300300", capiToken: "capi-rose" });
    expect((await integrationDe(OPERATRICE, "meta"))?.acces).toBeUndefined();
    expect(await integrationDe(OPERATRICE, "google_ads")).toMatchObject({ customerId: "555-000-1234" });
  });

  it("console : toutes les entreprises ; entreprise : les siennes", async () => {
    const tout = await listerLiaisonsPlateforme();
    expect(tout.filter((l) => l.organizationId === B)).toHaveLength(2);
    expect(tout.find((l) => l.organizationId === B)?.organisationNom).toMatch(/Toitures Pub B/);
  });
});

describe("refus et retrait", () => {
  it("retirée : plus rien de lu ; le numéro se libère pour une autre entreprise", async () => {
    const page = (await liaisonsDe(B)).find((l) => l.type === "META_PAGE")!;
    await majLiaison(B, page.id, { etat: "RETIREE" });
    expect((await integrationDe(B, "meta"))?.pageId).toBeUndefined();
    expect(await orgDeLaPageMeta("777000777")).toBeNull();
    const c = await demanderLiaison(C, "META_PAGE", "777000777", auteur);
    expect(c.ok).toBe(true);
    // Demande de C pas approuvée : la page reste ignorée.
    expect(await orgDeLaPageMeta("777000777")).toBeNull();
  });
});
