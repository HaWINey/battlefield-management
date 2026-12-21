/**
 * Lot I2 — espace Postiz par entreprise. Base JETABLE (scripts/tests-integration.sh ; RLS_APP=1 : l'app en crm_app) ;
 * la « base de Postiz » est une seconde base créée dans le même conteneur jetable avec le sous-ensemble fidèle du
 * schéma de Postiz (__fixtures__/schema-postiz.ts). Jamais la base de Postiz réelle.
 *   - refus pour Exemple (et rien d'écrit) ; fonction désactivée sans base ;
 *   - création : Organization + User LOCAL (bcrypt) + UserOrganization, clé rangée chiffrée dans le coffre ;
 *   - idempotence ; isolation entre entreprises (coffre RLS, clés distinctes) ; compte existant ; super-admin refusé ;
 *   - nouveau mot de passe ; menu /publier ; connecteur Claude ; aucun secret dans le rendu.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Prisma } from "@prisma/client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), redirect: () => { throw new Error("redirect"); }, notFound: () => { throw new Error("notFound"); } }));
vi.mock("@/auth", () => ({ auth: async () => null, authBrut: async () => null, majSession: async () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { enregistrerIntegration, supprimerIntegration } from "@/lib/integrations/coffre";
import { definirSurcharge } from "@/lib/acces/administration";
import { invaliderDroits } from "@/lib/acces/droits";
import { liensMasques } from "@/lib/acces/menu";
import { handle, OUTILS_POSTIZ_ENTREPRISE } from "@/lib/mcp/serveur";
import { basePostizDepuis, type BasePostiz } from "./base";
import { SCHEMA_POSTIZ } from "./__fixtures__/schema-postiz";
import { CLE_ESPACE_POSTIZ, POSTIZ_URL_PUBLIQUE, marqueurEspace } from "./espace-pur";
import { EspacePostizRefuse, MESSAGE_POSTIZ_DESACTIVE, creerEspacePostiz, etatEspacePostiz, lireFicheEspace, reinitialiserMotDePassePostiz } from "./espace";
import { EspacePostiz } from "@/app/(app)/parametres/integrations/espace-postiz";

const A = "org_principale";
const s = Date.now();
const B = `org_pz_b_${s}`;
const C = `org_pz_c_${s}`;
const D = `org_pz_d_${s}`;
const E = `org_pz_e_${s}`;
const BASE_PZ = `postiz_i2_${s}`;
const PAR = { id: "", nom: "Console (test)" };
const users: string[] = [];
let base: BasePostiz & { fermer(): Promise<void> };
let courrielB = "";
let courrielE = "";

const q = <T,>(sql: Prisma.Sql) => base.transaction((t) => t.lire<T>(sql));
/** POSTIZ_COPIE_URL : copie jetable de la vraie base de Postiz (répétition manuelle) ; sinon base créée ici. */
const COPIE = process.env.POSTIZ_COPIE_URL;
/** Espaces qui existaient avant le test (Exemple, etc.) : clé, nom, membres — ne doivent jamais bouger. */
const instantane = () =>
  q<{ id: string; apiKey: string | null; name: string; membres: string }>(Prisma.sql`
    SELECT o.id, o."apiKey", o.name, coalesce(string_agg(uo."userId" || ':' || uo.role::text || ':' || u.password, ',' ORDER BY uo.id), '') AS membres
    FROM "Organization" o LEFT JOIN "UserOrganization" uo ON uo."organizationId" = o.id LEFT JOIN "User" u ON u.id = uo."userId"
    WHERE o.description IS NULL OR o.description NOT LIKE 'battlefield:%' GROUP BY o.id ORDER BY o.id`);
