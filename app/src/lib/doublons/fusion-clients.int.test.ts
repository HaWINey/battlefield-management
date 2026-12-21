import { afterAll, beforeAll, describe, expect, it as itVitest } from "vitest";

/**
 * L2B-08 — fusion de CLIENTS : les rappels du RDV de la fiche absorbée suivent la fiche gardée (base JETABLE).
 * Fichier à part de fusion.test.ts (réécrit par le lot 2a, fusion des leads).
 */
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { creerOrganisationTest, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { fusionnerClients } from "./fusion";

const ORG = "org_test_fusion_clients_l2b08";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Fusion clients test");
}, 60_000);
afterAll(async () => {
  await prisma.$disconnect();
});

describe("L2B-08 — fusion de clients et rappels de RDV", () => {
  it("client absorbé avec un RDV : ses rappels sont annulés et replanifiés sur la fiche gardée", async () => {
    const rdv = new Date(Date.now() + 5 * 86_400_000);
    const garde = await t.db.client.create({ data: { organizationId: ORG, name: "Julie Tremblay" } });
    const absorbe = await t.db.client.create({ data: { organizationId: ORG, name: "Julie Tremblay (doublon)", rdvAt: rdv } });
    const ancien = await t.db.scheduledJob.create({
      data: { organizationId: ORG, type: "RAPPEL_RDV_CLIENT", runAt: new Date(rdv.getTime() - 24 * 3_600_000), status: "PENDING", payload: { clientId: absorbe.id, prevuA: rdv.toISOString(), step: "24h" } },
    });

    const r = await fusionnerClients(garde.id, absorbe.id);
    expect(r.ok).toBe(true);

    expect((await t.db.scheduledJob.findUnique({ where: { id: ancien.id } }))?.status).toBe("CANCELLED");
    expect((await t.db.client.findUnique({ where: { id: garde.id } }))?.rdvAt?.getTime()).toBe(rdv.getTime());
    const nouveaux = await t.db.scheduledJob.findMany({ where: { type: "RAPPEL_RDV_CLIENT", status: "PENDING", payload: { path: ["clientId"], equals: garde.id } } });
    expect(nouveaux.length).toBeGreaterThan(0);
    expect(nouveaux.every((j) => (j.payload as { prevuA?: string }).prevuA === rdv.toISOString())).toBe(true);
  });
});
