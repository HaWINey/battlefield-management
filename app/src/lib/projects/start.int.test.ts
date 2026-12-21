import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * Module 16 — démarrage de projet sur base JETABLE : R1 idempotence (deux signatures, appels simultanés), R2 options
 * à préciser, R3 date de début (vacances des Fêtes, conflit de responsable), R4 plan initial, R9 dépôt rapproché,
 * R10 aperçu sans écriture, R12 régénération, R13 changement de date, remplacement de l'ancienne tâche générique.
 */
const orgActive = vi.hoisted(() => ({ id: "org_test_demarrage_projet" }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { Calendrier, versJour } from "./calendrier";
import { startProject } from "./start";
import { changerDateDebut, regenerateProjectPlan } from "./regenerer";
import { rapprocherDepot } from "./depot";
import { apercuDepuisDemarrage } from "./envoi-confirmation";
import { creerOrganisationTest, creerSoumission, FOURNISSEUR_SECRET, optionPave, resultat, type OrgTest } from "./fabrique-int-test";
import { detail, materiau, option, tache } from "./fabrique-test";

const ORG = orgActive.id;
/** Chaque test tourne dans l'organisation de test (comme une entrée publique : avecOrganisation). */
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
const cal = new Calendrier();
let t: OrgTest;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Démarrage test");
}, 60_000);
afterAll(async () => {
  vi.useRealTimers();
  await prisma.$disconnect();
});

const pave = () => resultat([optionPave(1, t.vendorId)]);

async function compter() {
  const db = t.db;
  const [Project, Client, ScheduleTask, TaskDependency, ScheduleBaseline, ShoppingItem, ProjectEquipmentNeed, Todo, ProjectStart, ProjectStartTemplate, Activity, ScheduledJob] = await Promise.all([
    db.project.count(), db.client.count(), db.scheduleTask.count(), db.taskDependency.count(), db.scheduleBaseline.count(), db.shoppingItem.count(), db.projectEquipmentNeed.count(),
    db.todo.count(), db.projectStart.count(), db.projectStartTemplate.count(), db.activity.count(), db.scheduledJob.count(),
  ]);
  return { Project, Client, ScheduleTask, TaskDependency, ScheduleBaseline, ShoppingItem, ProjectEquipmentNeed, Todo, ProjectStart, ProjectStartTemplate, Activity, ScheduledJob };
}

async function contenuProjet(projectId: string) {
  const db = t.db;
  const taches = await db.scheduleTask.findMany({ where: { projectId }, orderBy: { ordre: "asc" } });
  return {
    taches,
    deps: await db.taskDependency.count({ where: { predecessor: { projectId } } }),
    baselines: await db.scheduleBaseline.count({ where: { task: { projectId } } }),
    achats: await db.shoppingItem.findMany({ where: { projectId } }),
    equipements: await db.projectEquipmentNeed.findMany({ where: { projectId } }),
    todos: await db.todo.findMany({ where: { projectId } }),
    starts: await db.projectStart.count({ where: { projectId } }),
  };
}

describe("R10 — aperçu (dryRun) : rien n'est écrit", () => {
  it("aucune table touchée, même les gabarits de départ ; l'aperçu du courriel ne nomme pas le fournisseur", async () => {
    const s = await creerSoumission(t, pave());
    const avant = await compter();
    const r = await startProject(s.quoteId, { mode: "manuel", dryRun: true });
    expect(r).toMatchObject({ ok: true, etat: "APERCU" });
    if (!r.ok || r.etat !== "APERCU") return;
    expect(r.resume.taches).toBeGreaterThan(0);
    expect(r.plan.achats[0]).toMatchObject({ quantite: 15.5, vendorNom: FOURNISSEUR_SECRET });
    const a = await apercuDepuisDemarrage(r);
    expect(a?.html).toBeTruthy();
    expect(a!.html).not.toContain(FOURNISSEUR_SECRET);
    expect(a!.html.replace(/[  ]/g, " ")).toContain("1 149,75 $");
    expect(await compter()).toEqual(avant);
    expect(avant.ProjectStartTemplate).toBe(0);
  });
});

