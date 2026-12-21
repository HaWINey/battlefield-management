import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * Lot 8.1 — facturation par versements sur base JETABLE : plan depuis les modalités de la soumission acceptée, facture
 * BROUILLON par versement (compte de produit, taxes, projet), idempotence, facture annulée = versement libéré, avenant
 * accepté sur le dernier versement, isolation par entreprise. Rien n'est comptabilisé (aucune écriture).
 */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { facturesVersementSoumission, modifierRetenueProjet, planVersements, preparerFactureAvenant, preparerFactureRetenue, preparerFactureVersement } from "./versements";
import { creerOrganisationTest, creerSoumission, optionPave, resultat, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_versements";
const AUTRE = "org_test_versements_autre";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let autre: OrgTest;
let n = 0;

async function plan(o: OrgTest) {
  await o.db.account.create({ data: { organizationId: o.orgId, numero: "4000", nom: "Revenus de travaux", type: "PRODUITS", soldeNormal: "CREDIT" } });
  await o.db.taxCode.create({ data: { organizationId: o.orgId, code: "TPS_TVQ", nom: "TPS + TVQ", tauxTps: new Prisma.Decimal(0.05), tauxTvq: new Prisma.Decimal(0.09975) } });
}

/** Projet + soumission acceptée : 4 000 $ HT, 4 599 $ TTC, versements 25 / 75 (fabrique). */
async function projet(o: OrgTest = t, versements?: number[]) {
  const client = await o.db.client.create({ data: { organizationId: o.orgId, name: `Client vers ${++n}` } });
  const p = await o.db.project.create({ data: { organizationId: o.orgId, name: `Projet vers ${n}`, clientId: client.id, status: "PLANIFIE", dateDebut: new Date("2026-12-07T00:00:00Z"), dateFin: new Date("2026-12-17T00:00:00Z") } });
  const q = await creerSoumission(o, resultat([optionPave(1, o.vendorId)]), { projectId: p.id, clientId: client.id, signedAt: new Date("2026-11-30T15:00:00Z") });
  if (versements) await o.db.quote.update({ where: { id: q.quoteId }, data: { aiDraft: { draft: { versements } } } });
  return { id: p.id, numero: q.numero, quoteId: q.quoteId };
}

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Versements test");
  autre = await creerOrganisationTest(AUTRE, "Autre entreprise");
  await avecOrganisation(ORG, () => plan(t));
  await avecOrganisation(AUTRE, () => plan(autre));
}, 60_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("plan des versements", () => {
  it("25 / 75 de la soumission acceptée : montants, dates, états", async () => {
    const p = await projet();
    const r = (await planVersements(p.id))!;
    expect(r.numero).toBe(p.numero);
    expect(r.versements.map((v) => [v.libelle, v.pourcentage, v.montantHT, v.montantTTC, v.prevuLe, v.etat])).toEqual([
      ["Dépôt à la signature", 25, 1000, 1149.75, "2026-11-30", "a_facturer"],
      ["Fin des travaux", 75, 3000, 3449.25, "2026-12-17", "a_facturer"],
    ]);
    expect(r.totalTTC).toBe(4599);
  });

  it("avenant ACCEPTÉ : ajouté au dernier versement ; avenant en brouillon ignoré", async () => {
    const p = await projet(t, [30, 30, 40]);
    await t.db.changeOrder.create({ data: { organizationId: t.orgId, projectId: p.id, numero: `AV-${n}-1`, description: "Bordure", montant: new Prisma.Decimal(200), status: "ACCEPTE" } });
    await t.db.changeOrder.create({ data: { organizationId: t.orgId, projectId: p.id, numero: `AV-${n}-2`, description: "Idée", montant: new Prisma.Decimal(999), status: "BROUILLON" } });
    const r = (await planVersements(p.id))!;
    expect(r.versements.map((v) => v.montantHT)).toEqual([1200, 1200, 1800]);
    expect(r.versements.map((v) => v.prevuLe)).toEqual(["2026-11-30", "2026-12-12", "2026-12-17"]);
    expect(r.totalTTC).toBe(4828.95);
  });
});

