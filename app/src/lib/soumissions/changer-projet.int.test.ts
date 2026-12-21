import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * devis.changerProjet sur base JETABLE : une 2e soumission signée, ajoutée au plan du projet A, passe au projet B du
 * même client. Contenu signé intact, éléments du plan suivis, une ligne de chronologie dans chaque projet, revenus des
 * deux projets recalculés par lib/projects/revenu.ts. Refus : autre client, même projet, soumission du plan, facture
 * comptabilisée (rien ne change).
 */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { creerOrganisationTest, creerSoumission, optionPave, resultat, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { startProject } from "@/lib/projects/start";
import { ajouterSoumissionAuPlan, prefixeAjout } from "@/lib/projects/ajout-soumission";
import { revenuProjet } from "@/lib/projects/revenu";
import { changerProjetSoumission } from "./changer-projet";

const ORG = "org_test_changer_projet_soumission";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Changer projet test");
}, 60_000);
afterAll(async () => {
  await prisma.$disconnect();
});

const pave = () => resultat([optionPave(1, t.vendorId)]);

/** Client, projet A démarré par s1, s2 signée ajoutée au plan de A, projet B vide du même client. */
async function scenario(nom: string) {
  const client = await t.db.client.create({ data: { organizationId: ORG, name: nom } });
  const projetA = await t.db.project.create({ data: { organizationId: ORG, name: `${nom} A`, clientId: client.id, status: "PLANIFIE", responsableId: t.userId } });
  const projetB = await t.db.project.create({ data: { organizationId: ORG, name: `${nom} B`, clientId: client.id, status: "PLANIFIE", responsableId: t.userId } });
  const s1 = await creerSoumission(t, pave(), { projectId: projetA.id, clientId: client.id });
  expect(await startProject(s1.quoteId, { mode: "manuel" })).toMatchObject({ ok: true });
  const s2 = await creerSoumission(t, pave(), { projectId: projetA.id, clientId: client.id });
  expect(await ajouterSoumissionAuPlan(s2.quoteId)).toMatchObject({ ok: true, etat: "AJOUTE" });
  return { client, projetA, projetB, s1, s2 };
}

const gele = async (quoteId: string) => {
  const q = await t.db.quote.findUniqueOrThrow({ where: { id: quoteId }, include: { lignes: { orderBy: { ordre: "asc" } } } });
  const reste = { ...q, projectId: undefined, updatedAt: undefined };
  const contrat = await t.db.contratSigne.findUnique({ where: { quoteId } });
  return { reste: JSON.parse(JSON.stringify(reste)), contrat: JSON.parse(JSON.stringify(contrat)) };
};