describe("R1 — idempotence", () => {
  it("signature reçue deux fois (appels successifs) → un seul ProjectStart, aucun doublon", async () => {
    const s = await creerSoumission(t, pave());
    const a = await startProject(s.quoteId, { mode: "auto" });
    expect(a).toMatchObject({ ok: true, etat: "GENERE" });
    const projectId = (a as { projectId: string }).projectId;
    const avant = await contenuProjet(projectId);
    const b = await startProject(s.quoteId, { mode: "auto" });
    expect(b).toEqual({ ok: true, etat: "DEJA_GENERE", projectId });
    expect(await contenuProjet(projectId)).toEqual(avant);
    expect(avant.starts).toBe(1);
    // Le lead a été converti une seule fois : un client, un projet.
    expect(await t.db.project.count({ where: { leadId: s.leadId } })).toBe(1);
    expect(await t.db.client.count({ where: { leads: { some: { id: s.leadId } } } })).toBe(1);
  });

  it("deux appels simultanés (Promise.all) → un seul projet, un seul ProjectStart, aucun doublon de tâche / article / todo", async () => {
    const s = await creerSoumission(t, pave());
    const r = await Promise.all([startProject(s.quoteId, { mode: "auto" }), startProject(s.quoteId, { mode: "auto" })]);
    expect(r.map((x) => x.ok && x.etat).sort()).toEqual(["DEJA_GENERE", "GENERE"]);
    const projets = await t.db.project.findMany({ where: { leadId: s.leadId }, select: { id: true } });
    expect(projets).toHaveLength(1);
    const c = await contenuProjet(projets[0].id);
    expect(c.starts).toBe(1);
    const noms = c.taches.map((x) => x.sourceRef);
    expect(new Set(noms).size).toBe(noms.length);
    expect(new Set(c.achats.map((x) => x.sourceRef)).size).toBe(c.achats.length);
    expect(c.achats).toHaveLength(1);
    expect(new Set(c.todos.map((x) => x.sourceRef)).size).toBe(c.todos.length);
    expect(await t.db.client.count({ where: { leads: { some: { id: s.leadId } } } })).toBe(1);
  });

  it("projet déjà rattaché (conversion du lead) + appels simultanés → un seul ProjectStart", async () => {
    const client = await t.db.client.create({ data: { organizationId: ORG, name: "Client converti" } });
    const projet = await t.db.project.create({ data: { organizationId: ORG, name: "Projet converti", clientId: client.id, status: "PLANIFIE", responsableId: t.userId } });
    const s = await creerSoumission(t, pave(), { projectId: projet.id, clientId: client.id });
    const r = await Promise.all([startProject(s.quoteId, { mode: "manuel" }), startProject(s.quoteId, { mode: "manuel" })]);
    expect(r.map((x) => x.ok && x.etat).sort()).toEqual(["DEJA_GENERE", "GENERE"]);
    const c = await contenuProjet(projet.id);
    expect(c.starts).toBe(1);
    expect(c.achats).toHaveLength(1);
    expect(new Set(c.taches.map((x) => x.sourceRef)).size).toBe(c.taches.length);
  });
});

describe("R2 — options retenues", () => {
  it("signedOptions null + forfait → les options du forfait sont générées", async () => {
    const r = resultat([optionPave(1, t.vendorId), optionPave(2, t.vendorId)], { options: [1, 2], jours: 6, prixSepares: 1, prixForfait: 1, economie: 0, tps: 0, tvq: 0, total: 1 });
    const s = await creerSoumission(t, r, { lignes: ["Option 1 — A", "Option 2 — B", "Forfait (options 1, 2) — Les deux"] });
    const g = await startProject(s.quoteId, { mode: "auto" });
    expect(g).toMatchObject({ ok: true, etat: "GENERE", optionsRetenues: [1, 2] });
    // Même matériau dans les deux options : une seule ligne, quantités additionnées.
    const achats = await t.db.shoppingItem.findMany({ where: { projectId: (g as { projectId: string }).projectId } });
    expect(achats.map((a) => Number(a.quantite))).toEqual([31]);
  });

  it("signedOptions null + plusieurs options sans forfait → aucune génération, une seule tâche « Préciser les options signées » même rappelé", async () => {
    const s = await creerSoumission(t, resultat([optionPave(1, t.vendorId), optionPave(2, t.vendorId)]));
    const avant = await compter();
    const a = await startProject(s.quoteId, { mode: "auto" });
    expect(a).toMatchObject({ ok: true, etat: "OPTIONS_A_PRECISER", optionsOffertes: [{ numero: 1 }, { numero: 2 }] });
    await startProject(s.quoteId, { mode: "auto" });
    const todos = await t.db.todo.findMany({ where: { titre: { startsWith: "Préciser les options signées" }, leadId: s.leadId } });
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ priorite: "HAUTE", statut: "A_FAIRE" });
    const apres = await compter();
    expect({ ...apres, Todo: apres.Todo - 1 }).toEqual({ ...avant, ProjectStartTemplate: apres.ProjectStartTemplate });
    // Options précisées à la main : le plan se génère.
    expect(await startProject(s.quoteId, { mode: "manuel", options: [2] })).toMatchObject({ ok: true, etat: "GENERE", optionsRetenues: [2] });
  });
});