describe("préparer la facture d'un versement", () => {
  it("BROUILLON au bon compte, aux bonnes taxes, rattaché au projet, aucune écriture ; idempotent", async () => {
    const p = await projet();
    const avant = await t.db.journalEntry.count();
    const r = await preparerFactureVersement(p.id, 1, t.userId);
    expect(r).toMatchObject({ ok: true, existante: false });
    const id = (r as { id: string }).id;
    const f = await t.db.invoice.findUniqueOrThrow({ where: { id }, include: { lignes: { include: { compteProduit: true, taxCode: true } } } });
    expect(f).toMatchObject({ statut: "BROUILLON", projectId: p.id, quoteId: null, notes: `Versement 1 de 2 (25 %) — soumission ${p.numero}.` });
    expect([Number(f.sousTotal), Number(f.tps), Number(f.tvq), Number(f.total)]).toEqual([1000, 50, 99.75, 1149.75]);
    expect(f.numero).toMatch(/^FAC-\d{6}$/);
    expect(f.lignes).toHaveLength(1);
    expect(f.lignes[0]).toMatchObject({ description: `Versement 1 de 2 (25 %) — soumission ${p.numero}`, projectId: p.id });
    expect(f.lignes[0].compteProduit.numero).toBe("4000");
    expect(f.lignes[0].taxCode?.code).toBe("TPS_TVQ");
    expect(await t.db.journalEntry.count()).toBe(avant);

    // Idempotent : la même facture, pas une deuxième.
    expect(await preparerFactureVersement(p.id, 1, t.userId)).toMatchObject({ ok: true, id, existante: true });
    const deux = await Promise.all([preparerFactureVersement(p.id, 2, t.userId), preparerFactureVersement(p.id, 2, t.userId)]);
    expect(deux[0].ok && deux[1].ok && (deux[0] as { id: string }).id === (deux[1] as { id: string }).id).toBe(true);
    expect(await t.db.invoice.count({ where: { projectId: p.id } })).toBe(2);

    const plan2 = (await planVersements(p.id))!;
    expect(plan2.versements.map((v) => [v.etat, v.facture?.statut])).toEqual([["facture", "BROUILLON"], ["facture", "BROUILLON"]]);
  });

  it("facture ANNULÉE : le versement est libéré ; facture PAYÉE : versement payé", async () => {
    const p = await projet();
    const r = (await preparerFactureVersement(p.id, 1, null)) as { id: string };
    await t.db.invoice.update({ where: { id: r.id }, data: { statut: "ANNULEE" } });
    expect((await planVersements(p.id))!.versements[0].etat).toBe("a_facturer");
    const r2 = (await preparerFactureVersement(p.id, 1, null)) as { id: string; existante: boolean };
    expect(r2.id).not.toBe(r.id);
    await t.db.invoice.update({ where: { id: r2.id }, data: { statut: "PAYEE" } });
    expect((await planVersements(p.id))!.versements[0].etat).toBe("paye");
  });

  it("refus : rang inconnu, soumission déjà facturée en entier, projet sans soumission acceptée", async () => {
    const p = await projet();
    expect(await preparerFactureVersement(p.id, 3, null)).toMatchObject({ ok: false });
    const client = await t.db.project.findUniqueOrThrow({ where: { id: p.id }, select: { clientId: true } });
    await t.db.invoice.create({ data: { organizationId: t.orgId, numero: `FAC-T-${n}`, clientId: client.clientId, quoteId: p.quoteId, statut: "BROUILLON" } });
    expect(await preparerFactureVersement(p.id, 1, null)).toMatchObject({ ok: false, error: expect.stringMatching(/facturée en entier/) });
    const vide = await t.db.project.create({ data: { organizationId: t.orgId, name: "Sans soumission", clientId: client.clientId } });
    expect(await planVersements(vide.id)).toBeNull();
    expect(await preparerFactureVersement(vide.id, 1, null)).toMatchObject({ ok: false });
  });

  it("isolation : le projet d'une autre entreprise est introuvable", async () => {
    const x = await avecOrganisation(AUTRE, () => projet(autre));
    expect(await planVersements(x.id)).toBeNull();
    expect(await preparerFactureVersement(x.id, 1, null)).toMatchObject({ ok: false });
  });
});