let avantEspaces: Awaited<ReturnType<typeof instantane>> = [];

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  process.env.AUTH_SECRET ??= "secret-de-test-postiz-espace";
  process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
  delete process.env.POSTIZ_API_URL;
  delete process.env.POSTIZ_PUBLIC_URL;
  if (COPIE) {
    // Répétition sur une COPIE jetable de la vraie base de Postiz (pg_dump), jamais la base elle-même.
    base = basePostizDepuis(COPIE);
  } else {
    await prismaPlateforme.$executeRawUnsafe(`CREATE DATABASE "${BASE_PZ}"`);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${BASE_PZ}`;
    base = basePostizDepuis(url.toString());
    await base.transaction(async (t) => {
      for (const ddl of SCHEMA_POSTIZ) await t.ecrire(Prisma.raw(ddl));
    });
  }
  // Espace « Exemple » existant dans Postiz (comme en prod) : ne doit jamais bouger.
  await base.transaction(async (t) => {
    await t.ecrire(Prisma.sql`INSERT INTO "Organization"(id,name,"apiKey","updatedAt") VALUES ('pz-op','Exemple','cle-de-orgo-0000000000000000000000000000000000000000000000000000',now())`);
    await t.ecrire(Prisma.sql`INSERT INTO "User"(id,email,password,"providerName",timezone,"updatedAt") VALUES ('pz-u-op','orgOp@test.local','$2b$10$x','LOCAL',0,now())`);
    await t.ecrire(Prisma.sql`INSERT INTO "UserOrganization"(id,"userId","organizationId",role,"updatedAt") VALUES ('pz-uo-rose','pz-u-op','pz-op','SUPERADMIN',now())`);
  });
  avantEspaces = await instantane();

  await prismaPlateforme.organization.upsert({ where: { id: A }, update: {}, create: { id: A, nom: "Exemple (test)", estOperateur: true } });
  for (const [id, nom] of [[B, "Entreprise B (Postiz)"], [C, "Entreprise C (Postiz)"], [D, "Entreprise D (Postiz)"], [E, "Entreprise E (Postiz)"]]) {
    await prismaPlateforme.organization.create({ data: { id, nom, planId: "plan_beta" } });
  }
  courrielB = `Admin-B-${s}@Test.local`;
  courrielE = `admin-e-${s}@test.local`;
  const uB = await prisma.user.create({ data: { email: courrielB, name: "Admin B", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: B, role: "ADMIN" }] } } });
  const uC = await prisma.user.create({ data: { email: `admin-c-${s}@test.local`, name: "Admin C", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: C, role: "ADMIN" }] } } });
  const uE = await prisma.user.create({ data: { email: courrielE, name: "Admin E", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: E, role: "ADMIN" }] } } });
  // D : même administrateur que B (une personne, deux entreprises).
  await prismaPourOrg(prisma, D).membership.create({ data: { organizationId: D, userId: uB.id, role: "ADMIN" } });
  const plateforme = await prismaPlateforme.user.create({ data: { email: `console-pz-${s}@test.local`, name: "Console", passwordHash: "x", role: "SUPERADMIN" } });
  PAR.id = plateforme.id;
  users.push(uB.id, uC.id, uE.id, plateforme.id);
});

afterAll(async () => {
  await base?.fermer();
  if (!COPIE) await prismaPlateforme.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${BASE_PZ}" WITH (FORCE)`).catch(() => undefined);
  await prismaPlateforme.organization.deleteMany({ where: { id: { in: [B, C, D, E] } } });
  await prismaPlateforme.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
  await prismaPlateforme.$disconnect();
});

const espacesDe = (orgId: string) => q<{ id: string; apiKey: string; name: string }>(Prisma.sql`SELECT id, "apiKey", name FROM "Organization" WHERE description = ${marqueurEspace(orgId)}`);

describe("refus", () => {
  it("Exemple : refusé, rien d'écrit ni dans Postiz ni dans le coffre de Exemple", async () => {
    await expect(creerEspacePostiz(A, PAR, { base })).rejects.toBeInstanceOf(EspacePostizRefuse);
    await expect(reinitialiserMotDePassePostiz(A, { base })).rejects.toBeInstanceOf(EspacePostizRefuse);
    expect(await q<{ n: number }>(Prisma.sql`SELECT count(*)::int n FROM "Organization" WHERE description LIKE 'battlefield:%'`)).toEqual([{ n: 0 }]);
    expect(await prismaPourOrg(prisma, A).appSetting.count({ where: { organizationId: A, key: { in: ["integration:postiz", CLE_ESPACE_POSTIZ] } } })).toBe(0);
    expect((await etatEspacePostiz(A)).operatrice).toBe(true);
  });

  it("sans base (POSTIZ_DATABASE_URL absente) : message clair", async () => {
    await expect(creerEspacePostiz(B, PAR, { base: null })).rejects.toThrow(MESSAGE_POSTIZ_DESACTIVE);
    expect((await etatEspacePostiz(B)).disponible).toBe(false);
  });

  it("courriel qui n'est pas celui d'un administrateur : refusé", async () => {
    await expect(creerEspacePostiz(B, PAR, { base, courriel: "inconnu@test.local" })).rejects.toThrow(/administrateur/);
    expect(await espacesDe(B)).toEqual([]);
  });
});

let motDePasseB = "";
let cleB = "";

