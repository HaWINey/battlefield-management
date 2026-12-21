/**
 * L2B-17 — pointage corrigé après comptabilisation, sur une VRAIE base (jetable : scripts/tests-integration.sh).
 * Organisation à part : ses clôtures de période ne gênent pas les autres suites.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, Prisma } from "@prisma/client";
import { CHART_ACCOUNTS } from "./chart";
import { postLaborTx } from "./documents";
import { PostingError } from "./posting";
import { annulerMainOeuvreTx } from "./main-oeuvre-annulation";
import { prismaPourOrg } from "@/lib/organisation/contexte";

const ORG = `org_test_mo_${Date.now().toString(36)}`;
const brut = new PrismaClient();
const db = prismaPourOrg(brut, ORG);
let compte5050 = "";
let employeId = "";
let projetA = "";
let projetB = "";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await brut.organization.create({ data: { id: ORG, nom: "Main-d'œuvre test" } });
  for (const a of CHART_ACCOUNTS) {
    const r = await db.account.create({
      data: { organizationId: ORG, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true },
    });
    if (a.numero === "5050") compte5050 = r.id;
  }
  const emp = await db.resource.create({ data: { organizationId: ORG, nom: "Maxime Ouvrier", type: "EMPLOYE", coutHoraire: new Prisma.Decimal(40) } });
  employeId = emp.id;
  const client = await db.client.create({ data: { organizationId: ORG, name: "Cliente" } });
  projetA = (await db.project.create({ data: { organizationId: ORG, name: "Projet A", clientId: client.id } })).id;
  projetB = (await db.project.create({ data: { organizationId: ORG, name: "Projet B", clientId: client.id } })).id;
});
afterAll(() => brut.$disconnect());

/** Coût de M.O. (débits − crédits du 5050) d'un projet, toutes écritures comptabilisées. */
async function moDuProjet(projectId: string): Promise<number> {
  const s = await db.journalLine.aggregate({ where: { accountId: compte5050, projectId, journalEntry: { statut: "COMPTABILISE" } }, _sum: { debit: true, credit: true } });
  return Number(s._sum.debit ?? 0) - Number(s._sum.credit ?? 0);
}

async function pointage(projectId: string, debutIso: string, heures: number) {
  const ci = new Date(debutIso);
  return db.timeClockEntry.create({
    data: { organizationId: ORG, resourceId: employeId, projectId, clockIn: ci, clockOut: new Date(ci.getTime() + heures * 3_600_000), heuresTravaillees: new Prisma.Decimal(heures), approved: true, method: "MANUAL" },
  });
}

describe("annulerMainOeuvreTx (L2B-17)", () => {
  it("10 h sur A comptabilisées, corrigées à 6 h sur B → GL : A = 0, B = 6 h × 40 $", async () => {
    const e = await pointage(projetA, "2027-03-10T11:00:00Z", 10);
    await brut.$transaction((tx) => postLaborTx(tx, e.id, { organizationId: ORG }));
    expect(await moDuProjet(projetA)).toBe(400);

    // Même enchaînement que timeclock.updateEntry : pointage modifié, contrepassation, nouvelle écriture.
    await brut.$transaction(async (tx) => {
      await prismaPourOrg(tx as unknown as PrismaClient, ORG).timeClockEntry.update({ where: { id: e.id }, data: { projectId: projetB, heuresTravaillees: new Prisma.Decimal(6) } });
      const r = await annulerMainOeuvreTx(tx, e.id, { organizationId: ORG });
      expect(r.annulee).toBe(true);
      await postLaborTx(tx, e.id, { organizationId: ORG });
    });
    expect(await moDuProjet(projetA)).toBe(0);
    expect(await moDuProjet(projetB)).toBe(240);

    const ecritures = await db.journalEntry.findMany({ where: { sourceId: e.id }, orderBy: { numero: "asc" } });
    expect(ecritures.map((x) => x.sourceType)).toEqual(["MAIN_OEUVRE", "CONTREPASSATION", "MAIN_OEUVRE"]);
    // La contrepassation est datée du jour de l'écriture d'origine (le coût quitte le bon mois).
    expect(ecritures[1].date.toISOString()).toBe(ecritures[0].date.toISOString());
  });

  it("pointage jamais comptabilisé (ou déjà contrepassé) : rien à faire", async () => {
    const e = await pointage(projetA, "2027-03-11T11:00:00Z", 8);
    expect(await brut.$transaction((tx) => annulerMainOeuvreTx(tx, e.id, { organizationId: ORG }))).toEqual({ annulee: false });
    await brut.$transaction((tx) => postLaborTx(tx, e.id, { organizationId: ORG }));
    expect((await brut.$transaction((tx) => annulerMainOeuvreTx(tx, e.id, { organizationId: ORG }))).annulee).toBe(true);
    expect(await brut.$transaction((tx) => annulerMainOeuvreTx(tx, e.id, { organizationId: ORG }))).toEqual({ annulee: false });
  });

  it("période fermée : refus clair, rien n'est écrit", async () => {
    const e = await pointage(projetA, "2027-04-05T11:00:00Z", 5);
    await brut.$transaction((tx) => postLaborTx(tx, e.id, { organizationId: ORG }));
    await db.periodClosing.create({ data: { organizationId: ORG, dateCloture: new Date("2027-04-30T23:59:59.999Z") } });
    const avant = await db.journalEntry.count({ where: { sourceId: e.id } });
    const err = await brut.$transaction((tx) => annulerMainOeuvreTx(tx, e.id, { organizationId: ORG })).catch((x) => x);
    expect(err).toBeInstanceOf(PostingError);
    expect((err as Error).message).toMatch(/fermée/);
    expect(await db.journalEntry.count({ where: { sourceId: e.id } })).toBe(avant);
  });
});
