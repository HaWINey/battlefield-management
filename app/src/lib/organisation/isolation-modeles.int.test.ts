/**
 * Étape 7 T7.11 — isolation EXHAUSTIVE par modèle, sur base JETABLE (scripts/tests-integration.sh).
 *
 * Jeu GÉNÉRÉ depuis le DMMF (jeu-isolation.ts) : une ligne de CHAQUE modèle de ORG_SCOPED_MODELS dans
 * A (= org_principale, organisation de la migration) et dans B (créée par creerOrganisation). Pour chaque modèle,
 * vu de B par prismaPourOrg : findMany / count / findFirst ne renvoient que B ; findUnique sur la clé de A
 * → null ; update / delete sur la clé de A → erreur, updateMany / deleteMany → 0, et la ligne de A reste
 * intacte. RLS (T7.8) : rôle de lecture non propriétaire (équivalent de mcp_readonly) sans app.org_id → 0
 * ligne, avec B → seulement B (la ligne de A invisible). Un nouveau modèle scopé est couvert sans rien
 * écrire ; s'il ne se fabrique pas, il doit être listé dans NON_FABRIQUES (sinon échec).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg, ORG_SCOPED_MODELS } from "./contexte";
import { creerOrganisation } from "./creation";
import { CHART_ACCOUNTS } from "@/lib/accounting/chart";
import { champsTexteLibres, delegueDe, fabriquerJeu, MARQUEUR_A, NON_FABRIQUES, restaurerExistantes, tableDe, type Jeu } from "./jeu-isolation";

const A = "org_principale";
let B = "";
let jeu: Jeu;
let lecture: PrismaClient;
const ROLE = "t711_lecture";
const MDP = "t711-lecture-test";
const suffixe = Date.now().toString(36);

type Delegue = Record<string, (a?: unknown) => Promise<unknown>>;
const delegue = (org: string, modele: string) => (prismaPourOrg(prisma, org) as unknown as Record<string, Delegue>)[delegueDe(modele)];

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  // Modèle de plan comptable (rempli par la migration depuis Exemple ; la base jetable était vide).
  if ((await prisma.accountTemplate.count()) === 0) {
    await prisma.accountTemplate.createMany({
      data: CHART_ACCOUNTS.map((a) => ({ numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true })),
      skipDuplicates: true,
    });
  }
  const uA = await prisma.user.create({ data: { email: `t711-a-${suffixe}@test.local`, name: `${MARQUEUR_A}-User`, passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: A, role: "ADMIN" }] } } });
  const uB = await prisma.user.create({ data: { email: `t711-b-${suffixe}@test.local`, name: "Propriétaire B", passwordHash: "x", role: "ADMIN" } });
  B = (await creerOrganisation({ nom: `Isolation T7.11 ${suffixe}`, proprietaireId: uB.id, par: { id: uB.id, name: "test" } })).organizationId;
  jeu = await fabriquerJeu(prisma, { A, B }, { [A]: uA.id, [B]: uB.id });

  await prismaPlateforme.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ROLE}') THEN CREATE ROLE ${ROLE}; END IF; END $$`);
  await prismaPlateforme.$executeRawUnsafe(`ALTER ROLE ${ROLE} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD '${MDP}'`);
  await prismaPlateforme.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${ROLE}`);
  await prismaPlateforme.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${ROLE}`);
  const url = new URL(process.env.DATABASE_URL!);
  url.username = ROLE;
  url.password = MDP;
  url.searchParams.set("connection_limit", "2");
  lecture = new PrismaClient({ datasourceUrl: url.toString() });
}, 120_000);

afterAll(async () => {
  if (jeu) {
    await restaurerExistantes(prisma, jeu).catch(() => undefined);
    // Lignes de A créées par le test : retirées (ordre inverse ; le journal immuable peut refuser — sans effet).
    for (const l of [...jeu.ordre].reverse()) if (l.org === A && !l.existante) await delegue(A, l.modele).deleteMany({ where: l.cle }).catch(() => undefined);
  }
  if (B) await prisma.organization.delete({ where: { id: B } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { email: { in: [`t711-a-${suffixe}@test.local`, `t711-b-${suffixe}@test.local`] } } });
  await lecture?.$disconnect();
  await prisma.$disconnect();
});

const modeles = (ORG_SCOPED_MODELS as readonly string[]).filter((m) => !(m in NON_FABRIQUES));

describe("T7.11 — jeu d'isolation généré (DMMF)", () => {
  it("chaque modèle scopé est fabriqué dans A ET dans B, ou listé dans NON_FABRIQUES avec une raison", () => {
    expect(jeu.echecs).toEqual([]);
    const manquants = (ORG_SCOPED_MODELS as readonly string[]).filter((m) => !(m in NON_FABRIQUES) && !(jeu.A.has(m) && jeu.B.has(m)));
    expect(manquants).toEqual([]);
    for (const [m, raison] of Object.entries(NON_FABRIQUES)) {
      expect((ORG_SCOPED_MODELS as readonly string[]).includes(m)).toBe(true);
      expect(raison.length).toBeGreaterThan(10);
    }
  });
  it("chaque ligne est dans la bonne organisation, et les deux lignes d'un modèle sont distinctes", () => {
    for (const m of modeles) {
      expect(jeu.A.get(m)!.ligne.organizationId, m).toBe(A);
      expect(jeu.B.get(m)!.ligne.organizationId, m).toBe(B);
      expect(JSON.stringify(jeu.A.get(m)!.cle), m).not.toBe(JSON.stringify(jeu.B.get(m)!.cle));
    }
  });
});

describe.each(modeles.map((m) => [m]))("T7.11 — %s vu de B", (modele) => {
  it("findMany / count / findFirst : seulement B (la ligne de B présente, celle de A absente)", async () => {
    const a = jeu.A.get(modele)!;
    const b = jeu.B.get(modele)!;
    const d = delegue(B, modele);
    const tout = (await d.findMany({})) as Record<string, unknown>[];
    expect(tout.length).toBeGreaterThan(0);
    expect(tout.filter((l) => l.organizationId !== B)).toEqual([]);
    expect(await d.count({ where: b.cle })).toBe(1);
    expect(await d.count({ where: a.cle })).toBe(0);
    expect(await d.findFirst({ where: a.cle })).toBeNull();
    // Le marqueur de A n'apparaît dans aucune ligne vue de B.
    expect(JSON.stringify(tout, (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(MARQUEUR_A);
  });
  it("findUnique sur la clé de A → null (et la ligne de A existe bien, vue de A)", async () => {
    const a = jeu.A.get(modele)!;
    expect(await delegue(B, modele).findUnique({ where: a.unique })).toBeNull();
    expect(await delegue(A, modele).findUnique({ where: a.unique })).not.toBeNull();
  });
  it("update / delete sur la clé de A → erreur ; updateMany / deleteMany → 0 ; la ligne de A est intacte", async () => {
    const a = jeu.A.get(modele)!;
    const d = delegue(B, modele);
    const champ = champsTexteLibres(modele)[0];
    const data = champ ? { [champ]: "pirate-T7.11" } : {};
    await expect(d.update({ where: a.unique, data })).rejects.toThrow();
    await expect(d.delete({ where: a.unique })).rejects.toThrow();
    expect(await d.updateMany({ where: a.cle, data })).toEqual({ count: 0 });
    expect(await d.deleteMany({ where: a.cle })).toEqual({ count: 0 });
    const apres = (await delegue(A, modele).findUnique({ where: a.unique })) as Record<string, unknown> | null;
    expect(apres).not.toBeNull();
    if (champ) expect(apres![champ]).toBe(a.ligne[champ]);
  });
  it("RLS : rôle de lecture non propriétaire — sans app.org_id 0 ligne, avec B seulement B (ligne de A invisible)", async () => {
    const t = tableDe(modele);
    const a = jeu.A.get(modele)!;
    const filtreA = Object.keys(a.cle).map((c, i) => `"${c}" = $${i + 1}`).join(" AND ");
    const r = await lecture.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const sans = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM public."${t}"`);
      await tx.$queryRaw`SELECT set_config('app.org_id', ${B}, true)`;
      const autres = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM public."${t}" WHERE "organizationId" IS DISTINCT FROM $1`, B);
      const avecB = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM public."${t}"`);
      const ligneA = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM public."${t}" WHERE ${filtreA}`, ...Object.values(a.cle));
      return { sans: sans[0].n, autres: autres[0].n, avecB: avecB[0].n, ligneA: ligneA[0].n };
    });
    expect(r).toEqual({ sans: 0n, autres: 0n, avecB: expect.any(BigInt), ligneA: 0n });
    expect(r.avecB).toBeGreaterThan(0n);
  });
});
