import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/** Dupliquer un projet sur base JETABLE : ce qui est copié (tâches, dépendances, achats, équipement) et ce qui ne l'est jamais. */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { copierProjet } from "./dupliquer";
import { startProject, calendrierOrg } from "./start";
import { versJour } from "./calendrier";
import { creerOrganisationTest, creerSoumission, optionPave, resultat, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_dupliquer_projet";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let source: string;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Copie test");
  await avecOrganisation(ORG, async () => {
    const q = await creerSoumission(t, resultat([optionPave(1, t.vendorId)]), { dateDebutProposee: "2030-06-03" });
    const r = await startProject(q.quoteId, { mode: "auto" });
    if (!r.ok || r.etat !== "GENERE") throw new Error("plan non généré");
    source = r.projectId!;
    // Historique du projet source : avancée, achat commandé (bon de commande), équipement réservé, heures pointées, facture.
    await t.db.project.update({ where: { id: source }, data: { status: "EN_COURS", paye: true, payeAt: new Date() } });
    const taches = await t.db.scheduleTask.findMany({ where: { projectId: source }, orderBy: { dateDebut: "asc" } });
    await t.db.scheduleTask.update({ where: { id: taches[0].id }, data: { progression: 100, termineeLe: new Date(), quantiteRealisee: new Prisma.Decimal(3) } });
    await t.db.shoppingItem.updateMany({ where: { projectId: source }, data: { statut: "COMMANDE", purchaseOrderId: "po_x", commandeLe: new Date() } });
    await t.db.shoppingItem.create({ data: { organizationId: ORG, projectId: source, origine: "MANUEL", description: "Annulé", quantite: new Prisma.Decimal(1), unite: "u", modeApprovisionnement: "LIVRAISON", statut: "ANNULE" } });
    await t.db.projectEquipmentNeed.create({ data: { organizationId: ORG, projectId: source, origine: "MANUEL", description: "Mini-excavatrice", debut: new Date("2030-06-03T00:00:00Z"), fin: new Date("2030-06-04T00:00:00Z"), mode: "LOCATION", statut: "RESERVE" } });
    const res = await t.db.resource.create({ data: { organizationId: ORG, nom: "Employé", type: "EMPLOYE" } as never });
    await t.db.timeClockEntry.create({ data: { organizationId: ORG, resourceId: res.id, projectId: source, taskId: taches[0].id, clockIn: new Date(), heuresTravaillees: new Prisma.Decimal(8) } });
  });
}, 120_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("dupliquer un projet", () => {
  it("dates gardées : tâches remises à 0, dépendances, achats à acheter, équipement à réserver ; aucun historique", async () => {
    const r = await copierProjet(source, { userId: t.userId });
    if (!r.ok) throw new Error(r.error);
    const [src, copie] = await Promise.all([
      t.db.project.findUniqueOrThrow({ where: { id: source } }),
      t.db.project.findUniqueOrThrow({ where: { id: r.projectId } }),
    ]);
    expect(copie).toMatchObject({ name: `${src.name} (copie)`, clientId: src.clientId, status: "PLANIFIE", paye: false, payeAt: null, archivedAt: null, leadId: null });
    expect(copie.dateDebut?.toISOString()).toBe(src.dateDebut?.toISOString());
    expect(copie.dateFin?.toISOString()).toBe(src.dateFin?.toISOString());

    const [tSrc, tCopie] = await Promise.all([
      t.db.scheduleTask.findMany({ where: { projectId: source }, orderBy: { dateDebut: "asc" } }),
      t.db.scheduleTask.findMany({ where: { projectId: r.projectId }, orderBy: { dateDebut: "asc" } }),
    ]);
    expect(tCopie.length).toBe(tSrc.length);
    expect(r.taches).toBe(tSrc.length);
    expect(tCopie.map((x) => [x.nom, x.dateDebut.toISOString(), x.dateFin.toISOString()])).toEqual(tSrc.map((x) => [x.nom, x.dateDebut.toISOString(), x.dateFin.toISOString()]));
    expect(tCopie.every((x) => x.progression === 0 && x.termineeLe === null && x.quantiteRealisee === null && x.origine === "MANUEL")).toBe(true);

    const deps = await t.db.taskDependency.count({ where: { predecessorId: { in: tSrc.map((x) => x.id) } } });
    expect(deps).toBeGreaterThan(0);
    const depsCopie = await t.db.taskDependency.findMany({ where: { successor: { projectId: r.projectId } }, include: { predecessor: { select: { projectId: true } } } });
    expect(depsCopie.length).toBe(deps);
    expect(depsCopie.every((d) => d.predecessor.projectId === r.projectId)).toBe(true);

    const achats = await t.db.shoppingItem.findMany({ where: { projectId: r.projectId } });
    expect(achats.length).toBe(r.achats);
    expect(achats.length).toBeGreaterThan(0);
    expect(achats.every((a) => a.statut === "A_ACHETER" && a.purchaseOrderId === null && a.billId === null && a.expenseId === null && a.commandeLe === null)).toBe(true);
    expect(achats.some((a) => a.description === "Annulé")).toBe(false);
    const idsCopie = new Set(tCopie.map((x) => x.id));
    expect(achats.every((a) => a.scheduleTaskId === null || idsCopie.has(a.scheduleTaskId))).toBe(true);

    const equip = await t.db.projectEquipmentNeed.findMany({ where: { projectId: r.projectId } });
    expect(equip.map((e) => [e.description, e.statut])).toContainEqual(["Mini-excavatrice", "A_RESERVER"]);

    // Jamais : heures pointées, factures, dépenses, documents, plan de démarrage.
    expect(await t.db.timeClockEntry.count({ where: { projectId: r.projectId } })).toBe(0);
    expect(await t.db.invoice.count({ where: { projectId: r.projectId } })).toBe(0);
    expect(await t.db.expense.count({ where: { projectId: r.projectId } })).toBe(0);
    expect(await t.db.document.count({ where: { projectId: r.projectId } })).toBe(0);
    expect(await t.db.projectStart.findUnique({ where: { projectId: r.projectId } })).toBeNull();
    expect(await t.db.quote.count({ where: { projectId: r.projectId } })).toBe(0);
    // Le projet source n'a pas bougé.
    expect(await t.db.timeClockEntry.count({ where: { projectId: source } })).toBe(1);
    expect(await t.db.projectStart.findUnique({ where: { projectId: source } })).not.toBeNull();
  });

  it("date choisie : tout glisse en jours ouvrables, autre client, autre nom", async () => {
    const autre = await t.db.client.create({ data: { organizationId: ORG, name: "Autre client", type: "RESIDENTIEL", address: "2 rue Autre", city: "Lévis" } });
    const r = await copierProjet(source, { clientId: autre.id, dateDebut: "2031-03-03", nom: "Pavé Lévis" });
    if (!r.ok) throw new Error(r.error);
    expect(r.decalage).toBe(true);
    const copie = await t.db.project.findUniqueOrThrow({ where: { id: r.projectId } });
    expect(copie).toMatchObject({ name: "Pavé Lévis", clientId: autre.id, address: "2 rue Autre", city: "Lévis", lat: null, lng: null });
    expect(versJour(copie.dateDebut!)).toBe("2031-03-03");

    const { cal } = await calendrierOrg(t.db);
    const [tSrc, tCopie] = await Promise.all([
      t.db.scheduleTask.findMany({ where: { projectId: source }, orderBy: [{ dateDebut: "asc" }, { nom: "asc" }] }),
      t.db.scheduleTask.findMany({ where: { projectId: r.projectId }, orderBy: [{ dateDebut: "asc" }, { nom: "asc" }] }),
    ]);
    const src = await t.db.project.findUniqueOrThrow({ where: { id: source } });
    const o1 = cal.prochain(versJour(src.dateDebut!));
    for (let i = 0; i < tSrc.length; i++) {
      // Même écart en jours ouvrables depuis le début, même durée en jours ouvrables.
      expect(cal.ecart("2031-03-03", versJour(tCopie[i].dateDebut))).toBe(cal.ecart(o1, cal.prochain(versJour(tSrc[i].dateDebut))));
      expect(cal.compter(versJour(tCopie[i].dateDebut), versJour(tCopie[i].dateFin))).toBe(Math.max(1, cal.compter(versJour(tSrc[i].dateDebut), versJour(tSrc[i].dateFin))));
      expect(cal.ouvrable(versJour(tCopie[i].dateDebut))).toBe(true);
    }
    const equip = await t.db.projectEquipmentNeed.findFirstOrThrow({ where: { projectId: r.projectId } });
    expect(versJour(equip.debut)).toBe("2031-03-03");
  });

  it("refus : client ou date invalide", async () => {
    expect(await copierProjet(source, { clientId: "inexistant" })).toMatchObject({ ok: false, error: "Client introuvable." });
    expect(await copierProjet(source, { dateDebut: "03/03/2031" })).toMatchObject({ ok: false });
    expect(await copierProjet("inexistant")).toMatchObject({ ok: false, error: "Projet introuvable." });
  });
});
