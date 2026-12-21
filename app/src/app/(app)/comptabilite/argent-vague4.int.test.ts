/**
 * Lot 2b, vague 4 « argent » (L2B-16, 18, 21, 22, 23, 28, 29) sur une VRAIE base (jetable : scripts/tests-integration.sh).
 * Chaque écriture créée est vérifiée : équilibre débit = crédit, comptes touchés, contrepassation.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const UID = vi.hoisted(() => "utilisateur-test-l2b-v4");
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: UID, role: "ADMIN", name: "Comptable test", orgId: "org_principale" } }), authBrut: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
// Banque privée chez Exemple (l'admin seulement) : ouverte pour l'utilisateur de test.
const BANQUE = vi.hoisted(() => ({ acces: true }));
vi.mock("@/lib/finances-privees/verrou", async (orig) => ({ ...(await orig<typeof import("@/lib/finances-privees/verrou")>()), peutVoirBanqueDe: () => true, accesBanqueCourant: async () => BANQUE.acces }));

import { Prisma } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { CHART_ACCOUNTS, COMPTES, TAX_CODES } from "@/lib/accounting/chart";
import { nextSequence, postEntry, reverseEntry } from "@/lib/accounting/posting";
import { encaisserFactureTx, postAmortissementTx, postInvoiceTx, postPaymentRecuTx } from "@/lib/accounting/documents";
import { ageClients } from "@/lib/accounting/reports";
import { lier } from "@/lib/banque/rapprochement";
import { facturesVersementSoumission, refVersement, resteAFacturer } from "@/lib/projects/versements";
import { creerOrganisationTest } from "@/lib/projects/fabrique-int-test";
import { createExpense, creerFactureDepuisDevis, deleteExpense, updateExpense } from "./actions";
import { creerDepenseDepuisTransaction } from "./banque/rapprochement-actions";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
const comptes = new Map<string, string>();
const compte = (n: string) => comptes.get(n)!;
const jour = (iso: string) => new Date(`${iso}T12:00:00Z`);
const dansOrg = <T,>(fn: () => Promise<T>) => avecOrganisation(ORG, fn);
let taxeQc = "";
let n = 0;

async function semerPlan(orgId: string, map: Map<string, string>) {
  const d = prismaPourOrg(prisma, orgId);
  for (const a of CHART_ACCOUNTS) {
    const r = await d.account.upsert({
      where: { organizationId_numero: { organizationId: orgId, numero: a.numero } },
      update: {},
      create: { organizationId: orgId, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true },
    });
    map.set(a.numero, r.id);
  }
  for (const t of TAX_CODES) {
    const link = (x?: string) => (x ? map.get(x) ?? null : null);
    await d.taxCode.upsert({
      where: { organizationId_code: { organizationId: orgId, code: t.code } },
      update: {},
      create: {
        organizationId: orgId, code: t.code, nom: t.nom, tauxTps: t.tauxTps, tauxTvq: t.tauxTvq,
        compteTpsAPercevoirId: link(t.compteTpsAPercevoir), compteTpsCtiId: link(t.compteTpsCti),
        compteTvqAPercevoirId: link(t.compteTvqAPercevoir), compteTvqRtiId: link(t.compteTvqRti),
      },
    });
  }
}

/** Écriture équilibrée : Σ débits = Σ crédits, et renvoie les montants nets par compte (débit − crédit). */
async function ecritureEquilibree(entryId: string) {
  const lignes = await db.journalLine.findMany({ where: { journalEntryId: entryId } });
  const deb = lignes.reduce((s, l) => s.plus(l.debit), new Prisma.Decimal(0));
  const cre = lignes.reduce((s, l) => s.plus(l.credit), new Prisma.Decimal(0));
  expect(deb.toFixed(2)).toBe(cre.toFixed(2));
  const net = new Map<string, string>();
  for (const l of lignes) net.set(l.accountId, new Prisma.Decimal(net.get(l.accountId) ?? 0).plus(l.debit).minus(l.credit).toFixed(2));
  return net;
}

const charge = () => CHART_ACCOUNTS.find((a) => a.type === "CHARGES" && (a.actif ?? true))!.numero;
const produit = () => CHART_ACCOUNTS.find((a) => a.type === "PRODUITS" && (a.actif ?? true))!.numero;

async function compteBancaire() {
  return db.bankAccount.create({ data: { organizationId: ORG, nom: `Compte test ${++n}`, accountId: compte(COMPTES.BANQUE) } });
}

