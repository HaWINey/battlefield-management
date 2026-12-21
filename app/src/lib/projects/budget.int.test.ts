import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * Budget interne d'un projet sur base JETABLE : repli sur l'estimation de la soumission acceptée même sans plan généré,
 * budget partiel (lignes mixtes), matériaux liés à la liste d'achat, synchro de Project.budget, isolation par entreprise.
 */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { prevuReelProjet } from "@/lib/prevu-reel";
import { ecrireBudgetProjet, lireBudgetProjet, synchroniserBudget } from "./budget";
import { revenuProjet } from "./revenu";
import { creerOrganisationTest, creerSoumission, resultat, type OrgTest } from "./fabrique-int-test";
import { option } from "./fabrique-test";

const ORG = "org_test_budget_interne";
const AUTRE = "org_test_budget_autre";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let autre: OrgTest;
let n = 0;

const COUTS = { mainOeuvre: 1495, repas: 90, fraisFixes: 1050, mobilisation: 0, trajet: 0, materiaux: 0, livraisons: 0, equipement: 0, sousTraitance: 0, forfaits: 0, contingence: 79.25, total: 2714.25 };
const foyer = () => resultat([{ ...option(1, { titre: "Manteau de foyer" }), couts: COUTS, planification: { jours: 3, joursAttente: 0, equipe: 1, heuresPersonne: 23, calendrier: [] } }]);

/** Projet converti à la main (aucun ProjectStart) avec sa soumission acceptée et son estimation. */
async function projet(o: OrgTest = t) {
  const client = await o.db.client.create({ data: { organizationId: o.orgId, name: `Client budget ${++n}` } });
  const p = await o.db.project.create({ data: { organizationId: o.orgId, name: `Projet budget ${n}`, clientId: client.id, status: "PLANIFIE", budget: new Prisma.Decimal(4000), responsableId: o.userId } });
  const q = await creerSoumission(o, foyer(), { projectId: p.id, clientId: client.id });
  return { id: p.id, numero: q.numero };
}
const article = (projectId: string, montant: number, statut = "A_ACHETER", o: OrgTest = t) =>
  o.db.shoppingItem.create({ data: { organizationId: o.orgId, projectId, origine: "MANUEL", description: `Article ${montant}`, quantite: new Prisma.Decimal(1), unite: "unité", montantEstime: new Prisma.Decimal(montant), modeApprovisionnement: "RAMASSAGE", statut } });

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Budget test");
  autre = await creerOrganisationTest(AUTRE, "Autre entreprise");
}, 60_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("repli sur la soumission", () => {
  it("projet SANS plan généré ni budget interne : le prévu vient de l'estimation de la soumission acceptée (plus de 0 partout)", async () => {
    const p = await projet();
    expect(await t.db.projectStart.count({ where: { projectId: p.id } })).toBe(0);
    const c = (await prevuReelProjet(p.id))!;
    expect(c.prevu).toMatchObject({ source: "soumission", soumission: p.numero, heures: 23, mainOeuvre: 1495, repas: 90, fraisFixes: 1050, autres: 79.25, coutTotal: 2714.25 });
    expect(c.prixVenduHT).toBe(4000);
    expect(c.margePrevue).toBe(1285.75);
    const b = (await lireBudgetProjet(p.id))!;
    expect(b.source).toBe(`soumission ${p.numero}`);
    expect(b.lignes.every((l) => l.source === "soumission" && l.interne === null)).toBe(true);
    // Sans budget interne, Project.budget n'est pas touché.
    expect(await synchroniserBudget(p.id)).toBeNull();
    expect(Number((await t.db.project.findUniqueOrThrow({ where: { id: p.id } })).budget)).toBe(4000);
  });
});

