import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * Fusion de deux projets d'un même client (lib/projects/fusion.ts), base JETABLE : deux soumissions signées du même
 * client ont ouvert deux projets (plans générés par startProject) ; le projet absorbé passe dans le gardé.
 */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { startProject } from "./start";
import { regenerateProjectPlan } from "./regenerer";
import { revenuProjet } from "./revenu";
import { lireBudgetProjet } from "./budget";
import { suiviCoutsProjet } from "./suivi-couts";
import { prefixeAjout } from "./ajout-soumission";
import { apercuFusion, fusionnerProjets } from "./fusion";
import { creerOrganisationTest, creerSoumission, optionPave, resultat, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_fusion_projets";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let n = 0;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Fusion projets test");
}, 60_000);
afterAll(async () => {
  await prisma.$disconnect();
});

const pave = () => resultat([optionPave(1, t.vendorId)]);

/** Deux soumissions signées du même client → deux projets démarrés (plan, dépôt, rappel de dépôt). */
async function deuxProjets() {
  const client = await t.db.client.create({ data: { organizationId: ORG, name: `Client fusion ${++n}` } });
  const s1 = await creerSoumission(t, pave(), { clientId: client.id });
  expect(await startProject(s1.quoteId, { mode: "auto" })).toMatchObject({ ok: true, etat: "GENERE" });
  const s2 = await creerSoumission(t, pave(), { clientId: client.id });
  expect(await startProject(s2.quoteId, { mode: "auto" })).toMatchObject({ ok: true, etat: "GENERE" });
  const g = (await t.db.quote.findUnique({ where: { id: s1.quoteId }, select: { projectId: true } }))!.projectId!;
  const a = (await t.db.quote.findUnique({ where: { id: s2.quoteId }, select: { projectId: true } }))!.projectId!;
  expect(g).not.toBe(a);
  return { clientId: client.id, g, a, s1, s2 };
}

/** Dépense de `montant` $ HT sur un projet (comptabilité). */
async function depense(projectId: string, montant: number) {
  const charge = await t.db.account.create({ data: { organizationId: ORG, numero: `5000-${++n}`, nom: "Matériaux", type: "CHARGES", soldeNormal: "DEBIT" } });
  const banque = await t.db.account.create({ data: { organizationId: ORG, numero: `1000-${++n}`, nom: "Banque", type: "ACTIF", soldeNormal: "DEBIT" } });
  return t.db.expense.create({
    data: { organizationId: ORG, numero: `DEP-F-${++n}`, compteId: charge.id, compteBanqueId: banque.id, montant: new Prisma.Decimal(montant), total: new Prisma.Decimal(montant), projectId },
  });
}

const prefixes = async (projectId: string, quoteId: string) => {
  const p = prefixeAjout(quoteId);
  return {
    taches: await t.db.scheduleTask.count({ where: { projectId, sourceRef: { startsWith: p } } }),
    achats: await t.db.shoppingItem.count({ where: { projectId, sourceRef: { startsWith: p }, statut: { not: "ANNULE" } } }),
    todos: await t.db.todo.count({ where: { projectId, sourceRef: { startsWith: p } } }),
  };
};