async function factureEnvoyee(total: number, date = "2026-09-01") {
  const client = await db.client.create({ data: { organizationId: ORG, name: `Client vague 4 ${++n}` } });
  return db.$transaction(async (tx) => {
    const seq = await nextSequence(tx, "invoice", ORG);
    const inv = await tx.invoice.create({
      data: {
        organizationId: ORG, numero: `FAC-${String(seq).padStart(6, "0")}`, clientId: client.id, statut: "ENVOYEE", date: jour(date),
        sousTotal: total, tps: 0, tvq: 0, total,
        lignes: { create: [{ organizationId: ORG, description: "Travaux", quantite: 1, prixUnitaire: total, montant: total, compteProduitId: compte(produit()) }] },
      },
    });
    await postInvoiceTx(tx, inv.id, { organizationId: ORG });
    return inv;
  });
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await semerPlan(ORG, comptes);
  taxeQc = (await db.taxCode.findUniqueOrThrow({ where: { organizationId_code: { organizationId: ORG, code: "TPS_TVQ" } } })).id;
  await prismaPlateforme.user.upsert({
    where: { id: UID },
    update: {},
    create: { id: UID, email: "l2b-v4@test.local", name: "Comptable test", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: ORG, role: "ADMIN" }] } },
  });
}, 60_000);
afterAll(() => prisma.$disconnect());

describe("L2B-21 — une pièce ne se comptabilise jamais deux fois", () => {
  it("deux comptabilisations simultanées de la même pièce → une seule écriture", async () => {
    const sourceId = `l2b21-${Date.now()}`;
    const une = () => postEntry(db, { date: jour("2026-09-02"), description: "pièce concurrente", sourceType: "DEPENSE", sourceId, lignes: [
      { accountId: compte(charge()), debit: "12.34" },
      { accountId: compte(COMPTES.BANQUE), credit: "12.34" },
    ] });
    const r = await Promise.all([une(), une(), une()]);
    expect(new Set(r.map((e) => e.id)).size).toBe(1);
    expect(await db.journalEntry.count({ where: { sourceType: "DEPENSE", sourceId } })).toBe(1);
    await ecritureEquilibree(r[0].id);
  });
});

