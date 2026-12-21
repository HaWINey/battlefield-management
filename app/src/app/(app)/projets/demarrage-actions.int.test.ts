import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * L2B-07 — numéros de bons de commande : plus grand BC- de l'organisation + 1, sous verrou (base JETABLE seulement).
 * Deux créations simultanées → deux numéros différents ; unicité (organizationId, numero) en base (L2B-49).
 */
const ident = vi.hoisted(() => ({ id: "utilisateur-test-l207" }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: ident.id, role: "ADMIN", name: "Bureau test" } }), authBrut: async () => null, signIn: vi.fn(), signOut: vi.fn(), handlers: {}, majSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("@/lib/acces/garde", async (orig) => ({ ...(await orig<typeof import("@/lib/acces/garde")>()), fonctionRefuseePourAction: async () => null }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { creerOrganisationTest, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { creerBonCommande } from "./demarrage-actions";

const ORG = "org_test_numeros_bc";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Bons de commande test");
  await prisma.user.upsert({ where: { id: ident.id }, update: {}, create: { id: ident.id, name: "Bureau test", email: "bureau-l207@exemple.test", passwordHash: "x", role: "ADMIN" } });
}, 60_000);
afterAll(async () => {
  await prisma.$disconnect();
});

async function article(projectId: string, description: string) {
  const a = await t.db.shoppingItem.create({
    data: { organizationId: ORG, projectId, origine: "MANUEL", description, quantite: new Prisma.Decimal(1), unite: "u", modeApprovisionnement: "LIVRAISON", statut: "A_ACHETER", vendorId: t.vendorId },
  });
  return a.id;
}

describe("L2B-07 — numéros de bons de commande", () => {
  it("deux créations simultanées : numéros différents, à la suite du plus grand existant", async () => {
    const client = await t.db.client.create({ data: { organizationId: ORG, name: "Client BC" } });
    const p = await t.db.project.create({ data: { organizationId: ORG, name: "Projet BC", clientId: client.id } });
    // Un bon existant BC-0007 (un trou ou une suppression laisse le compte en retard : l'ancien calcul redonnait BC-0001).
    await t.db.purchaseOrder.create({ data: { organizationId: ORG, projectId: p.id, fournisseur: "Ancien", numero: "BC-0007" } });
    const [a, b] = await Promise.all([article(p.id, "Pierre A"), article(p.id, "Pierre B")]);

    const [r1, r2] = await Promise.all([creerBonCommande([a]), creerBonCommande([b])]);
    expect(r1.ok && r2.ok).toBe(true);
    const numeros = (await t.db.purchaseOrder.findMany({ where: { projectId: p.id }, select: { numero: true } })).map((x) => x.numero).sort();
    expect(numeros).toEqual(["BC-0007", "BC-0008", "BC-0009"]);
  });

  it("la base refuse deux bons du même numéro dans l'organisation", async () => {
    const client = await t.db.client.create({ data: { organizationId: ORG, name: "Client BC 2" } });
    const p = await t.db.project.create({ data: { organizationId: ORG, name: "Projet BC 2", clientId: client.id } });
    await t.db.purchaseOrder.create({ data: { organizationId: ORG, projectId: p.id, fournisseur: "X", numero: "BC-0500" } });
    await expect(t.db.purchaseOrder.create({ data: { organizationId: ORG, projectId: p.id, fournisseur: "Y", numero: "BC-0500" } })).rejects.toMatchObject({ code: "P2002" });
  });
});
