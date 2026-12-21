/**
 * Lot I0 — coffre des intégrations, base JETABLE (scripts/tests-integration.sh, modes crm et crm_app/RLS).
 * Exemple (org_principale) lit toujours .env ; B a SA configuration (chiffrée en base) ; C ne lit jamais celle de B ;
 * un texto de B part avec le Twilio de B, jamais celui de Exemple ; retrait ; état sans secret.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";

vi.mock("@/lib/environnement", async (orig) => ({ ...((await orig()) as object), envoiBloque: () => false }));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { exigerIntegration, integrationDe, IntegrationAbsente } from "@/lib/organisation/integrations";
import { envoyerSmsTwilio } from "@/lib/twilio";
import { cleIntegration, enregistrerIntegration, etatIntegration, lireIntegration, noterTest, supprimerIntegration } from "./coffre";

const A = "org_principale";
let B = "";
let C = "";
const SECRET_B = "cle-postiz-de-B-tres-secrete-4321";
const TWILIO_B = { sid: "AC" + "b".repeat(32), token: "jeton-twilio-B-secret-7777", from: "+15815550000" };
const ENV_AVANT: Record<string, string | undefined> = {};
const ENV_OPERATRICE: Record<string, string> = {
  POSTIZ_API_KEY: "cle-postiz-OPERATRICE",
  POSTIZ_API_URL: "http://postiz:5000/api/public/v1",
  TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
  TWILIO_AUTH_TOKEN: "jeton-twilio-OPERATRICE",
  TWILIO_FROM_NUMBER: "+15815550199",
};

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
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
  B = await creer("Toitures Coffre B");
  C = await creer("Paysages Coffre C");
});

afterAll(async () => {
  for (const [k, v] of Object.entries(ENV_AVANT)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await reglagesDe(A).supprimer(cleIntegration("postiz"));
  await prisma.organization.deleteMany({ where: { id: { in: [B, C].filter(Boolean) } } });
  await prisma.$disconnect();
});

describe("coffre par organisation", () => {
  it("B enregistre SA configuration : lue pour B, chiffrée en base", async () => {
    await enregistrerIntegration(B, "postiz", { apiUrl: "https://postiz-b.exemple.com/api/public/v1", apiKey: SECRET_B }, { id: "u1", nom: "Admin B" });
    expect(await integrationDe(B, "postiz")).toEqual({ apiUrl: "https://postiz-b.exemple.com/api/public/v1", apiKey: SECRET_B });
    const brut = await prismaPlateforme.$queryRaw<{ value: string }[]>`SELECT value FROM "AppSetting" WHERE "organizationId" = ${B} AND key = 'integration:postiz'`;
    expect(brut).toHaveLength(1);
    expect(brut[0].value).not.toContain(SECRET_B);
    expect(brut[0].value).not.toContain("postiz-b.exemple.com");
    expect(JSON.parse(brut[0].value).chiffre).toMatch(/^v1:/);
  });

  it("C ne lit JAMAIS la configuration de B (RLS + organisation)", async () => {
    expect(await integrationDe(C, "postiz")).toBeNull();
    await expect(exigerIntegration(C, "postiz")).rejects.toBeInstanceOf(IntegrationAbsente);
    expect(await reglagesDe(C).lire(cleIntegration("postiz"))).toBeNull();
    const vus = await prismaPourOrg(prisma, C).appSetting.findMany({ where: { key: { startsWith: "integration:" } } });
    expect(vus).toEqual([]);
  });

  it("Exemple lit .env, même si une valeur traîne dans son coffre", async () => {
    await enregistrerIntegration(A, "postiz", { apiKey: "piege-coffre-rose" }, null);
    expect(await integrationDe(A, "postiz")).toMatchObject({ apiKey: "cle-postiz-OPERATRICE", apiUrl: "http://postiz:5000/api/public/v1" });
    expect((await integrationDe(A, "twilio"))?.token).toBe("jeton-twilio-OPERATRICE");
    expect((await integrationDe(B, "postiz"))?.apiKey).toBe(SECRET_B);
  });

  it("état pour l'écran : aperçu masqué ; console : rien de déchiffré", async () => {
    await noterTest(B, "postiz", false, "Clé refusée par le service (HTTP 401).");
    const e = await etatIntegration(B, "postiz");
    expect(e).toMatchObject({ configuree: true, parNom: "Admin B", illisible: false, dernierTest: { ok: false } });
    expect(e.apercu.apiKey).toBe("••••4321");
    expect(JSON.stringify(e)).not.toContain(SECRET_B);
    const console = await etatIntegration(B, "postiz", { apercu: false });
    expect(console.apercu).toEqual({});
    expect((await etatIntegration(C, "postiz")).configuree).toBe(false);
  });

  it("texto de B : Twilio de B, jamais celui de Exemple", async () => {
    await expect(avecOrganisation(C, () => envoyerSmsTwilio("+14185551234", "x"))).rejects.toBeInstanceOf(IntegrationAbsente);
    await enregistrerIntegration(B, "twilio", TWILIO_B, null);
    const appels: { url: string; auth: string; corps: string }[] = [];
    const vrai = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      appels.push({ url: String(url), auth: String((init.headers as Record<string, string>).Authorization), corps: String(init.body) });
      return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
    }) as typeof fetch;
    try {
      expect(await avecOrganisation(B, () => envoyerSmsTwilio("+14185551234", "Bonjour"))).toBe("SM1");
    } finally {
      globalThis.fetch = vrai;
    }
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toContain(TWILIO_B.sid);
    expect(appels[0].auth).toBe("Basic " + Buffer.from(`${TWILIO_B.sid}:${TWILIO_B.token}`).toString("base64"));
    expect(appels[0].corps).toContain(encodeURIComponent(TWILIO_B.from));
    expect(JSON.stringify(appels)).not.toContain(ENV_OPERATRICE.TWILIO_ACCOUNT_SID);
  });

  it("retrait : B redevient sans intégration", async () => {
    expect(await supprimerIntegration(B, "postiz")).toBe(true);
    expect(await supprimerIntegration(B, "postiz")).toBe(false);
    expect(await lireIntegration(B, "postiz")).toBeNull();
    expect(await integrationDe(B, "postiz")).toBeNull();
    expect(await integrationDe(B, "twilio")).not.toBeNull();
  });
});