describe("L2B-16 — dépense rapprochée : le relevé suit", () => {
  it("dépense liée supprimée → contrepassée, transaction « À classer » ; modification du total refusée tant qu'elle est liée", async () => {
    const r = await dansOrg(() => createExpense({ date: "2026-09-03", compteId: compte(charge()), montant: 100, taxCodeId: taxeQc, compteBanqueId: compte(COMPTES.BANQUE), note: "L2B-16" }));
    expect(r.ok).toBe(true);
    const exp = await db.expense.findUniqueOrThrow({ where: { id: r.id! } });
    expect(exp.total.toFixed(2)).toBe("114.98");
    const ba = await compteBancaire();
    const t = await db.bankTransaction.create({ data: { organizationId: ORG, bankAccountId: ba.id, date: jour("2026-09-04"), description: "ACHAT TEST L2B-16", montant: new Prisma.Decimal(-114.98) } });
    await lier(db, t.id, "EXPENSE", exp.id, false);

    // Plan 20 (banque privée) : sans accès à la banque, une dépense rapprochée ne se modifie ni ne se supprime ; rien ne bouge.
    BANQUE.acces = false;
    const sansAcces = await dansOrg(() => deleteExpense(exp.id));
    BANQUE.acces = true;
    expect(sansAcces.ok).toBe(false);
    expect(sansAcces.error).toMatch(/accès à la banque/);
    expect(await db.expense.count({ where: { id: exp.id } })).toBe(1);
    expect((await db.bankTransaction.findUniqueOrThrow({ where: { id: t.id } })).lienId).toBe(exp.id);
    expect(await db.journalEntry.count({ where: { sourceType: "CONTREPASSATION", sourceId: exp.id } })).toBe(0);

    // Total changé (115,00 ≠ 114,98) → refus, rien ne bouge.
    const refus = await dansOrg(() => updateExpense(exp.id, { date: "2026-09-03", compteId: compte(charge()), montant: 100, tps: 5, tvq: 10, compteBanqueId: compte(COMPTES.BANQUE) }));
    expect(refus.ok).toBe(false);
    expect(refus.error).toMatch(/rapprochée d'un relevé de 114,98 \$/);
    expect(await db.journalEntry.count({ where: { sourceType: "CONTREPASSATION", sourceId: exp.id } })).toBe(0);

    // Même total (autre compte de charge) → permis : contrepassation + nouvelle écriture, le relevé pointe la nouvelle.
    const ok = await dansOrg(() => updateExpense(exp.id, { date: "2026-09-03", compteId: compte(charge()), montant: 100, tps: 5, tvq: 9.98, compteBanqueId: compte(COMPTES.BANQUE), note: "corrigée" }));
    expect(ok.ok).toBe(true);
    const active = await db.journalEntry.findFirstOrThrow({ where: { sourceType: "DEPENSE", sourceId: exp.id, reversedBy: null } });
    expect((await db.bankTransaction.findUniqueOrThrow({ where: { id: t.id } })).journalEntryId).toBe(active.id);

    const del = await dansOrg(() => deleteExpense(exp.id));
    expect(del.ok).toBe(true);
    const apres = await db.bankTransaction.findUniqueOrThrow({ where: { id: t.id } });
    expect(apres).toMatchObject({ statut: "A_CLASSER", lienType: null, lienId: null, rapproche: false, journalEntryId: null });

    // Journal : chaque écriture DEPENSE est contrepassée, chaque écriture est équilibrée, et la banque revient à zéro.
    const depenses = await db.journalEntry.findMany({ where: { sourceType: "DEPENSE", sourceId: exp.id }, include: { reversedBy: true } });
    expect(depenses).toHaveLength(2);
    expect(depenses.every((e) => e.reversedBy)).toBe(true);
    let banque = new Prisma.Decimal(0);
    for (const e of [...depenses, ...depenses.map((x) => x.reversedBy!)]) {
      const net = await ecritureEquilibree(e.id);
      banque = banque.plus(net.get(compte(COMPTES.BANQUE)) ?? 0);
    }
    expect(banque.toFixed(2)).toBe("0.00");
  });
});

describe("L2B-22 — dépense créée depuis le relevé", () => {
  it("TTC 113,00 $ → dépense au total exact, écriture équilibrée ; deux clics → une seule dépense", async () => {
    const ba = await compteBancaire();
    const t = await db.bankTransaction.create({ data: { organizationId: ORG, bankAccountId: ba.id, date: jour("2026-09-05"), description: "QUINCAILLERIE TEST L2B22", montant: new Prisma.Decimal(-113) } });
    const [a, b] = await dansOrg(() => Promise.all([
      creerDepenseDepuisTransaction(t.id, { compteId: compte(charge()), taxCodeId: taxeQc }),
      creerDepenseDepuisTransaction(t.id, { compteId: compte(charge()), taxCodeId: taxeQc }),
    ]));
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const id = (a.ok ? a.id : b.id)!;
    const exp = await db.expense.findUniqueOrThrow({ where: { id } });
    expect(exp.total.toFixed(2)).toBe("113.00");
    expect(exp.montant.plus(exp.tps).plus(exp.tvq).toFixed(2)).toBe("113.00");
    expect(exp.tps.toFixed(2)).toBe(exp.montant.times(0.05).toDecimalPlaces(2).toFixed(2));
    const lie = await db.bankTransaction.findUniqueOrThrow({ where: { id: t.id } });
    expect(lie).toMatchObject({ statut: "LIE", lienType: "EXPENSE", lienId: id });
    const entry = await db.journalEntry.findFirstOrThrow({ where: { sourceType: "DEPENSE", sourceId: id } });
    expect(lie.journalEntryId).toBe(entry.id);
    const net = await ecritureEquilibree(entry.id);
    expect(net.get(compte(COMPTES.BANQUE))).toBe("-113.00");
    expect(await db.expense.count({ where: { note: { contains: "QUINCAILLERIE TEST L2B22" } } })).toBe(1);
    // 3e clic, après coup : refusé.
    const c = await dansOrg(() => creerDepenseDepuisTransaction(t.id, { compteId: compte(charge()) }));
    expect(c.ok).toBe(false);
  });
});

describe("L2B-18 — pas de facture à 100 % par-dessus les versements", () => {
  it("acompte facturé → facturer le devis est refusé ; reste à facturer = total − versements", async () => {
    const client = await db.client.create({ data: { organizationId: ORG, name: "Client L2B-18" } });
    const p = await db.project.create({ data: { organizationId: ORG, name: "Projet L2B-18", clientId: client.id, status: "PLANIFIE" } });
    const numero = `SOU-2099-${String(Date.now()).slice(-6)}`;
    const q = await db.quote.create({
      data: { organizationId: ORG, numero, status: "ACCEPTE", signedAt: new Date(), clientId: client.id, projectId: p.id, sousTotal: new Prisma.Decimal(1000), total: new Prisma.Decimal(1149.75) },
    });
    expect(await facturesVersementSoumission(db, q)).toEqual([]);
    const ref = refVersement(1, 2, 30, numero);
    await db.invoice.create({
      data: {
        organizationId: ORG, numero: `FAC-L2B18-${++n}`, clientId: client.id, projectId: p.id, statut: "BROUILLON", notes: `${ref}.`, date: jour("2026-09-06"),
        sousTotal: 300, tps: 15, tvq: 29.93, total: 344.93,
        lignes: { create: [{ organizationId: ORG, description: ref, quantite: 1, prixUnitaire: 300, montant: 300, compteProduitId: compte(produit()), projectId: p.id }] },
      },
    });
    const versements = await facturesVersementSoumission(db, q);
    expect(versements).toHaveLength(1);
    expect(resteAFacturer(1149.75, versements)).toBe(804.82);

    const r = await dansOrg(() => creerFactureDepuisDevis(q.id));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/échéancier des versements/);
    expect(await db.invoice.count({ where: { quoteId: q.id } })).toBe(0);
  });

  it("reste à facturer jamais négatif", () => {
    expect(resteAFacturer(100, [{ total: 60 }, { total: 60 }])).toBe(0);
  });
});