describe("R3 — date de début", () => {
  it("signature le vendredi 2026-12-18 → 10 jours ouvrables après les Fêtes : 2027-01-15, date à confirmer", async () => {
    // Fêtes de la construction 2026-12-20 → 2027-01-02 : 4 au 8 janvier = jours 1 à 5, 11 au 15 janvier = jours 6 à 10.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:00:00.000Z"));
    try {
      const autre = await prisma.user.create({ data: { email: `r3-${Date.now()}@test.local`, name: "R3", passwordHash: "x", role: "ADMIN" } });
      const s = await creerSoumission(t, pave(), { signedAt: new Date("2026-12-18T15:00:00.000Z"), responsableId: autre.id });
      const r = await startProject(s.quoteId, { mode: "auto" });
      expect(r).toMatchObject({ ok: true, etat: "GENERE", dateDebutStatut: "A_CONFIRMER", dateSignature: "2026-12-18" });
      if (!r.ok || r.etat !== "GENERE") return;
      expect(r.plan.dateDebut).toBe("2027-01-15");
      const ps = await t.db.projectStart.findUniqueOrThrow({ where: { projectId: r.projectId! } });
      expect(versJour(ps.dateDebutPrevue!)).toBe("2027-01-15");
      expect(ps.dateDebutStatut).toBe("A_CONFIRMER");
      expect((await t.db.todo.findFirst({ where: { projectId: r.projectId!, sourceRef: "todo:confirmer-date" } }))?.titre).toBe("Confirmer la date de début avec le client");

      // Conflit : le même responsable a maintenant ce projet du 15 au 19 janvier (plan de 3 jours) → le suivant
      // démarre après ses tâches, le mercredi 20 janvier.
      const s2 = await creerSoumission(t, pave(), { signedAt: new Date("2026-12-18T15:00:00.000Z"), responsableId: autre.id });
      const r2 = await startProject(s2.quoteId, { mode: "auto" });
      expect(r2).toMatchObject({ ok: true, etat: "GENERE" });
      expect((r2 as { plan: { dateDebut: string } }).plan.dateDebut).toBe("2027-01-20");
    } finally {
      vi.useRealTimers();
    }
  });

  it("date convenue sur la soumission → reprise telle quelle, CONFIRMEE", async () => {
    const s = await creerSoumission(t, pave(), { dateDebutProposee: "2027-03-01" });
    expect(await startProject(s.quoteId, { mode: "auto" })).toMatchObject({ ok: true, etat: "GENERE", dateDebutStatut: "CONFIRMEE", plan: { dateDebut: "2027-03-01" } });
  });

  it("date invalide refusée", async () => {
    const s = await creerSoumission(t, pave());
    expect(await startProject(s.quoteId, { mode: "manuel", dateDebut: "1er mars" })).toEqual({ ok: false, error: "Date de début invalide (AAAA-MM-JJ attendu)." });
  });
});