describe("L6-07 — échéancier unique (avenants à part, retenue)", () => {
  it("facture liée par champs ; avenant facturé à part sort du dernier versement ; avenant déjà compris = refusé", async () => {
    const p = await projet();
    const r1 = (await preparerFactureVersement(p.id, 1, null)) as { id: string };
    const f1 = await t.db.invoice.findUniqueOrThrow({ where: { id: r1.id } });
    expect([f1.versementQuoteId, f1.versementRang, f1.changeOrderId]).toEqual([p.quoteId, 1, null]);

    const av = await t.db.changeOrder.create({ data: { organizationId: t.orgId, projectId: p.id, numero: `AV-${n}-A`, description: "Bordure", montant: new Prisma.Decimal(200), status: "ACCEPTE" } });
    const ra = await preparerFactureAvenant(p.id, av.id, null);
    expect(ra).toMatchObject({ ok: true, existante: false });
    const fa = await t.db.invoice.findUniqueOrThrow({ where: { id: (ra as { id: string }).id } });
    expect([fa.changeOrderId, fa.statut, Number(fa.sousTotal), fa.versementQuoteId]).toEqual([av.id, "BROUILLON", 200, null]);
    expect(await preparerFactureAvenant(p.id, av.id, null)).toMatchObject({ ok: true, id: fa.id, existante: true });
    let plan = (await planVersements(p.id))!;
    expect(plan.versements[1].montantHT).toBe(3000);
    expect(plan.lignesAvenants.map((a) => [a.id, a.mode, a.etat])).toEqual([[av.id, "a_part", "facture"]]);
    expect(plan.totalHT).toBe(4200);

    // Avenant compris dans le dernier versement, puis le dernier versement facturé : plus de facture à part.
    const av2 = await t.db.changeOrder.create({ data: { organizationId: t.orgId, projectId: p.id, numero: `AV-${n}-B`, description: "Marche", montant: new Prisma.Decimal(100), status: "ACCEPTE" } });
    const r2 = (await preparerFactureVersement(p.id, 2, null)) as { id: string };
    expect(Number((await t.db.invoice.findUniqueOrThrow({ where: { id: r2.id } })).sousTotal)).toBe(3100);
    expect(await preparerFactureAvenant(p.id, av2.id, null)).toMatchObject({ ok: false, error: expect.stringMatching(/déjà compris/) });
    plan = (await planVersements(p.id))!;
    expect(plan.lignesAvenants.find((a) => a.id === av2.id)).toMatchObject({ mode: "dernier", etat: "facture" });
    expect(plan.encaissement).toMatchObject({ encaisse: 0, paye: false });
  });

  it("retenue 10 % : versements nets, libération après tous les versements, retenue figée ensuite ; aucune écriture", async () => {
    const p = await projet();
    const avant = await t.db.journalEntry.count();
    expect(await modifierRetenueProjet(p.id, 10)).toMatchObject({ ok: true, avant: 0, retenuePct: 10 });
    expect(await modifierRetenueProjet(p.id, 25)).toMatchObject({ ok: false });
    expect(await preparerFactureRetenue(p.id, null, null)).toMatchObject({ ok: false, error: expect.stringMatching(/après tous les versements/) });
    const r1 = (await preparerFactureVersement(p.id, 1, null)) as { id: string };
    expect(Number((await t.db.invoice.findUniqueOrThrow({ where: { id: r1.id } })).sousTotal)).toBe(900);
    expect(await modifierRetenueProjet(p.id, 5)).toMatchObject({ ok: false, error: expect.stringMatching(/figée/) });
    await preparerFactureVersement(p.id, 2, null);
    const rl = await preparerFactureRetenue(p.id, null, null);
    expect(rl).toMatchObject({ ok: true, existante: false });
    const fl = await t.db.invoice.findUniqueOrThrow({ where: { id: (rl as { id: string }).id } });
    expect([Number(fl.sousTotal), fl.versementQuoteId, fl.versementRang, fl.notes]).toEqual([400, p.quoteId, 0, `Libération de la retenue de garantie (10 %) — soumission ${p.numero}.`]);
    expect(await preparerFactureRetenue(p.id, null, null)).toMatchObject({ ok: true, id: fl.id, existante: true });
    const plan = (await planVersements(p.id))!;
    expect(plan.retenues[0]).toMatchObject({ ht: 400, etat: "facture" });
    expect(await facturesVersementSoumission(t.db, { numero: p.numero, projectId: p.id })).toHaveLength(3);
    expect(await t.db.journalEntry.count()).toBe(avant);
  });
});