describe("création", () => {
  it("B : Organization + User LOCAL bcrypt + UserOrganization, clé dans le coffre de B", async () => {
    const r = await creerEspacePostiz(B, PAR, { base });
    expect(r.cree).toBe(true);
    expect(r.courriel).toBe(courrielB.toLowerCase());
    expect(r.motDePasse).toMatch(/^[\w-]{24}$/);
    motDePasseB = r.motDePasse!;
    const [o, ...autres] = await espacesDe(B);
    expect(autres).toEqual([]);
    expect(o.apiKey).toMatch(/^[0-9a-f]{64}$/);
    expect(o.name).toBe("Entreprise B (Postiz)");
    cleB = o.apiKey;
    const [u] = await q<{ id: string; email: string; password: string; providerName: string; isSuperAdmin: boolean; activated: boolean; role: string }>(Prisma.sql`
      SELECT u.id, u.email, u.password, u."providerName"::text, u."isSuperAdmin", u.activated, uo.role::text FROM "User" u JOIN "UserOrganization" uo ON uo."userId" = u.id WHERE uo."organizationId" = ${o.id}`);
    expect(u).toMatchObject({ email: courrielB.toLowerCase(), providerName: "LOCAL", isSuperAdmin: false, activated: true, role: "SUPERADMIN" });
    expect(bcrypt.compareSync(motDePasseB, u.password)).toBe(true);
    const cfg = await integrationDe(B, "postiz");
    expect(cfg).toEqual({ apiUrl: "http://postiz:5000/api/public/v1", apiKey: cleB, publicUrl: POSTIZ_URL_PUBLIQUE });
    expect((await lireFicheEspace(B))?.postizOrgId).toBe(o.id);
  });

  it("idempotent : 2e appel = même espace, même clé, aucun nouveau compte ni mot de passe", async () => {
    const r = await creerEspacePostiz(B, PAR, { base });
    expect(r).toMatchObject({ cree: false, motDePasse: null });
    expect((await espacesDe(B)).map((o) => o.apiKey)).toEqual([cleB]);
    expect(await q<{ n: number }>(Prisma.sql`SELECT count(*)::int n FROM "User" WHERE lower(email) = ${courrielB.toLowerCase()}`)).toEqual([{ n: 1 }]);
    expect((await integrationDe(B, "postiz"))?.apiKey).toBe(cleB);
  });

  it("coffre retiré puis espace revérifié : la clé revient (aucun doublon côté Postiz)", async () => {
    await supprimerIntegration(B, "postiz");
    expect(await integrationDe(B, "postiz")).toBeNull();
    await creerEspacePostiz(B, PAR, { base });
    expect((await integrationDe(B, "postiz"))?.apiKey).toBe(cleB);
    expect(await espacesDe(B)).toHaveLength(1);
  });

  it("C : espace et clé distincts ; le coffre de C ne voit jamais celui de B (RLS) ; Exemple inchangée", async () => {
    await creerEspacePostiz(C, PAR, { base });
    const cfgC = await integrationDe(C, "postiz");
    expect(cfgC?.apiKey).toMatch(/^[0-9a-f]{64}$/);
    expect(cfgC?.apiKey).not.toBe(cleB);
    const vus = await prismaPourOrg(prisma, C).$transaction((tx) => tx.$queryRaw<{ organizationId: string }[]>`SELECT "organizationId" FROM "AppSetting" WHERE key IN ('integration:postiz', 'postiz:espace')`);
    expect(new Set(vus.map((v) => v.organizationId))).toEqual(new Set([C]));
    const orgOp = await q<{ apiKey: string }>(Prisma.sql`SELECT "apiKey" FROM "Organization" WHERE id = 'pz-op'`);
    expect(orgOp).toEqual([{ apiKey: "cle-de-orgo-0000000000000000000000000000000000000000000000000000" }]);
    expect(await q<{ n: number }>(Prisma.sql`SELECT count(*)::int n FROM "UserOrganization" WHERE "organizationId" = 'pz-op'`)).toEqual([{ n: 1 }]);
  });

  it("D (même administrateur que B) : compte existant relié, aucun mot de passe ; mots de passe de B et D jamais réinitialisés", async () => {
    const r = await creerEspacePostiz(D, PAR, { base });
    expect(r).toMatchObject({ cree: true, motDePasse: null, compteExistant: true });
    await expect(reinitialiserMotDePassePostiz(D, { base })).rejects.toThrow(/existait avant/);
    // Le compte de B ouvre maintenant aussi D : son mot de passe ne se change plus d'ici.
    await expect(reinitialiserMotDePassePostiz(B, { base })).rejects.toThrow(/autre espace/);
    const [u] = await q<{ password: string }>(Prisma.sql`SELECT password FROM "User" WHERE lower(email) = ${courrielB.toLowerCase()}`);
    expect(bcrypt.compareSync(motDePasseB, u.password)).toBe(true);
  });

  it("E : courriel d'un super-administrateur de Postiz → refusé, rien de créé (transaction annulée)", async () => {
    await base.transaction((t) => t.ecrire(Prisma.sql`INSERT INTO "User"(id,email,password,"providerName",timezone,"isSuperAdmin","updatedAt") VALUES ('pz-u-super',${courrielE},'x','LOCAL',0,true,now())`));
    await expect(creerEspacePostiz(E, PAR, { base })).rejects.toThrow(/super-administrateur/);
    expect(await espacesDe(E)).toEqual([]);
    expect(await integrationDe(E, "postiz")).toBeNull();
  });

  it("configuration saisie à la main : la création ne l'écrase pas", async () => {
    await base.transaction((t) => t.ecrire(Prisma.sql`UPDATE "User" SET "isSuperAdmin" = false WHERE id = 'pz-u-super'`));
    await enregistrerIntegration(E, "postiz", { apiUrl: "https://postiz.exemple.com/api/public/v1", apiKey: "cle-manuelle-de-E-123456" }, null);
    await expect(creerEspacePostiz(E, PAR, { base })).rejects.toThrow(/à la main/);
    expect((await integrationDe(E, "postiz"))?.apiKey).toBe("cle-manuelle-de-E-123456");
    await supprimerIntegration(E, "postiz");
  });
});