describe("budget interne", () => {
  it("budget partiel : lignes mixtes, coût prévu = postes budgétés, Project.budget synchronisé, marge sur le prix de vente", async () => {
    const p = await projet();
    const r = await ecrireBudgetProjet(p.id, [{ poste: "HEURES", heures: 15 }, { poste: "MAIN_OEUVRE", montant: 975 }, { poste: "LOCATION_CARBURANT", montant: 200, note: "essence" }]);
    if (!r.ok) throw new Error(r.error);
    const par = Object.fromEntries(r.budget.lignes.map((l) => [l.poste, l]));
    expect(r.budget.source).toBe("mixte");
    expect(par.HEURES).toMatchObject({ source: "budget", prevu: 15, soumission: 23, compte: false });
    expect(par.MAIN_OEUVRE).toMatchObject({ source: "budget", prevu: 975, interne: 975, soumission: 1495, compte: true });
    expect(par.LOCATION_CARBURANT).toMatchObject({ source: "budget", prevu: 200, note: "essence" });
    expect(par.REPAS).toMatchObject({ source: "soumission", prevu: 90, interne: null, compte: false });
    expect(par.FRAIS_FIXES).toMatchObject({ source: "soumission", prevu: 1050, compte: false });
    expect(r.budget.coutPrevu).toBe(1175);
    expect(r.budget.coutPrevuSoumission).toBe(2714.25);
    expect(r.budget.margePrevue).toBe(2825);
    expect(Number((await t.db.project.findUniqueOrThrow({ where: { id: p.id } })).budget)).toBe(1175);
    // Le prix de vente reste celui de la soumission acceptée, même si Project.budget vaut maintenant un coût.
    expect((await prevuReelProjet(p.id))!.prixVenduHT).toBe(4000);
  });

  it("null retire un poste (retour au repli) ; « remplacer » efface les postes non fournis ; poste inconnu ou en double refusé", async () => {
    const p = await projet();
    await ecrireBudgetProjet(p.id, [{ poste: "MAIN_OEUVRE", montant: 900 }, { poste: "REPAS", montant: 0 }, { poste: "MATERIAUX", montant: 300 }]);
    let b = (await ecrireBudgetProjet(p.id, [{ poste: "REPAS", montant: null }]) as { ok: true; budget: Awaited<ReturnType<typeof lireBudgetProjet>> }).budget!;
    expect(b.lignes.find((l) => l.poste === "REPAS")).toMatchObject({ source: "soumission", prevu: 90 });
    expect(b.coutPrevu).toBe(1200);
    b = (await ecrireBudgetProjet(p.id, [{ poste: "MATERIAUX", montant: 250 }], { remplacer: true }) as { ok: true; budget: typeof b }).budget!;
    expect(await t.db.budgetItem.count({ where: { projectId: p.id } })).toBe(1);
    expect(b.coutPrevu).toBe(250);
    expect(await ecrireBudgetProjet(p.id, [{ poste: "Matériaux" as never, montant: 1 }])).toMatchObject({ ok: false });
    expect(await ecrireBudgetProjet(p.id, [{ poste: "REPAS", montant: 1 }, { poste: "REPAS", montant: 2 }])).toMatchObject({ ok: false });
    expect(await ecrireBudgetProjet(p.id, [{ poste: "HEURES", montant: 5 }])).toMatchObject({ ok: false });
    expect(await t.db.budgetItem.count({ where: { projectId: p.id } })).toBe(1);
  });

  it("matériaux = liste d'achat + ajustement : le total suit quand on ajoute, modifie ou annule un article", async () => {
    const p = await projet();
    await article(p.id, 243.66);
    const a = await article(p.id, 100);
    await article(p.id, 999, "ANNULE");
    const r = await ecrireBudgetProjet(p.id, [{ poste: "HEURES", heures: 15 }, { poste: "MAIN_OEUVRE", montant: 975 }, { poste: "MATERIAUX", materiauxDepuisListeAchat: true, ajustement: 100 }, { poste: "LOCATION_CARBURANT", montant: 200 }]);
    if (!r.ok) throw new Error(r.error);
    expect(r.budget.lignes.find((l) => l.poste === "MATERIAUX")).toMatchObject({ source: "budget", prevu: 443.66, materiauxDepuisListeAchat: true, totalListeAchat: 343.66, ajustement: 100 });
    expect(r.budget.coutPrevu).toBe(1618.66);
    expect(r.budget.margePrevue).toBe(2381.34);
    expect(Number((await t.db.project.findUniqueOrThrow({ where: { id: p.id } })).budget)).toBe(1618.66);
    // Ajout d'un article : la lecture suit tout de suite, la synchro met Project.budget à jour.
    await article(p.id, 56.34);
    expect((await lireBudgetProjet(p.id))!.lignes.find((l) => l.poste === "MATERIAUX")!.prevu).toBe(500);
    expect(await synchroniserBudget(p.id)).toBe(1675);
    expect(Number((await t.db.project.findUniqueOrThrow({ where: { id: p.id } })).budget)).toBe(1675);
    // Modification puis annulation.
    await t.db.shoppingItem.update({ where: { id: a.id }, data: { montantEstime: new Prisma.Decimal(150) } });
    expect(await synchroniserBudget(p.id)).toBe(1725);
    await t.db.shoppingItem.update({ where: { id: a.id }, data: { statut: "ANNULE" } });
    expect(await synchroniserBudget(p.id)).toBe(1575);
    expect(Number((await t.db.budgetItem.findFirstOrThrow({ where: { projectId: p.id, poste: "MATERIAUX" } })).montantBudgete)).toBe(400);
  });
});

