/**
 * L4-06 — boîte « À répondre » sur une base JETABLE (scripts/tests-integration.sh) : la requête SQL tourne pour chaque
 * vue et chaque canal, un fil dont le dernier message est entrant est dans la boîte, « traité » l'en sort, un nouveau
 * message entrant l'y remet, un lead archivé n'y est jamais.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { compterARepondre, lireBoite, marquerFilTraite } from "./boite";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
const dansOrg = <T,>(f: () => Promise<T>) => avecOrganisation(ORG, f);

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prismaPlateforme.organization.upsert({ where: { id: ORG }, update: {}, create: { id: ORG, nom: "Exemple (test)", estOperateur: true } });
}, 120_000);

afterAll(() => prisma.$disconnect());

describe("L4-06 — boîte À répondre (base réelle)", () => {
  it("chaque vue et chaque canal : la requête tourne", async () => {
    for (const vue of ["a-repondre", "tous", "ia", "fermes"] as const) {
      for (const canal of ["tous", "texto", "courriel"] as const) {
        const r = await dansOrg(() => lireBoite({ vue, canal, limite: 50 }));
        expect(Array.isArray(r.fils), `${vue} / ${canal}`).toBe(true);
        expect(typeof r.total).toBe("number");
      }
    }
    expect(typeof (await dansOrg(() => compterARepondre()))).toBe("number");
  });

  it("entrant → dans la boîte ; traité → sorti ; nouvel entrant → revenu ; archivé → jamais", async () => {
    const lead = await db.lead.create({ data: { organizationId: ORG, title: "Lead boîte L4-06", phone: "+14185550606" } });
    const archive = await db.lead.create({ data: { organizationId: ORG, title: "Lead archivé L4-06", archivedAt: new Date() } });
    const il = (min: number) => new Date(Date.now() - min * 60_000);
    await db.leadMessage.create({ data: { organizationId: ORG, leadId: lead.id, channel: "SMS", direction: "INBOUND", body: "Bonjour", createdAt: il(10) } });
    await db.leadMessage.create({ data: { organizationId: ORG, leadId: archive.id, channel: "SMS", direction: "INBOUND", body: "Bonjour", createdAt: il(10) } });

    const ids = async () => (await dansOrg(() => lireBoite({ vue: "a-repondre", canal: "tous", limite: 500 }))).fils.map((f) => f.leadId);
    const avant = await dansOrg(() => compterARepondre());
    expect(await ids()).toContain(lead.id);
    expect(await ids()).not.toContain(archive.id);

    expect((await dansOrg(() => marquerFilTraite(lead.id, null))).ok).toBe(true);
    expect(await ids()).not.toContain(lead.id);
    expect(await dansOrg(() => compterARepondre())).toBe(avant - 1);

    await db.leadMessage.create({ data: { organizationId: ORG, leadId: lead.id, channel: "SMS", direction: "INBOUND", body: "Encore moi", createdAt: new Date(Date.now() + 1000) } });
    expect(await ids()).toContain(lead.id);

    // Dernier message sortant → plus à répondre.
    await db.leadMessage.create({ data: { organizationId: ORG, leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: "On vous rappelle", createdAt: new Date(Date.now() + 2000) } });
    expect(await ids()).not.toContain(lead.id);
  });
});
