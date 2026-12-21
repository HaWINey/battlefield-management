/**
 * Client de l'application et RLS (rôle crm_app) — base JETABLE (scripts/tests-integration.sh ; RLS_APP=1 pour le rôle crm_app).
 * Sans RLS_APP, les mêmes appels doivent marcher en rôle propriétaire (comportement d'avant).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma, prismaPlateforme, sqlOrg, organisationDesArguments, chargeDesRelations } from "@/lib/prisma";
import { prismaPourOrg, avecOrganisation } from "@/lib/organisation/contexte";

const RLS = !!process.env.DATABASE_URL_APP;
const A = "org_principale";
const B = `org_rls_${Date.now()}`;
const dbA = prismaPourOrg(prisma, A);
const dbB = prismaPourOrg(prisma, B);
let clientA = "";
let userId = "";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  await prismaPlateforme.organization.upsert({ where: { id: A }, update: {}, create: { id: A, nom: "Exemple (test)", estOperateur: true } });
  await prismaPlateforme.organization.create({ data: { id: B, nom: `B RLS ${B}` } });
  clientA = (await dbA.client.create({ data: { organizationId: A, name: "Client RLS A" } })).id;
  await dbB.client.create({ data: { organizationId: B, name: "Client RLS B" } });
  userId = (await prisma.user.create({ data: { email: `rls-${B}@test.local`, name: "RLS", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: A, role: "ADMIN" }, { organizationId: B, role: "ADMIN" }] } } })).id;
});

afterAll(async () => {
  await prismaPlateforme.user.deleteMany({ where: { id: userId } });
  await prismaPlateforme.organization.deleteMany({ where: { id: B } });
  await prisma.$disconnect();
  await prismaPlateforme.$disconnect();
});

describe("fonctions pures", () => {
  it("organisationDesArguments", () => {
    expect(organisationDesArguments({ where: { organizationId: "o1", id: "x" } })).toBe("o1");
    expect(organisationDesArguments({ data: { organizationId: "o2" } })).toBe("o2");
    expect(organisationDesArguments({ data: [{ organizationId: "o3" }] })).toBe("o3");
    expect(organisationDesArguments({ where: { id: "x" }, create: { organizationId: "o4" } })).toBe("o4");
    expect(organisationDesArguments({ where: { organizationId: { in: ["a"] } } })).toBeNull();
  });
  it("chargeDesRelations", () => {
    expect(chargeDesRelations({ include: { leads: true } })).toBe(true);
    expect(chargeDesRelations({ select: { id: true, _count: { select: { leads: true } } } })).toBe(true);
    expect(chargeDesRelations({ select: { id: true, name: true } })).toBe(false);
    expect(chargeDesRelations({ where: { id: "x" } })).toBe(false);
  });
});

describe("client de l'application", () => {
  it("modèle scopé : chaque organisation ne voit que ses lignes", async () => {
    expect((await dbA.client.findMany({ where: { name: { startsWith: "Client RLS" } } })).map((c) => c.name)).toEqual(["Client RLS A"]);
    expect((await dbB.client.findMany({ where: { name: { startsWith: "Client RLS" } } })).map((c) => c.name)).toEqual(["Client RLS B"]);
  });

  it("modèle de plateforme avec relation d'organisation (_count) : organisation active", async () => {
    const u = await avecOrganisation(B, () => prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, _count: { select: { memberships: true } } } }));
    expect(u.id).toBe(userId);
  });

  it("Membership : toutes les appartenances d'un utilisateur, toutes organisations (table de plateforme)", async () => {
    const ms = await avecOrganisation(A, () => prisma.membership.findMany({ where: { userId }, select: { organizationId: true } }));
    expect(ms.map((m) => m.organizationId).sort()).toEqual([A, B].sort());
  });

  it("SQL brut : sqlOrg ne voit que son organisation ; sans organisation → erreur pour crm_app", async () => {
    const [{ n }] = await sqlOrg(B).$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Client" WHERE name LIKE 'Client RLS%'`;
    expect(n).toBe(RLS ? 1 : 2);
    const sansOrg = prisma.$queryRaw`SELECT count(*) FROM "Client"`;
    if (RLS) await expect(sansOrg).rejects.toThrow(/app\.org_id non posé/);
    else await expect(sansOrg).resolves.toBeTruthy();
  });

  it("prismaPlateforme voit toutes les organisations (rôle propriétaire)", async () => {
    const [{ n }] = await prismaPlateforme.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Client" WHERE name LIKE 'Client RLS%'`;
    expect(n).toBe(2);
  });

  it("transaction interactive d'un client enveloppé : SQL brut et modèles dans son organisation", async () => {
    const r = await dbB.$transaction(async (tx) => {
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Client" WHERE name LIKE 'Client RLS%'`;
      const c = await tx.client.findMany({ where: { name: { startsWith: "Client RLS" } }, select: { name: true } });
      return { n, c };
    });
    expect(r.c).toEqual([{ name: "Client RLS B" }]);
    expect(r.n).toBe(RLS ? 1 : 2);
  });

  it("transaction interactive qui change d'organisation : la garde repose app.org_id", async () => {
    const noms = await avecOrganisation(A, () => prisma.$transaction(async (tx) => {
      const a = await prismaPourOrg(tx as never, A).client.findFirst({ where: { name: "Client RLS A" } });
      const b = await prismaPourOrg(tx as never, B).client.findFirst({ where: { name: "Client RLS B" } });
      return [a?.name, b?.name];
    }));
    expect(noms).toEqual(["Client RLS A", "Client RLS B"]);
  });

  it("transaction en lot sur le client global avec des requêtes d'un client enveloppé", async () => {
    const [n1, n2] = await avecOrganisation(B, () => prisma.$transaction([
      dbB.client.count({ where: { name: { startsWith: "Client RLS" } } }),
      dbB.client.count({ where: { name: "Client RLS B" } }),
    ]));
    expect([n1, n2]).toEqual([1, 1]);
  });

  it("transaction en lot : une requête d'une autre organisation est refusée", async () => {
    await expect(avecOrganisation(B, () => prisma.$transaction([dbA.client.count({})]))).rejects.toThrow(/autre organisation/);
  });

  it("codes d'erreur Prisma conservés (P2025 introuvable, P2002 doublon)", async () => {
    const introuvable = await dbB.client.update({ where: { id: clientA }, data: { name: "x" } }).catch((e) => e);
    expect(introuvable).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((introuvable as Prisma.PrismaClientKnownRequestError).code).toBe("P2025");
    const s1 = await dbB.appSetting.create({ data: { organizationId: B, key: "rls:doublon", value: "1" } });
    const doublon = await dbB.appSetting.create({ data: { organizationId: B, key: "rls:doublon", value: "2" } }).catch((e) => e);
    expect((doublon as Prisma.PrismaClientKnownRequestError).code).toBe("P2002");
    await dbB.appSetting.delete({ where: { organizationId_key: { organizationId: B, key: s1.key } } });
  });

  it("une ligne de A reste invisible et intouchable depuis B, même par SQL brut", async () => {
    expect(await dbB.client.findFirst({ where: { id: clientA } })).toBeNull();
    const n = await sqlOrg(B).$executeRaw`UPDATE "Client" SET name = 'pirate' WHERE id = ${clientA}`;
    expect(n).toBe(RLS ? 0 : 1);
    if (!RLS) await dbA.client.update({ where: { id: clientA }, data: { name: "Client RLS A" } });
    expect((await dbA.client.findFirstOrThrow({ where: { id: clientA } })).name).toBe("Client RLS A");
  });
});