describe("revenu du projet (carte « Coûts réels du projet »)", () => {
  it("budget interne + soumission acceptée sans facture : revenu = sous-total de la soumission, jamais Project.budget ; même revenu pour la marge prévue", async () => {
    const p = await projet();
    await ecrireBudgetProjet(p.id, [{ poste: "MAIN_OEUVRE", montant: 975 }, { poste: "LOCATION_CARBURANT", montant: 200 }]);
    expect(Number((await t.db.project.findUniqueOrThrow({ where: { id: p.id } })).budget)).toBe(1175);
    const r = (await revenuProjet(p.id))!;
    expect(r).toMatchObject({ montant: 4000, source: "soumission", libelle: `soumission ${p.numero}` });
    // Rien de pointé ni d'acheté : coûts réels 0, donc marge réelle = revenu.
    const c = (await prevuReelProjet(p.id))!;
    expect(c.reel.coutTotal).toBe(0);
    expect(r.montant - c.reel.coutTotal).toBe(4000);
    expect(c.prixVenduHT).toBe(4000);
    expect((await lireBudgetProjet(p.id))!).toMatchObject({ prixVenteHT: 4000, coutPrevu: 1175, margePrevue: 2825 });
  });

  it("projet sans soumission acceptée ni facture : revenu 0, « aucune soumission acceptée », même si Project.budget est rempli", async () => {
    const client = await t.db.client.create({ data: { organizationId: t.orgId, name: "Sans soumission" } });
    const p = await t.db.project.create({ data: { organizationId: t.orgId, name: "Sans soumission", clientId: client.id, status: "PLANIFIE", budget: new Prisma.Decimal(5000) } });
    expect(await revenuProjet(p.id)).toMatchObject({ montant: 0, source: "aucune", libelle: "aucune soumission acceptée" });
    expect((await prevuReelProjet(p.id))!.prixVenduHT).toBeNull();
  });
});

describe("isolation par entreprise", () => {
  itVitest("une entreprise ne lit ni n'écrit le budget d'un projet d'une autre", async () => {
    const p = await avecOrganisation(ORG, async () => {
      const x = await projet();
      await ecrireBudgetProjet(x.id, [{ poste: "MATERIAUX", montant: 321 }]);
      return x;
    });
    await avecOrganisation(AUTRE, async () => {
      expect(await lireBudgetProjet(p.id)).toBeNull();
      expect(await ecrireBudgetProjet(p.id, [{ poste: "MATERIAUX", montant: 1 }])).toMatchObject({ ok: false, error: "Projet introuvable." });
      expect(await autre.db.budgetItem.count()).toBe(0);
      // Même poste sur un projet de l'autre entreprise : aucune collision, aucun mélange.
      const q = await projet(autre);
      await ecrireBudgetProjet(q.id, [{ poste: "MATERIAUX", montant: 50 }]);
      expect((await lireBudgetProjet(q.id))!.coutPrevu).toBe(50);
    });
    await avecOrganisation(ORG, async () => {
      expect((await lireBudgetProjet(p.id))!.coutPrevu).toBe(321);
      expect(await t.db.budgetItem.count({ where: { montantBudgete: new Prisma.Decimal(50) } })).toBe(0);
    });
  });
});