describe("L2B-23 — virement qui paie deux factures : tout ou rien", () => {
  it("2e facture refusée → aucun paiement, aucune écriture", async () => {
    const f1 = await factureEnvoyee(100);
    const f2 = await factureEnvoyee(50);
    await db.invoice.update({ where: { id: f2.id }, data: { statut: "PAYEE" } });
    await expect(db.$transaction(async (tx) => {
      await encaisserFactureTx(tx, { invoiceId: f1.id, montant: 100, compteBanqueId: compte(COMPTES.BANQUE), date: "2026-09-07", organizationId: ORG });
      await encaisserFactureTx(tx, { invoiceId: f2.id, montant: 50, compteBanqueId: compte(COMPTES.BANQUE), date: "2026-09-07", organizationId: ORG });
    })).rejects.toThrow(/déjà payée/);
    expect(await db.payment.count({ where: { invoiceId: { in: [f1.id, f2.id] } } })).toBe(0);
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f1.id } })).statut).toBe("ENVOYEE");
  });

  it("deux factures acceptées → deux paiements, écritures Dr banque / Cr clients équilibrées, factures PAYÉES", async () => {
    const f1 = await factureEnvoyee(100);
    const f2 = await factureEnvoyee(50);
    const ids = await db.$transaction(async (tx) => [
      await encaisserFactureTx(tx, { invoiceId: f1.id, montant: 100, compteBanqueId: compte(COMPTES.BANQUE), date: "2026-09-08", organizationId: ORG }),
      await encaisserFactureTx(tx, { invoiceId: f2.id, montant: 50, compteBanqueId: compte(COMPTES.BANQUE), date: "2026-09-08", organizationId: ORG }),
    ]);
    expect(ids).toHaveLength(2);
    for (const [id, m] of [[ids[0], "100.00"], [ids[1], "50.00"]] as const) {
      const e = await db.journalEntry.findFirstOrThrow({ where: { sourceType: "PAIEMENT_RECU", sourceId: id } });
      const net = await ecritureEquilibree(e.id);
      expect(net.get(compte(COMPTES.BANQUE))).toBe(m);
      expect(net.get(compte(COMPTES.CLIENTS))).toBe(`-${m}`);
    }
    const statuts = await db.invoice.findMany({ where: { id: { in: [f1.id, f2.id] } }, select: { statut: true } });
    expect(statuts.every((s) => s.statut === "PAYEE")).toBe(true);
  });
});

