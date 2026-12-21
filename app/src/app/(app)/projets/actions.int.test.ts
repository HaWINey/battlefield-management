import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * L1-07 — suppression d'un projet depuis sa fiche (ou par Claude) : mêmes garde-fous que la liste, sur base JETABLE.
 * Projet avec une facture ou une soumission signée → refus (archiver) ; projet vide → supprimé.
 */
const ident = vi.hoisted(() => ({ id: "utilisateur-test-l107" }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: ident.id, role: "ADMIN", name: "Bureau test" } }), authBrut: async () => null, signIn: vi.fn(), signOut: vi.fn(), handlers: {}, majSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
// Accès de l'organisation de test : la fonction « projets » est réputée incluse (ce n'est pas ce qu'on teste ici).
vi.mock("@/lib/acces/garde", async (orig) => ({ ...(await orig<typeof import("@/lib/acces/garde")>()), fonctionRefuseePourAction: async () => null }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { startProject } from "@/lib/projects/start";
import { creerOrganisationTest, creerSoumission, optionPave, resultat, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { deleteProject } from "./actions";

const ORG = "org_test_suppression_projet";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Suppression test");
  await prisma.user.upsert({ where: { id: ident.id }, update: {}, create: { id: ident.id, name: "Bureau test", email: "bureau-l107@exemple.test", passwordHash: "x", role: "ADMIN" } });
}, 60_000);
afterAll(async () => {
  await prisma.$disconnect();
});

async function projetVide(nom: string) {
  const client = await t.db.client.create({ data: { organizationId: ORG, name: `Client ${nom}` } });
  const p = await t.db.project.create({ data: { organizationId: ORG, name: nom, clientId: client.id } });
  return { clientId: client.id, projectId: p.id };
}

describe("L1-07 — suppression d'un projet", () => {
  it("projet vide : supprimé", async () => {
    const { projectId } = await projetVide("Vide");
    expect(await deleteProject(projectId)).toEqual({ ok: true });
    expect(await t.db.project.count({ where: { id: projectId } })).toBe(0);
  });

  it("projet avec une facture : refusé, rien n'est supprimé", async () => {
    const { clientId, projectId } = await projetVide("Facturé");
    await t.db.invoice.create({ data: { organizationId: ORG, numero: `FAC-T-L107-${Date.now()}`, clientId, projectId } });
    const r = await deleteProject(projectId);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/factures clients.*archive/);
    expect(await t.db.project.count({ where: { id: projectId } })).toBe(1);
  });

  it("projet né d'une soumission signée : refusé (archiver à la place)", async () => {
    const q = await creerSoumission(t, resultat([optionPave(1, t.vendorId)]));
    const s = await startProject(q.quoteId, { mode: "auto" });
    if (!s.ok || s.etat !== "GENERE") throw new Error("plan non généré");
    const r = await deleteProject(s.projectId!);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/soumission signée/);
    expect(await t.db.project.count({ where: { id: s.projectId! } })).toBe(1);
  });
});
