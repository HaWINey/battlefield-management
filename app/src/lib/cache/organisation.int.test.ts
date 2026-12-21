import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg, avecOrganisation } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { enCacheParOrganisation, invaliderCacheOrganisation, moteurCachePourTests } from "./organisation";
import { moteurMemoire } from "./moteur-memoire.test.data";

/**
 * Cache serveur par organisation sur une VRAIE base (suite lancée en crm_app par RLS_APP=1 : chaque lecture passe par
 * la RLS). Deux entreprises, mêmes appels : chacune ne reçoit que ses lignes, même quand l'autre a rempli le cache juste
 * avant et même si l'appelant est « dans » l'autre organisation ; une modification + invalidation se voit tout de suite.
 */
const A = "org_test_cache_a";
const B = "org_test_cache_b";
const m = moteurMemoire();

// Donnée cachée lue comme le ferait une page : prismaOrg() (organisation du contexte), jamais d'organisation passée à la main.
const clientsCaches = enCacheParOrganisation(
  "clients-test",
  async () => {
    const { db } = await prismaOrg();
    return (await db.client.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((c) => c.name);
  },
  { revalidate: 600 },
);

beforeAll(async () => {
  moteurCachePourTests(m);
  for (const [id, nom] of [[A, "Entreprise cache A"], [B, "Entreprise cache B"]] as const) {
    await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
    await prismaPourOrg(prisma, id).client.create({ data: { organizationId: id, name: `Client secret de ${nom}` } });
  }
});

afterAll(async () => {
  moteurCachePourTests(null);
  for (const id of [A, B]) await prismaPourOrg(prisma, id).client.deleteMany({});
  await prisma.$disconnect();
});

describe("cache par organisation — base réelle, RLS", () => {
  it("A remplit le cache, B (appelée depuis le contexte de A) ne voit jamais les lignes de A", async () => {
    expect(await clientsCaches(A)).toEqual(["Client secret de Entreprise cache A"]);
    const vuParB = await avecOrganisation(A, () => clientsCaches(B));
    expect(vuParB).toEqual(["Client secret de Entreprise cache B"]);
    expect(vuParB.join()).not.toContain("cache A");
    expect(m.calculs()).toBe(2);
    // Relectures servies du cache : toujours la bonne entreprise.
    expect(await clientsCaches(B)).toEqual(["Client secret de Entreprise cache B"]);
    expect(await avecOrganisation(B, () => clientsCaches(A))).toEqual(["Client secret de Entreprise cache A"]);
    expect(m.calculs()).toBe(2);
  });

  it("une modification + invalidation de A se voit tout de suite pour A, sans toucher l'entrée de B", async () => {
    await prismaPourOrg(prisma, A).client.create({ data: { organizationId: A, name: "Client ajouté de A" } });
    // Sans invalidation, le cache rend encore l'ancienne liste (preuve que c'est bien le cache qui sert)…
    expect(await clientsCaches(A)).toHaveLength(1);
    invaliderCacheOrganisation(A, "clients-test");
    expect(await clientsCaches(A)).toEqual(["Client ajouté de A", "Client secret de Entreprise cache A"]);
    const avant = m.calculs();
    expect(await clientsCaches(B)).toEqual(["Client secret de Entreprise cache B"]);
    expect(m.calculs()).toBe(avant); // B toujours servie de SON entrée
  });
});