describe("L2B-29 — amortissement après correction", () => {
  it("dotation contrepassée puis refaite : le cumul ignore la dotation annulée ; libellé du mois de Québec", async () => {
    const asset = await db.fixedAsset.create({
      data: {
        organizationId: ORG, nom: `Machine L2B-29 ${++n}`, coutAcquisition: new Prisma.Decimal(10000), dateAcquisition: jour("2026-01-01"),
        methodeAmortissement: "DEGRESSIF", tauxOuDuree: new Prisma.Decimal(0.12), valeurResiduelle: new Prisma.Decimal(0),
        compteActifId: compte("1520"), compteAmortCumuleId: compte("1525"), compteDotationId: compte("6500"),
      },
    });
    // 31 janvier 21 h à Québec (= 1er février UTC) : dotation de JANVIER.
    const e1 = await db.$transaction((tx) => postAmortissementTx(tx, asset.id, new Date("2026-02-01T02:00:00Z"), { organizationId: ORG }));
    expect(e1.description).toContain("(2026-01)");
    expect(e1.sourceId).toBe(`${asset.id}:2026-01`);
    const net1 = await ecritureEquilibree(e1.id);
    expect(net1.get(compte("6500"))).toBe("100.00"); // 10 000 × 12 % ÷ 12
    expect(net1.get(compte("1525"))).toBe("-100.00");

    const rev = await reverseEntry(db, e1.id, { date: jour("2026-02-02") });
    const netRev = await ecritureEquilibree(rev.id);
    expect(netRev.get(compte("1525"))).toBe("100.00");

    // Refaite : 100 $ (cumul = 0 après la contrepassation), pas 99 $ (cumul qui comptait la dotation annulée).
    const e2 = await db.$transaction((tx) => postAmortissementTx(tx, asset.id, jour("2026-01-31"), { organizationId: ORG }));
    expect(e2.id).not.toBe(e1.id);
    const net2 = await ecritureEquilibree(e2.id);
    expect(net2.get(compte("6500"))).toBe("100.00");
  });
});

describe("L2B-28 — âge des comptes « au » une date", () => {
  const ORG2 = "org_test_v4_ages";
  const c2 = new Map<string, string>();
  const db2 = () => prismaPourOrg(prisma, ORG2);

  async function facture2(total: number, date: string) {
    const client = await db2().client.create({ data: { organizationId: ORG2, name: `Client âge ${++n}` } });
    return db2().$transaction(async (tx) => {
      const inv = await tx.invoice.create({
        data: {
          organizationId: ORG2, numero: `FAC-AGE-${++n}`, clientId: client.id, statut: "ENVOYEE", date: jour(date), sousTotal: total, tps: 0, tvq: 0, total,
          lignes: { create: [{ organizationId: ORG2, description: "Travaux", quantite: 1, prixUnitaire: total, montant: total, compteProduitId: c2.get(produit())! }] },
        },
      });
      await postInvoiceTx(tx, inv.id, { organizationId: ORG2 });
      return inv;
    });
  }
  async function paiement2(invoiceId: string, montant: number, date: string) {
    await db2().$transaction(async (tx) => {
      const p = await tx.payment.create({ data: { organizationId: ORG2, numero: `PAY-AGE-${++n}`, sens: "RECU", montant, compteBanqueId: c2.get(COMPTES.BANQUE)!, invoiceId, date: jour(date) } });
      await postPaymentRecuTx(tx, p.id, { organizationId: ORG2 });
    });
  }

  it("paiement de janvier ignoré au 31 décembre ; trop-perçu montré ; total = solde du 1100", async () => {
    await creerOrganisationTest(ORG2, "Âges test");
    await semerPlan(ORG2, c2);
    const f1 = await facture2(100, "2025-12-01");
    const f2 = await facture2(50, "2025-12-10");
    await paiement2(f1.id, 100, "2026-01-05");
    await paiement2(f2.id, 60, "2025-12-15"); // trop-perçu de 10 $

    const dec = await ageClients(prisma, { asOf: jour("2025-12-31") }, ORG2);
    expect(dec.rows.map((r) => [r.numero, r.du.toFixed(2), r.bucket]).sort()).toEqual([[f1.numero, "100.00", "j1_30"], [f2.numero, "-10.00", "credit"]].sort());
    expect(dec.totalDu.toFixed(2)).toBe("90.00");
    expect(dec.totaux.credit.toFixed(2)).toBe("-10.00");
    expect(dec.controle.soldeCompte?.toFixed(2)).toBe("90.00");
    expect(dec.controle.ecart?.toFixed(2)).toBe("0.00");

    const jan = await ageClients(prisma, { asOf: jour("2026-01-31") }, ORG2);
    expect(jan.rows.map((r) => r.numero)).toEqual([f2.numero]);
    expect(jan.totalDu.toFixed(2)).toBe("-10.00");
    expect(jan.controle.ecart?.toFixed(2)).toBe("0.00");

    // Avant la 1re facture : rien.
    const nov = await ageClients(prisma, { asOf: jour("2025-11-30") }, ORG2);
    expect(nov.rows).toEqual([]);
  });
});