describe("R4 / R9 — plan écrit et dépôt", () => {
  it("plan initial (ScheduleBaseline) pour chaque tâche, dépendances, todo du dépôt, rappel planifié", async () => {
    const s = await creerSoumission(t, pave(), { dateDebutProposee: "2027-02-01" });
    const r = await startProject(s.quoteId, { mode: "auto" });
    if (!r.ok || r.etat !== "GENERE") throw new Error(JSON.stringify(r));
    const c = await contenuProjet(r.projectId!);
    expect(c.taches.length).toBe(r.plan.taches.length);
    expect(c.baselines).toBe(c.taches.length);
    expect(c.deps).toBe(r.plan.dependances.length);
    expect(c.deps).toBeGreaterThan(0);
    expect(c.taches.map((x) => x.nom)).toEqual(expect.arrayContaining(["Début des travaux", "Excavation", "Pose du pavé", "Fin des travaux / remise au client"]));
    const depot = c.todos.find((x) => x.sourceRef === "todo:depot");
    expect(depot?.titre.replace(/[  ]/g, " ")).toBe("Dépôt de 1 149,75 $ à recevoir");
    const ps = await t.db.projectStart.findUniqueOrThrow({ where: { projectId: r.projectId! } });
    expect(Number(ps.acompteMontant)).toBe(1149.75);
    expect(await t.db.scheduledJob.count({ where: { type: "DEPOT_RAPPEL", payload: { path: ["projectId"], equals: r.projectId! } } })).toBe(1);
    // Les gabarits de départ ont été créés à la première vraie génération.
    expect(await t.db.projectStartTemplate.count()).toBeGreaterThan(0);
    expect(c.todos.some((x) => x.origine === "GABARIT" && x.titre === "Demande Info-Excavation")).toBe(true);
  });

  it("rapprocherDepot : paiement inférieur → rien ; total ≥ 1 149,75 $ → acompteRecuLe, todo du dépôt FAIT", async () => {
    const s = await creerSoumission(t, pave(), { dateDebutProposee: "2027-02-01" });
    const r = await startProject(s.quoteId, { mode: "auto" });
    if (!r.ok || r.etat !== "GENERE") throw new Error(JSON.stringify(r));
    const projectId = r.projectId!;
    const projet = await t.db.project.findUniqueOrThrow({ where: { id: projectId } });
    const compte = await t.db.account.create({ data: { organizationId: ORG, numero: `1000-${Date.now()}`, nom: "Banque", type: "ACTIF", soldeNormal: "DEBIT" } });
    const inv = await t.db.invoice.create({ data: { organizationId: ORG, numero: `FAC-T-${Date.now()}`, clientId: projet.clientId, projectId, statut: "ENVOYEE", total: new Prisma.Decimal(1149.75) } as never });
    const payer = (montant: number, n: string) => t.db.payment.create({ data: { organizationId: ORG, numero: `PAY-${n}-${Date.now()}`, sens: "RECU", montant: new Prisma.Decimal(montant), compteBanqueId: compte.id, invoiceId: inv.id } });

    await payer(1000, "a");
    await rapprocherDepot(inv.id);
    expect((await t.db.projectStart.findUniqueOrThrow({ where: { projectId } })).acompteRecuLe).toBeNull();
    expect((await t.db.todo.findFirstOrThrow({ where: { projectId, sourceRef: "todo:depot" } })).statut).toBe("A_FAIRE");

    await payer(149.75, "b");
    await rapprocherDepot(inv.id);
    expect((await t.db.projectStart.findUniqueOrThrow({ where: { projectId } })).acompteRecuLe).not.toBeNull();
    expect((await t.db.todo.findFirstOrThrow({ where: { projectId, sourceRef: "todo:depot" } })).statut).toBe("FAIT");
  });
});

describe("ancienne tâche générique", () => {
  it("projet déjà converti avec « Réalisation — X » → remplacée par le plan", async () => {
    const client = await t.db.client.create({ data: { organizationId: ORG, name: "Client X" } });
    const projet = await t.db.project.create({ data: { organizationId: ORG, name: "Cour X", clientId: client.id, status: "PLANIFIE", responsableId: t.userId } });
    await t.db.scheduleTask.create({ data: { organizationId: ORG, projectId: projet.id, nom: "Réalisation — Cour X", dateDebut: new Date("2027-02-01"), dateFin: new Date("2027-02-03") } });
    const s = await creerSoumission(t, pave(), { projectId: projet.id, clientId: client.id, dateDebutProposee: "2027-02-01" });
    expect(await startProject(s.quoteId, { mode: "manuel" })).toMatchObject({ ok: true, etat: "GENERE" });
    const noms = (await t.db.scheduleTask.findMany({ where: { projectId: projet.id } })).map((x) => x.nom);
    expect(noms.some((n) => n.startsWith("Réalisation — "))).toBe(false);
    expect(noms).toContain("Excavation");
  });
});