describe("fusion de projets", () => {
  it("aperçu : rien n'est écrit, détail par table, deux plans signalés", async () => {
    const { g, a } = await deuxProjets();
    const r = await apercuFusion(ORG, g, a);
    expect(r).toMatchObject({ ok: true, applique: false, revenuHT: 8000, coutPrevuEstime: true });
    if (!r.ok) return;
    expect(r.deplaces.Quote).toBe(1);
    expect(r.deplaces.ScheduleTask).toBeGreaterThan(0);
    expect(r.alertes.some((x) => /Deux plans de démarrage/.test(x))).toBe(true);
    expect(await t.db.project.findUnique({ where: { id: a } })).not.toBeNull();
    expect(await t.db.quote.count({ where: { projectId: a } })).toBe(1);
  });

  it("fusion simple : deux soumissions, revenu = somme, dépenses du gardé, plan de l'absorbé préfixé, ancien id introuvable", async () => {
    const { g, a, s2 } = await deuxProjets();
    await depense(g, 100);
    const tachesA = await t.db.scheduleTask.count({ where: { projectId: a, sourceRef: { not: null }, origine: { in: ["AUTO_ESTIMATION", "GABARIT"] } } });
    const tachesG = await t.db.scheduleTask.count({ where: { projectId: g } });
    const depotA = await t.db.scheduledJob.findFirst({ where: { type: "DEPOT_RAPPEL", payload: { path: ["projectId"], equals: a } }, select: { id: true } });

    const r = await fusionnerProjets(ORG, t.userId, g, a);
    expect(r).toMatchObject({ ok: true, applique: true, revenuHT: 8000 });

    expect(await t.db.project.findUnique({ where: { id: a } })).toBeNull();
    expect(await t.db.quote.count({ where: { projectId: g, status: "ACCEPTE" } })).toBe(2);
    expect((await revenuProjet(g))?.montant).toBe(8000);
    expect(await t.db.expense.count({ where: { projectId: g } })).toBe(1);
    expect(await t.db.scheduleTask.count({ where: { projectId: g } })).toBe(tachesG + tachesA);
    expect((await prefixes(g, s2.quoteId)).taches).toBe(tachesA);
    expect(await t.db.scheduleTask.count({ where: { projectId: g, nom: { startsWith: "Début — ajout" } } })).toBe(1);
    // Un seul plan de démarrage (celui du gardé) ; le rappel de dépôt de l'absorbé est annulé (à-faire gardé).
    expect(await t.db.projectStart.count({ where: { projectId: g } })).toBe(1);
    expect(await t.db.projectStart.count({ where: { quoteId: s2.quoteId } })).toBe(0);
    if (depotA) expect((await t.db.scheduledJob.findUnique({ where: { id: depotA.id } }))?.status).toBe("CANCELLED");
    expect(await t.db.todo.count({ where: { projectId: g, sourceRef: `${prefixeAjout(s2.quoteId)}todo:depot` } })).toBe(1);
    expect(await t.db.activity.count({ where: { projectId: g, contenu: { startsWith: "Fusion du projet" } } })).toBe(1);

    const suivi = await suiviCoutsProjet(g);
    expect(suivi).not.toBeNull();
    expect(suivi!.coutReel).toBeGreaterThanOrEqual(100);
    expect((await lireBudgetProjet(g))?.prixVenteHT).toBe(8000);
  });

  it("une régénération du plan du gardé ne retire pas les éléments venus de l'absorbé", async () => {
    const { g, a, s2 } = await deuxProjets();
    expect(await fusionnerProjets(ORG, t.userId, g, a)).toMatchObject({ ok: true });
    const avant = await prefixes(g, s2.quoteId);
    expect(avant.taches).toBeGreaterThan(0);
    const apercu = await regenerateProjectPlan(g, { confirmer: false });
    expect(apercu.ok).toBe(true);
    const r = await regenerateProjectPlan(g, { confirmer: true });
    expect(r.ok).toBe(true);
    expect(await prefixes(g, s2.quoteId)).toEqual(avant);
  });

  it("refus : comptabilité sur l'absorbé (inverser le sens proposé), clients différents, même projet, archivé", async () => {
    const p1 = await deuxProjets();
    await depense(p1.a, 50);
    const r = await fusionnerProjets(ORG, t.userId, p1.g, p1.a);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Inverser le sens/);
    expect(await t.db.project.findUnique({ where: { id: p1.a } })).not.toBeNull();

    const p2 = await deuxProjets();
    expect(await fusionnerProjets(ORG, t.userId, p1.g, p2.a)).toMatchObject({ ok: false, error: expect.stringMatching(/même client/) });
    expect(await fusionnerProjets(ORG, t.userId, p2.g, p2.g)).toMatchObject({ ok: false, error: expect.stringMatching(/deux projets différents/) });
    await t.db.project.update({ where: { id: p2.a }, data: { archivedAt: new Date() } });
    expect(await apercuFusion(ORG, p2.g, p2.a)).toMatchObject({ ok: false, error: expect.stringMatching(/archivé/) });
  });

  it("aucun envoi au client ne survit : envois en attente de l'absorbé annulés, même quand son plan est repris", async () => {
    const { g, a } = await deuxProjets();
    // Le projet gardé n'a pas de plan : celui de l'absorbé est repris tel quel (cas où les envois étaient déplacés avant).
    await t.db.projectStart.deleteMany({ where: { projectId: g } });
    const demain = new Date(Date.now() + 86_400_000);
    const cree = async (type: string, payload: Prisma.InputJsonValue) =>
      (await t.db.scheduledJob.create({ data: { organizationId: ORG, type, runAt: demain, status: "PENDING", payload } })).id;
    const ids = [
      await cree("DEPOT_RAPPEL", { projectId: a }),
      await cree("COURRIEL_CONFIRMATION", { projectId: a }),
      await cree("RAPPEL_PAIEMENT", { projectId: a }),
      await cree("NOTIF_CHANTIER", { projectId: a, key: `${a}:2030-01-15` }),
    ];
    const interne = await cree("PROGRAMME_CHANTIER", { projectId: a, key: `${a}:2030-01-15` });
    const todosAvant = await t.db.todo.count({ where: { projectId: a } });

    const apercu = await apercuFusion(ORG, g, a);
    if (!apercu.ok) throw new Error(apercu.error);
    const types = apercu.envoisAnnules.map((e) => e.type);
    for (const ty of ["DEPOT_RAPPEL", "COURRIEL_CONFIRMATION", "RAPPEL_PAIEMENT", "NOTIF_CHANTIER"]) expect(types).toContain(ty);
    expect(types).not.toContain("PROGRAMME_CHANTIER");
    expect(await t.db.scheduledJob.count({ where: { id: { in: ids }, status: "PENDING" } })).toBe(ids.length); // l'aperçu n'écrit rien

    const r = await fusionnerProjets(ORG, t.userId, g, a);
    expect(r).toMatchObject({ ok: true, applique: true });
    const apres = await t.db.scheduledJob.findMany({ where: { id: { in: ids } }, select: { status: true } });
    expect(apres.map((j) => j.status)).toEqual(ids.map(() => "CANCELLED"));
    // Aucun envoi au client en attente ne vise plus l'absorbé, et aucun n'a été déplacé vers le gardé.
    expect(await t.db.scheduledJob.count({ where: { status: "PENDING", payload: { path: ["projectId"], equals: a } } })).toBe(0);
    // Le programme de l'équipe (interne) suit le projet gardé.
    expect(await t.db.scheduledJob.findUnique({ where: { id: interne }, select: { status: true, payload: true } })).toMatchObject({ status: "PENDING", payload: { projectId: g, key: `${g}:2030-01-15` } });
    // Les à-faire de l'absorbé (dont le dépôt) restent, dans le projet gardé.
    expect(await t.db.todo.count({ where: { projectId: g } })).toBeGreaterThanOrEqual(todosAvant - (r.ok ? r.todosRetires.length : 0));
    expect(await t.db.projectStart.count({ where: { projectId: g } })).toBe(1);
  });

  it("annulation complète si une étape échoue : rien n'a changé", async () => {
    const { g, a, s2 } = await deuxProjets();
    const tachesA = await t.db.scheduleTask.count({ where: { projectId: a } });
    const r = await fusionnerProjets(ORG, t.userId, g, a, { avantRecompte: async () => { throw new Error("panne simulée"); } });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/Rien n'a été changé/) });
    expect(await t.db.project.findUnique({ where: { id: a } })).not.toBeNull();
    expect(await t.db.quote.count({ where: { projectId: a } })).toBe(1);
    expect(await t.db.quote.count({ where: { projectId: g } })).toBe(1);
    expect(await t.db.scheduleTask.count({ where: { projectId: a } })).toBe(tachesA);
    expect(await t.db.projectStart.count({ where: { quoteId: s2.quoteId } })).toBe(1);
    expect((await prefixes(g, s2.quoteId)).taches).toBe(0);
  });

  it("le recompte avant suppression annule tout s'il reste une ligne liée à l'absorbé", async () => {
    const { g, a } = await deuxProjets();
    const r = await fusionnerProjets(ORG, t.userId, g, a, {
      avantRecompte: async (tx) => { await tx.todo.create({ data: { organizationId: ORG, projectId: a, titre: "Ajout de dernière minute" } }); },
    });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/il reste des éléments liés au projet absorbé \(Todo 1\)/) });
    expect(await t.db.project.findUnique({ where: { id: a } })).not.toBeNull();
    expect(await t.db.todo.count({ where: { projectId: a, titre: "Ajout de dernière minute" } })).toBe(0);
  });
});
