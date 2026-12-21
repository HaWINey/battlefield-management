/**
 * Boîte courriel par organisation — base JETABLE (scripts/tests-integration.sh, deux modes : crm et crm_app/RLS).
 * Google simulé (aucun appel réseau). Exemple (org_principale) + B (boîte connectée) + C (sans boîte).
 * B sans boîte → refus, rien envoyé ; B avec boîte → jetons de B, jamais ceux de Exemple ; Exemple inchangée ;
 * jetons chiffrés en base ; isolation (C ne voit rien de B, B ne lit pas gmail:tokens) ; lectures par boîte ;
 * job d'une organisation sans boîte → FAILED tout de suite, sans réessai ni alerte à l'admin.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";

const h = vi.hoisted(() => ({
  envois: [] as { creds: Record<string, unknown>; raw: string }[],
  alertes: [] as string[],
}));

vi.mock("@/lib/environnement", async (orig) => ({ ...((await orig()) as object), envoiBloque: () => false }));
vi.mock("@/lib/notify-admin", () => ({
  alerterBug: async (cle: string) => { h.alertes.push(cle); return true; },
  texterAdmin: async () => undefined, texterAdminSeulement: async () => undefined, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,
  suivreSante: async () => undefined,
}));
vi.mock("@/lib/jobs/rappels", async (orig) => {
  const vrai = (await orig()) as Record<string, unknown>;
  const { sendEmail } = await import("@/lib/gmail");
  return {
    ...vrai,
    handleSendSms: async (job: { payload: { boiteTest?: boolean } }) => {
      if (job.payload?.boiteTest) await sendEmail({ to: "client@exemple.test", subject: "Rappel", html: "<p>x</p>", envoi: { categorie: "CLIENT_TRANSACTION", automatique: true } });
    },
  };
});
vi.mock("googleapis", () => {
  class OAuth2 {
    creds: Record<string, unknown> = {};
    setCredentials(c: Record<string, unknown>) { this.creds = c; }
    on() {}
  }
  return {
    google: {
      auth: { OAuth2 },
      gmail: ({ auth }: { auth: OAuth2 }) => ({
        users: { messages: { send: async ({ requestBody }: { requestBody: { raw: string } }) => {
          h.envois.push({ creds: auth.creds, raw: Buffer.from(requestBody.raw, "base64url").toString("utf8") });
          return { data: {} };
        } } },
      }),
    },
  };
});

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { reglagesDe, reglagesPlateforme } from "@/lib/reglages";
import { sendEmail, sendEmailPlateforme } from "@/lib/gmail";
import { executerJobsDus } from "@/lib/jobs/executer";
import { definirSurcharge } from "@/lib/acces/administration";
import { BoiteCourrielAbsente, CIBLE_PLATEFORME, CLE_BOITE_ORG, CLE_BOITE_PLATEFORME, enregistrerBoite, lireBoite, sommeParBoite, supprimerBoite } from "./boite";

const A = "org_principale";
let B = "";
let C = "";
const JETONS_OPERATRICE = { access_token: "acces-operatrice", refresh_token: "rafraichi-op", expiry_date: 9e12, email: "boite-operatrice@exemple.test" };
const JETONS_B = { access_token: "acces-b", refresh_token: "rafraichi-b", expiry_date: 9e12, email: "boite-b@exemple.test" };
const COURRIEL = { to: "client@exemple.test", subject: "Soumission", html: "<p>Bonjour</p>", envoi: { categorie: "INTERNE" as const } };
let roseAvant: string | null = null;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  delete process.env.GMAIL_FROM;
  const u = await prisma.user.upsert({
    where: { email: "boite-courriel@test.local" }, update: {},
    create: { email: "boite-courriel@test.local", name: "Proprio boîte", passwordHash: "x", role: "ADMIN" },
  });
  // Organisations minimales (organisation, paramètres, membre actif) : sans dépendre du modèle de plan comptable.
  const t = Date.now();
  const creer = async (nom: string) => {
    const o = await prisma.organization.create({ data: { nom: `${nom} ${t}`, estOperateur: false } });
    await prismaPourOrg(prisma, o.id).organizationSettings.create({ data: { organizationId: o.id, raisonSociale: `${nom} inc.`, nomCommercial: nom } });
    await prismaPourOrg(prisma, o.id).membership.create({ data: { organizationId: o.id, userId: u.id, role: "ADMIN" } });
    return o.id;
  };
  B = await creer("Toitures Boite B");
  C = await creer("Paysages Boite C");
  roseAvant = await reglagesPlateforme().lire("gmail:tokens");
  await reglagesPlateforme().ecrire("gmail:tokens", JSON.stringify(JETONS_OPERATRICE));
});

afterAll(async () => {
  if (roseAvant === null) await reglagesPlateforme().supprimer("gmail:tokens");
  else await reglagesPlateforme().ecrire("gmail:tokens", roseAvant);
  await prismaPlateforme.$executeRaw`DELETE FROM "ScheduledJob" WHERE payload->>'boiteTest' = 'true'`;
  await prisma.organization.deleteMany({ where: { id: { in: [B, C].filter(Boolean) } } });
  await prisma.user.deleteMany({ where: { email: "boite-courriel@test.local" } });
  await prisma.$disconnect();
});

describe("B sans boîte", () => {
  it("envoi refusé (message clair), rien envoyé, jamais par la boîte de Exemple", async () => {
    h.envois.length = 0;
    await expect(avecOrganisation(B, () => sendEmail(COURRIEL))).rejects.toBeInstanceOf(BoiteCourrielAbsente);
    await expect(avecOrganisation(B, () => sendEmail(COURRIEL))).rejects.toThrow(/Connectez votre boîte courriel dans Réglages/);
    expect(h.envois).toHaveLength(0);
  });
  it("job de C (sans boîte) → FAILED tout de suite, aucun réessai, aucune alerte à l'admin", async () => {
    h.alertes.length = 0;
    // Plan BETA sans « textos » (59fc596) : C doit l'avoir pour que son SEND_SMS aille jusqu'à la boîte.
    const u = await prisma.user.findUniqueOrThrow({ where: { email: "boite-courriel@test.local" } });
    await definirSurcharge(C, "textos", true, "test", { id: u.id, name: u.name });
    const job = await prismaPourOrg(prisma, C).scheduledJob.create({
      data: { organizationId: C, type: "SEND_SMS", runAt: new Date(Date.now() - 60_000), payload: { boiteTest: true } },
    });
    await executerJobsDus(50);
    const apres = await prismaPourOrg(prisma, C).scheduledJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(apres.status).toBe("FAILED");
    expect((apres.payload as Record<string, unknown>)._essais).toBe(1);
    expect(String((apres.payload as Record<string, unknown>)._erreur)).toMatch(/Connectez votre boîte courriel/);
    expect(h.alertes).toHaveLength(0);
    expect(h.envois).toHaveLength(0);
  });
});

describe("B avec boîte", () => {
  beforeAll(async () => {
    await enregistrerBoite(B, JETONS_B);
  });
  it("jetons stockés dans l'organisation de B, CHIFFRÉS", async () => {
    const lignes = await prismaPourOrg(prisma, B).appSetting.findMany({ where: { key: CLE_BOITE_ORG } });
    expect(lignes).toHaveLength(1);
    expect(lignes[0].organizationId).toBe(B);
    expect(lignes[0].value.startsWith("v1:")).toBe(true);
    expect(lignes[0].value).not.toContain("acces-b");
    expect(lignes[0].value).not.toContain("boite-b@exemple.test");
    expect(await lireBoite(B)).toEqual(JETONS_B);
  });
  it("envoi avec les jetons de B et son adresse, jamais ceux de Exemple", async () => {
    h.envois.length = 0;
    await avecOrganisation(B, () => sendEmail(COURRIEL));
    expect(h.envois).toHaveLength(1);
    expect(h.envois[0].creds).toMatchObject({ access_token: "acces-b", refresh_token: "rafraichi-b" });
    expect(h.envois[0].raw).toMatch(/^From: .* <boite-b@exemple\.test>/m);
    expect(h.envois[0].raw).not.toContain("boite-operatrice@exemple.test");
  });
  it("Exemple inchangée : ses jetons (gmail:tokens, en clair), son expéditeur", async () => {
    h.envois.length = 0;
    await avecOrganisation(A, () => sendEmail(COURRIEL));
    expect(h.envois[0].creds).toMatchObject({ access_token: "acces-operatrice" });
    expect(h.envois[0].raw).not.toContain("boite-b@exemple.test");
    expect(JSON.parse((await reglagesPlateforme().lire("gmail:tokens"))!)).toEqual(JETONS_OPERATRICE);
    expect(await prismaPourOrg(prisma, A).appSetting.count({ where: { key: CLE_BOITE_ORG } })).toBe(0);
  });
  it("courriel de plateforme depuis B sans boîte de plateforme → erreur, jamais la boîte de l'opératrice", async () => {
    h.envois.length = 0;
    await expect(avecOrganisation(B, () => sendEmailPlateforme({ ...COURRIEL, fromName: "Battlefield" }))).rejects.toThrow(/plateforme non connectée/);
    expect(h.envois).toHaveLength(0);
  });
  it("boîte de la PLATEFORME connectée : courriel de plateforme envoyé par elle (chiffrée, nom Battlefield) ; déconnectée : secours opératrice seulement sur demande", async () => {
    await enregistrerBoite(CIBLE_PLATEFORME, { access_token: "acces-plateforme", refresh_token: "r-plateforme", expiry_date: 9e12, email: "info@plateforme.test" });
    const brut = await reglagesPlateforme().lire(CLE_BOITE_PLATEFORME);
    expect(brut).not.toContain("acces-plateforme"); // chiffrée
    expect((await lireBoite(CIBLE_PLATEFORME))?.email).toBe("info@plateforme.test");
    h.envois.length = 0;
    await avecOrganisation(B, () => sendEmailPlateforme(COURRIEL));
    expect(h.envois[0].creds).toMatchObject({ access_token: "acces-plateforme" });
    expect(h.envois[0].raw).toContain("From: Battlefield <info@plateforme.test>");
    // Les courriels des ENTREPRISES ne passent jamais par la boîte de la plateforme.
    h.envois.length = 0;
    await avecOrganisation(A, () => sendEmail(COURRIEL));
    expect(h.envois[0].creds).toMatchObject({ access_token: "acces-operatrice" });
    await supprimerBoite(CIBLE_PLATEFORME);
    expect(await lireBoite(CIBLE_PLATEFORME)).toBeNull();
    h.envois.length = 0;
    await expect(sendEmailPlateforme(COURRIEL)).rejects.toThrow(/plateforme non connectée/);
    await sendEmailPlateforme(COURRIEL, { secoursOperatrice: true });
    expect(h.envois[0].creds).toMatchObject({ access_token: "acces-operatrice" });
  });
  it("isolation : C ne voit rien de B ; B ne lit pas la clé de Exemple", async () => {
    expect(await lireBoite(C)).toBeNull();
    expect(await reglagesDe(C).lire(CLE_BOITE_ORG)).toBeNull();
    expect(await prismaPourOrg(prisma, C).appSetting.count({ where: { key: CLE_BOITE_ORG } })).toBe(0);
    await expect(reglagesDe(B).lire("gmail:tokens")).rejects.toThrow(/plateforme/);
    h.envois.length = 0;
    await expect(avecOrganisation(C, () => sendEmail(COURRIEL))).rejects.toBeInstanceOf(BoiteCourrielAbsente);
    expect(h.envois).toHaveLength(0);
  });
  it("lectures génériques : une passe par boîte connectée (Exemple, B), jamais C", async () => {
    const vus: string[] = [];
    const n = await sommeParBoite(async () => { vus.push(await getOrgId()); return 1; });
    expect(vus).toContain(A);
    expect(vus).toContain(B);
    expect(vus).not.toContain(C);
    expect(vus[0]).toBe(A);
    expect(n).toBe(vus.length);
  });
  it("déconnexion de B : seulement sa boîte, ensuite refus", async () => {
    await supprimerBoite(B);
    expect(await lireBoite(B)).toBeNull();
    expect(await lireBoite(A)).toEqual(JETONS_OPERATRICE);
    await expect(avecOrganisation(B, () => sendEmail(COURRIEL))).rejects.toBeInstanceOf(BoiteCourrielAbsente);
  });
});