describe("R12 — régénération", () => {
  it("céramique AUTO +50 pi², commande disparue gardée, lignes manuelles intactes ; confirmer:false n'écrit rien", async () => {
    const opt = (cera: number, joint: boolean) =>
      option(1, {
        titre: "Salle de bain", jours: [["CERA"], ["CERA"]], taches: [tache("CERA", [1, 2])],
        materiaux: [
          materiau("CERAMIQUE", cera, { nom: "Céramique 12x24", unite: "pi²", vendorId: t.vendorId, vendorNom: FOURNISSEUR_SECRET }),
          materiau("COLLE", 5, { nom: "Colle", vendorId: t.vendorId, vendorNom: FOURNISSEUR_SECRET }),
          ...(joint ? [materiau("JOINT", 3, { nom: "Joint", vendorId: t.vendorId, vendorNom: FOURNISSEUR_SECRET })] : []),
        ],
        detailLignes: detail([{ code: "CERA", materiaux: ["CERAMIQUE", "COLLE", "JOINT"] }]),
      });
    const s = await creerSoumission(t, resultat([opt(100, true)]), { dateDebutProposee: "2027-03-01" });
    const r = await startProject(s.quoteId, { mode: "auto" });
    if (!r.ok || r.etat !== "GENERE") throw new Error(JSON.stringify(r));
    const projectId = r.projectId!;
    const ligne = (ref: string) => t.db.shoppingItem.findFirstOrThrow({ where: { projectId, sourceRef: ref } });
    await t.db.shoppingItem.update({ where: { id: (await ligne("mat:JOINT")).id }, data: { statut: "COMMANDE", commandeLe: new Date() } });
    await t.db.shoppingItem.update({ where: { id: (await ligne("mat:COLLE")).id }, data: { quantite: new Prisma.Decimal(7), modifieManuellement: true } });
    const manuel = await t.db.shoppingItem.create({ data: { organizationId: ORG, projectId, origine: "MANUEL", description: "Vis", quantite: new Prisma.Decimal(2), unite: "boîte", modeApprovisionnement: "RAMASSAGE" } });

    // L'estimation change : 150 pi² de céramique, plus de joint, et 9 de colle (ignorés : modifiée à la main).
    const nouvelle = opt(150, false);
    nouvelle.materiaux[1].quantiteAchat = 9;
    await t.db.estimate.update({ where: { id: s.estimateId }, data: { resultat: resultat([nouvelle]) as unknown as Prisma.InputJsonValue } });

    const avant = { ...(await compter()), lignes: await t.db.shoppingItem.findMany({ where: { projectId }, orderBy: { id: "asc" } }) };
    const apercu = await regenerateProjectPlan(projectId, { confirmer: false });
    expect(apercu).toMatchObject({ ok: true, applique: false });
    expect({ ...(await compter()), lignes: await t.db.shoppingItem.findMany({ where: { projectId }, orderBy: { id: "asc" } }) }).toEqual(avant);
    if (!apercu.ok) return;
    expect(apercu.lignes).toContainEqual({ type: "ACHAT", action: "MODIFIER", libelle: "Céramique 12x24", detail: "100 → 150 pi²" });
    expect(apercu.lignes).toContainEqual({ type: "ACHAT", action: "GARDER", libelle: "Joint", detail: "article commandé qui n'est plus prévu" });

    const ok = await regenerateProjectPlan(projectId, { confirmer: true });
    expect(ok).toMatchObject({ ok: true, applique: true });
    expect(Number((await ligne("mat:CERAMIQUE")).quantite)).toBe(150);
    expect(await ligne("mat:JOINT")).toMatchObject({ statut: "COMMANDE" });
    expect(Number((await ligne("mat:COLLE")).quantite)).toBe(7);
    expect(await t.db.shoppingItem.findUniqueOrThrow({ where: { id: manuel.id } })).toEqual(manuel);
    const ps = await t.db.projectStart.findUniqueOrThrow({ where: { projectId } });
    expect(ps.regenereLe).not.toBeNull();
    expect(JSON.stringify(ps.resume)).toContain("Article commandé qui n'est plus prévu : « Joint »");
  });
});

