import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/** Liste des projets sur base JETABLE : étape et alertes lues des vraies tables, garde de suppression, archivage. */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { etatsProjets } from "./tableau";
import { startProject } from "./start";
import { creerOrganisationTest, creerSoumission, optionPave, resultat, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_tableau_projets";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;

beforeAll(async () => { t = await creerOrganisationTest(ORG, "Tableau test"); }, 60_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("où en sont les projets", () => {
  it("projet tout juste signé : dépôt attendu, prochaine action datée, prix de vente de la soumission, PAS supprimable (L1-07)", async () => {
    const q = await creerSoumission(t, resultat([optionPave(1, t.vendorId)]));
    const r = await startProject(q.quoteId, { mode: "auto" });
    if (!r.ok || r.etat !== "GENERE") throw new Error("plan non généré");
    const e = (await etatsProjets([r.projectId!])).get(r.projectId!)!;
    expect(e.etape).toBe("DEPOT_ATTENDU");
    expect(e.libelle).toBe("Dépôt attendu");
    expect(e.avancee).toBe(0);
    expect(e.prochaine?.echeance).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(e).toMatchObject({ revenuHT: 4000, coutPrevu: null, supprimable: false });
    expect(e.raisonNonSupprimable).toMatch(/une soumission signée.*archive-le/);
  });

  it("L1-07 : projet sans historique supprimable ; un avenant signé l'empêche", async () => {
    const client = await t.db.client.create({ data: { organizationId: t.orgId, name: "Client sans historique" } });
    const p = await t.db.project.create({ data: { organizationId: t.orgId, name: "Projet vide", clientId: client.id } });
    expect((await etatsProjets([p.id])).get(p.id)!).toMatchObject({ supprimable: true, raisonNonSupprimable: null });
    await t.db.changeOrder.create({ data: { organizationId: t.orgId, projectId: p.id, numero: "AV-T-1", description: "Ajout", signedAt: new Date() } });
    const e = (await etatsProjets([p.id])).get(p.id)!;
    expect(e.supprimable).toBe(false);
    expect(e.raisonNonSupprimable).toMatch(/un avenant signé/);
  });

  it("dépôt reçu, date confirmée, achat en retard, tâche avancée : étape, alertes, archivage et coût prévu suivent", async () => {
    const q = await creerSoumission(t, resultat([optionPave(1, t.vendorId)]), { dateDebutProposee: "2030-06-03" });
    const r = await startProject(q.quoteId, { mode: "auto" });
    if (!r.ok || r.etat !== "GENERE") throw new Error("plan non généré");
    const id = r.projectId!;
    await t.db.projectStart.update({ where: { projectId: id }, data: { acompteRecuLe: new Date() } });
    await t.db.shoppingItem.updateMany({ where: { projectId: id }, data: { dateCommandeAuPlusTard: new Date("2020-01-06T00:00:00Z") } });
    let e = (await etatsProjets([id])).get(id)!;
    expect(e.etape).toBe("MATERIEL_A_COMMANDER");
    expect(e.alertes.some((a) => /achat/.test(a))).toBe(true);
    expect(e.prochaine).toMatchObject({ urgent: true });
    // En chantier : la moitié des heures faites.
    await t.db.project.update({ where: { id }, data: { status: "EN_COURS" } });
    await t.db.scheduleTask.updateMany({ where: { projectId: id, isMilestone: false }, data: { progression: 50 } });
    e = (await etatsProjets([id])).get(id)!;
    expect(e).toMatchObject({ etape: "EN_CHANTIER", avancee: 50 });
    // Terminé sans facture : à facturer.
    await t.db.project.update({ where: { id }, data: { status: "TERMINE" } });
    expect((await etatsProjets([id])).get(id)!).toMatchObject({ etape: "A_FACTURER", avancee: 100, alertes: [] });
    // Archivage : une simple date, rien d'autre ne bouge.
    await t.db.project.update({ where: { id }, data: { archivedAt: new Date() } });
    expect(await t.db.scheduleTask.count({ where: { projectId: id } })).toBeGreaterThan(0);
    // Budget interne : le coût prévu apparaît, avec la marge sur le prix de vente.
    await t.db.budgetItem.create({ data: { organizationId: t.orgId, projectId: id, poste: "MATERIAUX", montantBudgete: new Prisma.Decimal(1000) } });
    await t.db.project.update({ where: { id }, data: { budget: new Prisma.Decimal(1000) } });
    expect((await etatsProjets([id])).get(id)!).toMatchObject({ coutPrevu: 1000, margePrevue: 3000 });
  });
});
