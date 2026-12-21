/**
 * Étape 0 — invariants comptables sur une VRAIE base (jetable : scripts/tests-integration.sh).
 * R2 postEntry, R3 contrepassation, R4 trigger d'immuabilité, R5 balance globale.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, Prisma } from "@prisma/client";
import { CHART_ACCOUNTS, TAX_CODES, COMPTES } from "./chart";
import { postEntry, reverseEntry, PostingError } from "./posting";
import { postInvoiceTx, postPaymentRecuTx, postExpenseTx } from "./documents";
import { balanceVerification } from "./reports";
import { verifierInvariantsComptables } from "./invariants";
import { prismaPourOrg } from "@/lib/organisation/contexte";

// Étape 7, lot 3 : modèles comptables scopés → client enveloppé pour Exemple (organisation créée par la migration).
const ORG = "org_principale";
const brut = new PrismaClient();
const db = prismaPourOrg(brut, ORG);
const ids = new Map<string, string>();
const compte = (n: string) => ids.get(n)!;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  for (const a of CHART_ACCOUNTS) {
    const r = await db.account.upsert({
      where: { organizationId_numero: { organizationId: ORG, numero: a.numero } },
      update: {},
      create: { organizationId: ORG, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true },
    });
    ids.set(a.numero, r.id);
  }
  for (const t of TAX_CODES) {
    const link = (n?: string) => (n ? ids.get(n) ?? null : null);
    await db.taxCode.upsert({
      where: { organizationId_code: { organizationId: ORG, code: t.code } },
      update: {},
      create: {
        organizationId: ORG, code: t.code, nom: t.nom, tauxTps: t.tauxTps, tauxTvq: t.tauxTvq,
        compteTpsAPercevoirId: link(t.compteTpsAPercevoir), compteTpsCtiId: link(t.compteTpsCti),
        compteTvqAPercevoirId: link(t.compteTvqAPercevoir), compteTvqRtiId: link(t.compteTvqRti),
      },
    });
  }
});
afterAll(() => brut.$disconnect());

const produits = () => CHART_ACCOUNTS.find((a) => a.type === "PRODUITS" && (a.actif ?? true))!.numero;
const charges = () => CHART_ACCOUNTS.find((a) => a.type === "CHARGES" && (a.actif ?? true))!.numero;
const jour = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("R2 — postEntry", () => {
  it("R2 — refuse un déséquilibre d'un cent", async () => {
    await expect(postEntry(db, { date: jour("2026-03-01"), description: "x", lignes: [
      { accountId: compte(COMPTES.BANQUE), debit: "100.00" },
      { accountId: compte(produits()), credit: "99.99" },
    ] })).rejects.toThrow(/déséquilibrée/);
  });

  it("R2 — refuse une ligne débit ET crédit", async () => {
    await expect(postEntry(db, { date: jour("2026-03-01"), description: "x", lignes: [
      { accountId: compte(COMPTES.BANQUE), debit: "10", credit: "10" },
      { accountId: compte(produits()), credit: "10" },
    ] })).rejects.toThrow(PostingError);
  });

  it("R2 — refuse un compte inactif", async () => {
    const inactif = await db.account.create({ data: { organizationId: ORG, numero: "9999", nom: "Inactif", type: "CHARGES", soldeNormal: "DEBIT", actif: false } });
    await expect(postEntry(db, { date: jour("2026-03-01"), description: "x", lignes: [
      { accountId: inactif.id, debit: "10" },
      { accountId: compte(COMPTES.BANQUE), credit: "10" },
    ] })).rejects.toThrow(/inactif/);
  });

  it("R2 — refuse une date dans une période fermée (et la contrepassation aussi)", async () => {
    const e = await postEntry(db, { date: jour("2026-01-10"), description: "avant clôture", lignes: [
      { accountId: compte(COMPTES.BANQUE), debit: "5" },
      { accountId: compte(produits()), credit: "5" },
    ] });
    const cl = await db.periodClosing.create({ data: { organizationId: ORG, dateCloture: jour("2026-01-31") } });
    try {
      await expect(postEntry(db, { date: jour("2026-01-15"), description: "x", lignes: [
        { accountId: compte(COMPTES.BANQUE), debit: "5" },
        { accountId: compte(produits()), credit: "5" },
      ] })).rejects.toThrow(/Période fermée/);
      await expect(reverseEntry(db, e.id, { date: jour("2026-01-20") })).rejects.toThrow(/Période fermée/);
    } finally {
      await db.periodClosing.delete({ where: { id: cl.id } });
    }
  });

  it("L2B-14 — pièce du 30 nov. à 21 h (Québec) refusée si novembre est fermé ; celle du 1er déc. à 21 h datée du 1er à midi UTC", async () => {
    // Clôture comme closePeriod : fin du jour UTC (pièces à midi ou minuit UTC de leur jour de Québec).
    const cl = await db.periodClosing.create({ data: { organizationId: ORG, dateCloture: new Date("2025-11-30T23:59:59.999Z") } });
    try {
      // 30 nov. 2025 21 h à Québec = 1er déc. 02 h UTC : sans le jour comptable, elle passait dans décembre.
      await expect(postEntry(db, { date: new Date("2025-12-01T02:00:00Z"), description: "soir du 30", lignes: [
        { accountId: compte(COMPTES.BANQUE), debit: "3" },
        { accountId: compte(produits()), credit: "3" },
      ] })).rejects.toThrow(/Période fermée/);
      const e = await postEntry(db, { date: new Date("2025-12-02T02:00:00Z"), description: "soir du 1er", lignes: [
        { accountId: compte(COMPTES.BANQUE), debit: "3" },
        { accountId: compte(produits()), credit: "3" },
      ] });
      expect(e.date.toISOString()).toBe("2025-12-01T12:00:00.000Z");
    } finally {
      await db.periodClosing.delete({ where: { id: cl.id } });
    }
  });

  it("R2 — numérotation séquentielle sans trou sous concurrence", async () => {
    const une = () => postEntry(db, { date: jour("2026-04-01"), description: "concurrence", lignes: [
      { accountId: compte(COMPTES.BANQUE), debit: "1" },
      { accountId: compte(produits()), credit: "1" },
    ] });
    const r = await Promise.all(Array.from({ length: 8 }, une));
    const n = r.map((e) => Number(e.numero.slice(3))).sort((a, b) => a - b);
    expect(new Set(n).size).toBe(8);
    expect(n[7] - n[0]).toBe(7);
  });
});

describe("R3 — contrepassation", () => {
  it("R3 — crée les lignes miroir ; un 2e renversement ne crée rien de plus", async () => {
    const e = await postEntry(db, { date: jour("2026-05-01"), description: "à renverser", lignes: [
      { accountId: compte(COMPTES.BANQUE), debit: "42.50" },
      { accountId: compte(produits()), credit: "42.50" },
    ] });
    const r = await reverseEntry(db, e.id, { date: jour("2026-05-02") });
    expect(r.reversalOfId).toBe(e.id);
    const banque = r.lignes.find((l) => l.accountId === compte(COMPTES.BANQUE))!;
    expect(banque.credit.toFixed(2)).toBe("42.50");
    const encore = await reverseEntry(db, e.id);
    expect(encore.id).toBe(r.id);
    expect(await db.journalEntry.count({ where: { reversalOfId: e.id } })).toBe(1);
    await expect(reverseEntry(db, r.id)).rejects.toThrow(/ne se contrepasse pas/);
  });
});

describe("R4 — trigger d'immuabilité", () => {
  it("R4 — UPDATE SQL direct d'une ligne comptabilisée échoue", async () => {
    const e = await postEntry(db, { date: jour("2026-06-01"), description: "immuable", lignes: [
      { accountId: compte(COMPTES.BANQUE), debit: "7" },
      { accountId: compte(produits()), credit: "7" },
    ] });
    const ligne = e.lignes[0];
    await expect(db.$executeRaw`UPDATE "JournalLine" SET "debit" = 8 WHERE "id" = ${ligne.id}`).rejects.toThrow(/modification interdite/);
    await expect(db.$executeRaw`DELETE FROM "JournalLine" WHERE "id" = ${ligne.id}`).rejects.toThrow(/suppression interdite/);
    await expect(db.journalEntry.update({ where: { id: e.id }, data: { date: jour("2026-06-02") } })).rejects.toThrow(/modification interdite/);
    await expect(db.journalEntry.delete({ where: { id: e.id } })).rejects.toThrow(/suppression interdite/);
  });

  it("R4 — un brouillon reste modifiable et supprimable", async () => {
    const e = await postEntry(db, { date: jour("2026-06-01"), description: "brouillon", statut: "BROUILLON", lignes: [
      { accountId: compte(COMPTES.BANQUE), debit: "3" },
      { accountId: compte(produits()), credit: "2" },
    ] });
    await db.journalLine.update({ where: { id: e.lignes[1].id }, data: { credit: new Prisma.Decimal(3) } });
    await db.journalEntry.delete({ where: { id: e.id } });
  });

  it("R4 — supprimer un projet relié à une ligne comptabilisée reste permis (SET NULL)", async () => {
    const client = await db.client.create({ data: { organizationId: ORG, name: "Client R4" } });
    const projet = await db.project.create({ data: { organizationId: "org_principale", name: "Projet R4", clientId: client.id } as Prisma.ProjectUncheckedCreateInput });
    const e = await postEntry(db, { date: jour("2026-06-03"), description: "projet", lignes: [
      { accountId: compte(COMPTES.BANQUE), debit: "9", projectId: projet.id },
      { accountId: compte(produits()), credit: "9", projectId: projet.id },
    ] });
    await db.project.delete({ where: { id: projet.id } });
    const l = await db.journalLine.findMany({ where: { journalEntryId: e.id } });
    expect(l.every((x) => x.projectId === null)).toBe(true);
  });
});

describe("R5 — invariants", () => {
  it("R5 — facture + paiement + dépense → balance globale = 0, soldes des rapports = soldes des lignes", async () => {
    const client = await db.client.create({ data: { organizationId: ORG, name: "Client R5" } });
    const tps = await db.taxCode.findUniqueOrThrow({ where: { organizationId_code: { organizationId: ORG, code: "TPS_TVQ" } } });
    const inv = await db.invoice.create({ data: {
      organizationId: ORG, numero: "FAC-R5", clientId: client.id, statut: "ENVOYEE", date: jour("2026-07-01"),
      sousTotal: 1000, tps: 50, tvq: 99.75, total: 1149.75,
      lignes: { create: [{ organizationId: ORG, description: "Travaux", quantite: 1, prixUnitaire: 1000, montant: 1000, compteProduitId: compte(produits()), taxCodeId: tps.id }] },
    } });
    const pay = await db.payment.create({ data: { organizationId: ORG, numero: "PAY-R5", sens: "RECU", date: jour("2026-07-05"), montant: 1149.75, compteBanqueId: compte(COMPTES.BANQUE), invoiceId: inv.id } });
    const dep = await db.expense.create({ data: {
      organizationId: ORG, numero: "DEP-R5", date: jour("2026-07-06"), compteId: compte(charges()), montant: 200, tps: 10, tvq: 19.95, total: 229.95,
      taxCodeId: tps.id, compteBanqueId: compte(COMPTES.BANQUE),
    } });
    await db.$transaction(async (tx) => {
      await postInvoiceTx(tx, inv.id);
      await postPaymentRecuTx(tx, pay.id);
      await postExpenseTx(tx, dep.id);
    });
    const bv = await balanceVerification(db);
    expect(bv.equilibre).toBe(true);
    const inv5 = await verifierInvariantsComptables(db);
    expect(inv5.ecarts).toEqual([]);
    expect(inv5.balanceGlobale).toBe("0.00");
  });
});
