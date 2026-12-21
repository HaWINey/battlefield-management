import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * Étape 7 T7.8 (R3, R4 ; module 13 R2) — Row Level Security sur base JETABLE, toutes migrations appliquées.
 *
 * Le rôle de test t78_lecture est l'équivalent de mcp_readonly (NOSUPERUSER, NOBYPASSRLS, non propriétaire,
 * GRANT SELECT seulement), créé ici dans la base jetable. Deux organisations A et B ont chacune un client et un
 * lead. On vérifie : sans app.org_id → 0 ligne sur CHAQUE table scopée ; app.org_id = B → seulement B ;
 * écriture refusée ; requete_sql pour B ne voit rien de A ; requete_sql refuse si une table scopée perd RLS ;
 * requete_sql refusé pour une organisation autre que l'opératrice ; le propriétaire (app, rôle crm) voit tout.
 */
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { executerRequeteSql, REFUS_ORGANISATION } from "@/lib/mcp/requete-sql";
import { oublierVerificationRls } from "@/lib/mcp/rls";
import { MCP_TOOLS_BY_NAME } from "@/lib/mcp/tools";

const A = "org_t78_a";
const B = "org_t78_b";
const ROLE = "t78_lecture";
const MDP = "t78-lecture-test";
let lecture: PrismaClient;
let tables: string[] = [];

type Res = { nombre?: number; lignes?: Record<string, unknown>[]; error?: string };

async function jeu(org: string, nom: string) {
  const db = prismaPourOrg(prisma, org);
  await db.client.create({ data: { organizationId: org, name: `Client ${nom}` } });
  await db.lead.create({ data: { organizationId: org, title: `Lead ${nom}` } });
}

beforeAll(async () => {
  await prisma.organization.create({ data: { id: A, nom: "T7.8 A" } });
  await prisma.organization.create({ data: { id: B, nom: "T7.8 B" } });
  await jeu(A, "A");
  await jeu(B, "B");
  await prismaPourOrg(prisma, "org_principale").client.create({ data: { organizationId: "org_principale", name: "Client Exemple T7.8" } });
  // Rôle équivalent à mcp_readonly (migrations-manuelles/2026-11-15-mcp-readonly.sql), dans la base jetable seulement.
  await prismaPlateforme.$executeRawUnsafe(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ROLE}') THEN CREATE ROLE ${ROLE}; END IF; END $$`);
  await prismaPlateforme.$executeRawUnsafe(`ALTER ROLE ${ROLE} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD '${MDP}'`);
  await prismaPlateforme.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${ROLE}`);
  await prismaPlateforme.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${ROLE}`);
  const url = new URL(process.env.DATABASE_URL!);
  url.username = ROLE;
  url.password = MDP;
  url.searchParams.set("connection_limit", "2");
  process.env.DATABASE_URL_MCP_READONLY = url.toString();
  lecture = new PrismaClient({ datasourceUrl: url.toString() });
  tables = (await prismaPlateforme.$queryRawUnsafe<{ table: string }[]>(`SELECT "table" FROM public.rls_tables_attendues()`)).map((t) => t.table);
  oublierVerificationRls();
});

afterAll(async () => {
  await lecture?.$disconnect();
  await prisma.$disconnect();
});

/** Requête brute par le rôle de test, dans une transaction READ ONLY, app.org_id posé si org est donné. */
async function brut<T>(sql: string, org?: string): Promise<T[]> {
  return lecture.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    if (org) await tx.$queryRaw`SELECT set_config('app.org_id', ${org}, true)`;
    return tx.$queryRawUnsafe<T[]>(sql);
  });
}

describe("T7.8 — migration rls_organisation", () => {
  it("toutes les tables à organizationId ont RLS et la politique org_isolation (énumération dynamique : lot 6 compris s'il est migré avant)", async () => {
    const etat = await prismaPlateforme.$queryRawUnsafe<{ table: string; rls_actif: boolean; politique: boolean }[]>(`SELECT * FROM public.rls_tables_attendues()`);
    expect(etat.length).toBeGreaterThan(100);
    expect(etat.filter((t) => !t.rls_actif || !t.politique)).toEqual([]);
    expect(tables).toEqual(expect.arrayContaining(["Client", "Lead", "Membership", "FeatureFlag"]));
    const force = await prismaPlateforme.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relforcerowsecurity`);
    expect(Number(force[0].n)).toBe(0); // jamais FORCE : le propriétaire garde l'accès
  });
  it("relancer rls_appliquer_organisation() est sans effet (idempotent)", async () => {
    const [{ n }] = await prismaPlateforme.$queryRawUnsafe<{ n: number }[]>(`SELECT public.rls_appliquer_organisation() AS n`);
    expect(n).toBe(tables.length);
    const pol = await prismaPlateforme.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM pg_policy WHERE polname = 'org_isolation'`);
    expect(Number(pol[0].n)).toBe(tables.length);
  });
  it("le propriétaire (rôle de l'app) n'est pas filtré : il voit A et B sans app.org_id", async () => {
    const r = await prismaPlateforme.$queryRawUnsafe<{ o: string }[]>(`SELECT DISTINCT "organizationId" AS o FROM "Client" WHERE "organizationId" IN ('${A}', '${B}')`);
    expect(r.map((x) => x.o).sort()).toEqual([A, B]);
  });
});