describe("R13 — changement de la date de début", () => {
  it("+5 jours ouvrables : tâches, achats, todos ancrés et équipement décalés, durées gardées, tâche terminée intacte, date CONFIRMEE ; commande devenue tardive signalée", async () => {
    const o = optionPave(1, t.vendorId);
    o.equipement = [{ equipmentTypeId: "PELLE-T", nom: "Mini-pelle", jours: 1, mode: "LOCATION", tarifRetenu: null, cout: 300 }];
    const s = await creerSoumission(t, resultat([o]), { dateDebutProposee: "2027-02-01" });
    const r = await startProject(s.quoteId, { mode: "auto" });
    if (!r.ok || r.etat !== "GENERE") throw new Error(JSON.stringify(r));
    const projectId = r.projectId!;
    await t.db.projectStart.update({ where: { projectId }, data: { dateDebutStatut: "A_CONFIRMER" } });
    const exc = await t.db.scheduleTask.findFirstOrThrow({ where: { projectId, sourceRef: "1:EXC" } });
    await t.db.scheduleTask.update({ where: { id: exc.id }, data: { termineeLe: new Date(), progression: 100 } });
    const avant = await contenuProjet(projectId);

    const res = await changerDateDebut(projectId, cal.decaler("2027-02-01", 5)); // lundi 8 février
    expect(res).toMatchObject({ ok: true, decalageJoursOuvrables: 5, dateDebut: "2027-02-08", alertes: [] });
    const apres = await contenuProjet(projectId);
    const j = (d: Date | null) => (d ? versJour(d) : null);
    for (const a of avant.taches) {
      const b = apres.taches.find((x) => x.id === a.id)!;
      if (a.id === exc.id) { expect(b.dateDebut).toEqual(a.dateDebut); continue; }
      expect(j(b.dateDebut)).toBe(cal.decaler(j(a.dateDebut)!, 5));
      expect(cal.compter(j(b.dateDebut)!, j(b.dateFin)!)).toBe(cal.compter(j(a.dateDebut)!, j(a.dateFin)!));
    }
    const pierreAvant = avant.achats[0], pierreApres = apres.achats[0];
    expect(j(pierreApres.dateRequise)).toBe(cal.decaler(j(pierreAvant.dateRequise)!, 5));
    expect(j(pierreApres.dateCommandeAuPlusTard)).toBe(cal.decaler(j(pierreAvant.dateCommandeAuPlusTard)!, 5));
    expect(j(apres.equipements[0].debut)).toBe(cal.decaler(j(avant.equipements[0].debut)!, 5));
    for (const td of avant.todos.filter((x) => x.ancrage === "DEBUT" || x.ancrage === "FIN")) {
      const b = apres.todos.find((x) => x.id === td.id)!;
      if (td.statut === "FAIT") continue;
      expect([td.titre, versJour(b.echeance!)]).toEqual([td.titre, cal.decaler(versJour(td.echeance!), 5)]);
    }
    const ps = await t.db.projectStart.findUniqueOrThrow({ where: { projectId } });
    expect([ps.dateDebutStatut, versJour(ps.dateDebutPrevue!)]).toEqual(["CONFIRMEE", "2027-02-08"]);

    // Pierre commandée le 4 février (livraison 2 jours → arrivée le 8) ; le début avance au 3 février : trop tard.
    await t.db.shoppingItem.update({ where: { id: pierreApres.id }, data: { statut: "COMMANDE", commandeLe: new Date("2027-02-04T15:00:00.000Z"), modeApprovisionnement: "LIVRAISON" } });
    const recul = await changerDateDebut(projectId, "2027-02-03");
    expect(recul).toMatchObject({ ok: true, decalageJoursOuvrables: -3 });
    expect((recul as { alertes: string[] }).alertes.join(" ")).toMatch(/« Pierre 0-3\/4 » : commandé, arrivée prévue le 2027-02-08, après la nouvelle date requise \(2027-02-03\)/);
  });
});