describe("devis.changerProjet", () => {
  it("soumission signée ajoutée au plan : passe au projet B, contenu gelé intact, plan suivi, une Activity par projet", async () => {
    const { projetA, projetB, s1, s2 } = await scenario("Julie Fictif");
    const avant = await gele(s2.quoteId);
    const prefixe = prefixeAjout(s2.quoteId);
    const tachesAjout = await t.db.scheduleTask.count({ where: { projectId: projetA.id, sourceRef: { startsWith: prefixe } } });
    expect(tachesAjout).toBeGreaterThan(0);

    const r = await changerProjetSoumission(ORG, t.userId, s2.quoteId, projetB.id);
    expect(r).toMatchObject({ ok: true, ancienProjetId: projetA.id, projectId: projetB.id });

    // Seul projectId a changé : lignes, montants, signedAt, contrat, identifiant (lien de signature) identiques.
    expect((await t.db.quote.findUniqueOrThrow({ where: { id: s2.quoteId } })).projectId).toBe(projetB.id);
    expect(await gele(s2.quoteId)).toEqual(avant);
    // La soumission du plan reste dans A.
    expect((await t.db.quote.findUniqueOrThrow({ where: { id: s1.quoteId } })).projectId).toBe(projetA.id);

    // Éléments `ajout:<quoteId>:` suivis ; plus rien de s2 dans A.
    for (const table of ["scheduleTask", "shoppingItem", "todo"] as const) {
      const m = t.db[table] as unknown as { count: (a: unknown) => Promise<number> };
      expect(await m.count({ where: { projectId: projetA.id, sourceRef: { startsWith: prefixe } } }), table).toBe(0);
    }
    expect(await t.db.scheduleTask.count({ where: { projectId: projetB.id, sourceRef: { startsWith: prefixe } } })).toBe(tachesAjout);

    // Une ligne de chronologie dans chacun des deux projets.
    expect(await t.db.activity.count({ where: { projectId: projetB.id, contenu: { contains: s2.numero } } })).toBe(1);
    expect(await t.db.activity.count({ where: { projectId: projetA.id, contenu: { contains: `${s2.numero} déplacée` } } })).toBe(1);

    // Revenus : chaque projet a sa soumission signée (4 000 $ HT chacune).
    expect(await revenuProjet(projetA.id)).toMatchObject({ source: "soumission", montant: 4000, soumission: s1.numero });
    expect(await revenuProjet(projetB.id)).toMatchObject({ source: "soumission", montant: 4000, soumission: s2.numero });
  });

  it("refus : même projet, autre client, soumission du plan de démarrage — rien ne change", async () => {
    const { projetA, projetB, s1, s2 } = await scenario("Marc Gagnon");
    const autre = await t.db.client.create({ data: { organizationId: ORG, name: "Autre client" } });
    const projetAutre = await t.db.project.create({ data: { organizationId: ORG, name: "Projet d'un autre", clientId: autre.id, status: "PLANIFIE" } });

    expect(await changerProjetSoumission(ORG, t.userId, s2.quoteId, projetA.id)).toMatchObject({ ok: false, error: expect.stringMatching(/déjà dans le projet/) });
    expect(await changerProjetSoumission(ORG, t.userId, s2.quoteId, projetAutre.id)).toMatchObject({ ok: false, error: expect.stringMatching(/même client/) });
    expect(await changerProjetSoumission(ORG, t.userId, s1.quoteId, projetB.id)).toMatchObject({ ok: false, error: expect.stringMatching(/fusion de projets/) });
    expect(await t.db.quote.count({ where: { id: { in: [s1.quoteId, s2.quoteId] }, projectId: projetA.id } })).toBe(2);
    expect(await t.db.activity.count({ where: { projectId: { in: [projetB.id, projetAutre.id] } } })).toBe(0);
  });

  it("refus : facture de la soumission comptabilisée (décision 1) — rien ne change", async () => {
    const { client, projetA, projetB, s2 } = await scenario("Sophie Roy");
    const facture = await t.db.invoice.create({
      data: { organizationId: ORG, numero: `FAC-T-${Date.now().toString(36)}`, clientId: client.id, projectId: projetA.id, quoteId: s2.quoteId, statut: "ENVOYEE", sousTotal: new Prisma.Decimal(1000), total: new Prisma.Decimal(1149.75) },
    });
    await t.db.journalEntry.create({
      data: { organizationId: ORG, numero: `EJ-T-${Date.now().toString(36)}`, date: new Date(), description: `Facture ${facture.numero}`, sourceType: "FACTURE_CLIENT", sourceId: facture.id, statut: "COMPTABILISE" },
    });

    const r = await changerProjetSoumission(ORG, t.userId, s2.quoteId, projetB.id);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(facture.numero) });
    expect((await t.db.quote.findUniqueOrThrow({ where: { id: s2.quoteId } })).projectId).toBe(projetA.id);
    expect((await t.db.invoice.findUniqueOrThrow({ where: { id: facture.id } })).projectId).toBe(projetA.id);
    expect(await t.db.scheduleTask.count({ where: { projectId: projetB.id } })).toBe(0);
  });

  it("brouillon sans projet du même client : rattaché au projet", async () => {
    const { client, projetB } = await scenario("Luc Fictif");
    const brouillon = await t.db.quote.create({ data: { organizationId: ORG, numero: `SOU-T-B${Date.now().toString(36)}`, status: "BROUILLON", clientId: client.id } });
    expect(await changerProjetSoumission(ORG, t.userId, brouillon.id, projetB.id)).toMatchObject({ ok: true, ancienProjetId: null, projectId: projetB.id });
    expect((await t.db.quote.findUniqueOrThrow({ where: { id: brouillon.id } })).projectId).toBe(projetB.id);
  });
});
