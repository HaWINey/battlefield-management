import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/** Projet sans plan dont on change la date de début : tout ce qui n'est pas fait suit (base JETABLE). */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { glisserSansPlan } from "./glisser-sans-plan";
import { generateChantierNotifs } from "@/lib/chantier-notifs";
import { creerOrganisationTest, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_glisser_sans_plan";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
const j = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
let t: OrgTest;
let projet: string;
let faite: string;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Glisser test");
  await avecOrganisation(ORG, async () => {
    const client = await t.db.client.create({ data: { organizationId: ORG, name: "Client Test", phone: "4185550199" } as never });
    // Mardi 2030-06-04 → vendredi 2030-06-07 (4 jours ouvrables).
    const p = await t.db.project.create({ data: { organizationId: ORG, name: "Sans plan", clientId: client.id, status: "PLANIFIE", dateDebut: D("2030-06-04"), dateFin: D("2030-06-07"), notifClient: true } as never });
    projet = p.id;
    await t.db.scheduleTask.create({ data: { organizationId: ORG, projectId: projet, nom: "Réalisation — Sans plan", dateDebut: D("2030-06-04"), dateFin: D("2030-06-07"), dureeJours: 4, origine: "MANUEL" } });
    faite = (await t.db.scheduleTask.create({ data: { organizationId: ORG, projectId: projet, nom: "Déjà faite", dateDebut: D("2030-06-03"), dateFin: D("2030-06-03"), dureeJours: 1, origine: "MANUEL", progression: 100, termineeLe: new Date() } })).id;
    await t.db.shoppingItem.create({ data: { organizationId: ORG, projectId: projet, origine: "MANUEL", description: "Gypse", quantite: new Prisma.Decimal(4), unite: "feuille", modeApprovisionnement: "RAMASSAGE", statut: "A_ACHETER", dateRequise: D("2030-06-04"), dateCommandeAuPlusTard: D("2030-06-04") } });
    await t.db.projectEquipmentNeed.create({ data: { organizationId: ORG, projectId: projet, origine: "MANUEL", description: "Aspirateur", debut: D("2030-06-04"), fin: D("2030-06-07"), mode: "PETIT_OUTIL", statut: "RESERVE" } });
    await t.db.todo.create({ data: { organizationId: ORG, projectId: projet, titre: "Protéger", statut: "A_FAIRE", echeance: new Date("2030-06-04T12:00:00.000Z") } as never });
    await t.db.todo.create({ data: { organizationId: ORG, projectId: projet, titre: "Déjà fait", statut: "FAIT", echeance: new Date("2030-06-04T12:00:00.000Z") } as never });
  });
}, 120_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("changer la date de début d'un projet sans plan", () => {
  it("les travaux, l'achat, l'équipement et l'à-faire glissent en jours ouvrables ; ce qui est fait ne bouge pas", async () => {
    // Mardi 4 juin → lundi 10 juin : +4 jours ouvrables.
    const r = await glisserSansPlan(projet, "2030-06-04", "2030-06-10", { userId: t.userId });
    expect(r).toMatchObject({ decalageJoursOuvrables: 4, fin: "2030-06-13", taches: 1, achats: 1, equipements: 1, todos: 1 });
    const taches = await t.db.scheduleTask.findMany({ where: { projectId: projet } });
    const travaux = taches.find((x) => x.id !== faite)!;
    expect([j(travaux.dateDebut), j(travaux.dateFin)]).toEqual(["2030-06-10", "2030-06-13"]);
    expect(j(taches.find((x) => x.id === faite)!.dateDebut)).toBe("2030-06-03");
    const achat = await t.db.shoppingItem.findFirstOrThrow({ where: { projectId: projet } });
    expect([j(achat.dateRequise), j(achat.dateCommandeAuPlusTard)]).toEqual(["2030-06-10", "2030-06-10"]);
    const eq = await t.db.projectEquipmentNeed.findFirstOrThrow({ where: { projectId: projet } });
    expect([j(eq.debut), j(eq.fin)]).toEqual(["2030-06-10", "2030-06-13"]);
    const todos = await t.db.todo.findMany({ where: { projectId: projet }, orderBy: { titre: "asc" } });
    expect(todos.map((x) => [x.titre, j(x.echeance)])).toEqual([["Déjà fait", "2030-06-04"], ["Protéger", "2030-06-10"]]);
  });

  it("même date : rien ne bouge", async () => {
    const r = await glisserSansPlan(projet, "2030-06-10", "2030-06-10");
    expect(r).toMatchObject({ decalageJoursOuvrables: 0, taches: 0, achats: 0 });
  });

  it("avis de la veille : à 16 h de Québec (pas 16 h UTC), pour le lendemain de Québec, jamais après 20 h", async () => {
    // Dimanche 9 juin 2030, veille du début (lundi 10). Heure avancée : Québec = UTC − 4.
    expect(await generateChantierNotifs(new Date("2030-06-09T16:30:00.000Z"))).toBe(0); // 12 h 30 à Québec
    expect(await generateChantierNotifs(new Date("2030-06-10T00:30:00.000Z"))).toBe(0); // 20 h 30 à Québec
    expect(await generateChantierNotifs(new Date("2030-06-09T20:30:00.000Z"))).toBe(1); // 16 h 30 à Québec
    const job = await t.db.scheduledJob.findFirstOrThrow({ where: { type: "NOTIF_CHANTIER" } });
    expect((job.payload as { date: string }).date).toBe("2030-06-10");
    expect(await generateChantierNotifs(new Date("2030-06-09T21:00:00.000Z"))).toBe(0); // déjà créé
  });
});
