import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Verrouillage à l'envoi (2026-11-25) et annulation d'un brouillon (base jetable) : une estimation dont la soumission est
 * un BROUILLON reste modifiable (CALCULE) et ne se régénère pas en doublon ; elle se verrouille quand la soumission est
 * envoyée ; annuler un brouillon détache l'estimation sans toucher au lead.
 */
const orgActive = vi.hoisted(() => ({ id: "org_principale" }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => orgActive.id }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { verrouillerEstimationsDuDevis } from "./verrou";
import { annulerBrouillonDevis } from "@/lib/devis-annuler-brouillon";
import { genererSoumissionDepuisEstimation, regenererSoumissionBrouillon } from "./generer-soumission";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
const user = { id: "u-test", name: "Test" };
let leadId = "";

async function estimationAvecBrouillon(numero: string) {
  const quote = await db.quote.create({ data: { organizationId: ORG, numero, leadId, status: "BROUILLON" } });
  const e = await db.estimate.create({ data: { organizationId: ORG, titre: `Estimation ${numero}`, typeSoumission: "EXTERIEUR", leadId, quoteId: quote.id, statut: "CALCULE" } });
  return { quote, e };
}

beforeAll(async () => {
  leadId = (await db.lead.create({ data: { organizationId: ORG, title: "Lead verrou", stage: "SOUMISSION" } as never })).id;
});
afterAll(async () => {
  await db.estimate.deleteMany({ where: { leadId } });
  await db.quote.deleteMany({ where: { leadId } });
  await db.lead.deleteMany({ where: { id: leadId } });
});

describe("verrouillage de l'estimation", () => {
  it("BROUILLON : reste modifiable ; une 2e génération est refusée (régénérer à la place)", async () => {
    const { e } = await estimationAvecBrouillon("SOU-TEST-0001");
    expect((await db.estimate.findUniqueOrThrow({ where: { id: e.id } })).statut).toBe("CALCULE");
    const r = await genererSoumissionDepuisEstimation(user, e.id);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/régénérez/);
  });
  it("ENVOYE : l'estimation se verrouille et la régénération est refusée", async () => {
    const { quote, e } = await estimationAvecBrouillon("SOU-TEST-0002");
    await db.quote.update({ where: { id: quote.id }, data: { status: "ENVOYE" } });
    await verrouillerEstimationsDuDevis(quote.id);
    expect((await db.estimate.findUniqueOrThrow({ where: { id: e.id } })).statut).toBe("VERROUILLE");
    const r = await regenererSoumissionBrouillon(user, quote.id, {});
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/BROUILLON/);
  });
  it("ouverte par le client : régénération refusée", async () => {
    const { quote } = await estimationAvecBrouillon("SOU-TEST-0003");
    await db.vueSoumission.create({ data: { organizationId: ORG, quoteId: quote.id } as never });
    const r = await regenererSoumissionBrouillon(user, quote.id, {});
    expect(r.error).toMatch(/ouvert/);
  });
});

describe("annuler un brouillon", () => {
  it("EXPIRE + date d'annulation, estimation détachée, lead inchangé", async () => {
    const { quote, e } = await estimationAvecBrouillon("SOU-TEST-0004");
    const avant = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    const r = await annulerBrouillonDevis(user, quote.id);
    expect(r.ok).toBe(true);
    const q = await db.quote.findUniqueOrThrow({ where: { id: quote.id } });
    expect(q.status).toBe("EXPIRE");
    expect(q.brouillonAnnuleLe).not.toBeNull();
    expect((await db.estimate.findUniqueOrThrow({ where: { id: e.id } })).quoteId).toBeNull();
    const apres = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect([apres.stage, apres.engagementStatus]).toEqual([avant.stage, avant.engagementStatus]);
    expect((await annulerBrouillonDevis(user, quote.id)).ok).toBe(false);
  });
});