describe("nouveau mot de passe", () => {
  it("C : nouveau mot de passe valide, l'ancien ne marche plus ; fiche datée", async () => {
    const fiche = (await lireFicheEspace(C))!;
    const avant = (await q<{ password: string }>(Prisma.sql`SELECT password FROM "User" WHERE id = ${fiche.postizUserId}`))[0].password;
    const r = await reinitialiserMotDePassePostiz(C, { base });
    const apres = (await q<{ password: string }>(Prisma.sql`SELECT password FROM "User" WHERE id = ${fiche.postizUserId}`))[0].password;
    expect(apres).not.toBe(avant);
    expect(bcrypt.compareSync(r.motDePasse, apres)).toBe(true);
    expect((await lireFicheEspace(C))?.motDePasseReinitialiseLe).toBeTruthy();
  });
});

describe("menu, connecteur Claude, rendu", () => {
  it("menu : /publier masqué sans module, sans espace ; visible avec les deux ; Exemple : rien de masqué", async () => {
    invaliderDroits();
    expect(await liensMasques(B)).toContain("/publier"); // BETA : module exclu
    await definirSurcharge(B, "publications_sociales", true, "test I2", { id: PAR.id });
    await definirSurcharge(E, "publications_sociales", true, "test I2", { id: PAR.id });
    expect(await liensMasques(B)).not.toContain("/publier");
    expect(await liensMasques(E)).toContain("/publier"); // module inclus, mais aucun espace
    expect(await liensMasques(A)).toEqual([]);
  });

  it("connecteur : outils Postiz pour B (module + espace), jamais pour E ; descriptions neutres", async () => {
    await definirSurcharge(B, "mcp", true, "test I2", { id: PAR.id });
    await definirSurcharge(E, "mcp", true, "test I2", { id: PAR.id });
    const liste = async (org: string) =>
      ((await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, false, { mode: "oauth", userId: PAR.id, nom: "t", orgId: org })) as { result: { tools: { name: string; description: string }[] } }).result.tools;
    const outilsB = await liste(B);
    for (const n of OUTILS_POSTIZ_ENTREPRISE) expect(outilsB.map((t) => t.name)).toContain(n);
    expect(outilsB.map((t) => t.name)).not.toContain("performance_publications");
    expect(JSON.stringify(outilsB)).not.toMatch(/\bOperatrice\b|\bAdmin\b/);
    const nomsE = (await liste(E)).map((t) => t.name);
    for (const n of OUTILS_POSTIZ_ENTREPRISE) expect(nomsE).not.toContain(n);
    const appelE = (await handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "canaux_postiz", arguments: {} } }, false, { mode: "oauth", userId: PAR.id, nom: "t", orgId: E })) as { error?: { message: string } };
    expect(appelE.error?.message).toMatch(/Outil inconnu/);
  });

  it("espaces existants (Exemple…) : clé, nom, membres et mots de passe identiques à avant", async () => {
    expect(avantEspaces.length).toBeGreaterThan(0);
    expect(await instantane()).toEqual(avantEspaces);
  });

  it("aucun secret dans l'état ni dans le rendu de la carte", async () => {
    const etat = await etatEspacePostiz(B);
    const cle = (await integrationDe(B, "postiz"))!.apiKey!;
    const [u] = await q<{ password: string }>(Prisma.sql`SELECT password FROM "User" WHERE lower(email) = ${courrielB.toLowerCase()}`);
    const html = renderToStaticMarkup(
      React.createElement(EspacePostiz, {
        espace: { courriel: etat.fiche!.courriel, creeLe: etat.fiche!.creeLe, compteExistant: etat.fiche!.compteExistant },
        urlPublique: etat.urlPublique, configuree: etat.configuree, disponible: true,
      }),
    );
    for (const texte of [JSON.stringify(etat), html]) {
      expect(texte).not.toContain(cle);
      expect(texte).not.toContain(u.password);
      expect(texte).not.toContain(motDePasseB);
    }
    expect(html).toContain("testeurs");
    expect(html).toContain("Ouvrir Postiz");
  });
});
