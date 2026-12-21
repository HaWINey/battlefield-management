import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * L2B-06 — le chargé de projet retrouve les réglages rapides de la fiche sur SES projets, et seulement les siens
 * (base JETABLE).
 */
const ident = vi.hoisted(() => ({ id: "utilisateur-test-l2b06" }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: ident.id, role: "CHARGE_PROJET", name: "Chargé test" } }), authBrut: async () => null, signIn: vi.fn(), signOut: vi.fn(), handlers: {}, majSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("@/lib/acces/garde", async (orig) => ({ ...(await orig<typeof import("@/lib/acces/garde")>()), fonctionRefuseePourAction: async () => null }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { creerOrganisationTest, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { setProjetPriorite } from "./actions";

const ORG = "org_test_charge_projet_l2b06";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Chargé test");
  await prisma.user.upsert({ where: { id: ident.id }, update: {}, create: { id: ident.id, name: "Chargé test", email: "charge-l2b06@exemple.test", passwordHash: "x", role: "CHARGE_PROJET" } });
}, 60_000);
afterAll(async () => {
  await prisma.$disconnect();
});

async function projet(nom: string, responsableId: string | null) {
  const client = await t.db.client.create({ data: { organizationId: ORG, name: `Client ${nom}` } });
  return t.db.project.create({ data: { organizationId: ORG, name: nom, clientId: client.id, responsableId } });
}

describe("L2B-06 — chargé de projet", () => {
  it("change la priorité de SON projet", async () => {
    const p = await projet("Le sien", ident.id);
    expect(await setProjetPriorite(p.id, "HAUTE")).toEqual({ ok: true });
    expect((await t.db.project.findUnique({ where: { id: p.id } }))?.priorite).toBe("HAUTE");
  });

  it("refusé sur le projet d'un autre (rien ne change)", async () => {
    const p = await projet("Celui d'un autre", t.userId);
    const r = await setProjetPriorite(p.id, "CHAUD");
    expect(r.ok).toBe(false);
    expect((await t.db.project.findUnique({ where: { id: p.id } }))?.priorite).toBe("NORMALE");
  });
});