describe("T7.8 — R3 : rôle non propriétaire", () => {
  it("sans app.org_id → 0 ligne sur CHAQUE table scopée", async () => {
    const nonVides: string[] = [];
    for (const t of tables) {
      const [{ n }] = await brut<{ n: bigint }>(`SELECT count(*) AS n FROM public."${t}"`).catch(() => [{ n: -1n }]);
      if (n !== 0n) nonVides.push(`${t}=${n}`);
    }
    // -1 = SELECT refusé : aucune table n'est exclue du GRANT de test.
    expect(nonVides).toEqual([]);
    // Le jeu existe bien (sinon le test ne prouverait rien).
    const [{ n }] = await prismaPlateforme.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "Client"`);
    expect(Number(n)).toBeGreaterThanOrEqual(2);
  });
  it("app.org_id = B → seulement les lignes de B, sur chaque table scopée", async () => {
    const fuites: string[] = [];
    for (const t of tables) {
      const [{ n }] = await brut<{ n: bigint }>(`SELECT count(*) AS n FROM public."${t}" WHERE "organizationId" <> '${B}'`, B);
      if (n !== 0n) fuites.push(t);
    }
    expect(fuites).toEqual([]);
    const clients = await brut<{ name: string; organizationId: string }>(`SELECT name, "organizationId" FROM "Client"`, B);
    expect(clients).toEqual([{ name: "Client B", organizationId: B }]);
    const leads = await brut<{ title: string }>(`SELECT title FROM "Lead"`, B);
    expect(leads.map((l) => l.title)).toEqual(["Lead B"]);
  });
  it("écriture refusée : sans droit d'écriture, et avec un droit d'écriture, WITH CHECK refuse une autre organisation", async () => {
    await expect(lecture.$executeRawUnsafe(`INSERT INTO "Client" (id, "organizationId", name, "updatedAt") VALUES ('t78x', '${B}', 'x', now())`)).rejects.toThrow(/permission denied/);
    await prismaPlateforme.$executeRawUnsafe(`GRANT INSERT, UPDATE ON "Client" TO ${ROLE}`);
    try {
      const essai = (org: string) =>
        lecture.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.org_id', ${B}, true)`;
          return tx.$executeRawUnsafe(`INSERT INTO "Client" (id, "organizationId", name, "updatedAt") VALUES ('t78-${org}', '${org}', 'intrus', now())`);
        });
      await expect(essai(A)).rejects.toThrow(/row-level security/);
      // UPDATE des lignes de A depuis B : aucune ligne visible, donc rien de modifié.
      const n = await lecture.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.org_id', ${B}, true)`;
        return tx.$executeRawUnsafe(`UPDATE "Client" SET name = 'pirate' WHERE "organizationId" = '${A}'`);
      });
      expect(n).toBe(0);
    } finally {
      await prismaPlateforme.$executeRawUnsafe(`REVOKE INSERT, UPDATE ON "Client" FROM ${ROLE}`);
    }
    const a = await prismaPourOrg(prisma, A).client.findMany({ select: { name: true } });
    expect(a).toEqual([{ name: "Client A" }]);
  });
});

describe("T7.8 — R4 : requete_sql", () => {
  it("pour B ne voit rien de A (même sans filtre dans la requête)", async () => {
    oublierVerificationRls();
    const r = (await executerRequeteSql(lecture, `select name, "organizationId" from "Client" order by name`, B)) as Res;
    expect(r.error).toBeUndefined();
    expect(r.lignes).toEqual([{ name: "Client B", organizationId: B }]);
    const j = (await executerRequeteSql(lecture, `select c.name, l.title from "Client" c cross join "Lead" l`, B)) as Res;
    expect(j.lignes).toEqual([{ name: "Client B", title: "Lead B" }]);
    const ra = (await executerRequeteSql(lecture, `select name from "Client" where "organizationId" = '${B}'`, A)) as Res;
    expect(ra.nombre).toBe(0);
  });
  it("refuse si une table scopée a RLS désactivé, puis repart quand RLS revient", async () => {
    await prismaPlateforme.$executeRawUnsafe(`ALTER TABLE "Lead" DISABLE ROW LEVEL SECURITY`);
    try {
      oublierVerificationRls();
      const r = (await executerRequeteSql(lecture, `select title from "Lead"`, B)) as Res;
      expect(r.error).toMatch(/Row Level Security inactif sur Lead/);
      expect(r.lignes).toBeUndefined();
    } finally {
      await prismaPlateforme.$executeRawUnsafe(`ALTER TABLE "Lead" ENABLE ROW LEVEL SECURITY`);
    }
    const ok = (await executerRequeteSql(lecture, `select title from "Lead"`, B)) as Res;
    expect(ok.lignes).toEqual([{ title: "Lead B" }]);
  });
  it("refuse si la connexion contourne RLS (rôle propriétaire / superutilisateur de la base jetable)", async () => {
    oublierVerificationRls();
    const r = (await executerRequeteSql(prismaPlateforme, `select name from "Client"`, B)) as Res;
    expect(r.error).toMatch(/contourne Row Level Security/);
    oublierVerificationRls();
  });
  it("l'outil MCP : opératrice → mêmes résultats qu'avant (seulement ses lignes) ; autre organisation → refusé", async () => {
    const outil = MCP_TOOLS_BY_NAME.get("requete_sql")!;
    const orgOp = (await avecOrganisation("org_principale", () => outil.handler({ sql: `select "organizationId" from "Client"` }))) as Res;
    expect(orgOp.error).toBeUndefined();
    expect(orgOp.lignes!.length).toBeGreaterThanOrEqual(1);
    expect(orgOp.lignes!.every((l) => l.organizationId === "org_principale")).toBe(true);
    const b = (await avecOrganisation(B, () => outil.handler({ sql: `select name from "Client"` }))) as Res;
    expect(b).toEqual({ error: REFUS_ORGANISATION });
  });
});
