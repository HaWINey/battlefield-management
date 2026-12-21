/**
 * Étape 7, lot 3 — isolation de la comptabilité entre deux organisations (base jetable :
 * scripts/tests-integration.sh). Exemple (org_principale, créée par la migration) et une organisation de test :
 * chacune son plan de comptes, ses taxes et ses séquences ; ce qui est fait dans B ne touche ni ne voit A.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg, ContexteOrganisationManquant } from "@/lib/organisation/contexte";
import { CHART_ACCOUNTS, TAX_CODES, COMPTES } from "./chart";
import { nextSequence, postEntry, reverseEntry, PostingError } from "./posting";
import { postInvoiceTx, postPaymentRecuTx } from "./documents";
import { ageClients, balanceVerification, bilan, grandLivre } from "./reports";
import { verifierInvariantsComptables } from "./invariants";
import { getInvoicePdfBuffer, organisationDeLaFacture } from "@/lib/pdf/render-invoice";

const A = "org_principale";
const B = "org_test_compta";
const dbA = prismaPourOrg(prisma, A);
const dbB = prismaPourOrg(prisma, B);
const jour = (iso: string) => new Date(`${iso}T12:00:00Z`);
const comptesA = new Map<string, string>();
const comptesB = new Map<string, string>();

/** Plan comptable + codes de taxe d'une organisation (rejouable : upsert sur les clés composites). */
async function semer(org: string, ids: Map<string, string>) {
  const db = prismaPourOrg(prisma, org);
  for (const a of CHART_ACCOUNTS) {
    const r = await db.account.upsert({
      where: { organizationId_numero: { organizationId: org, numero: a.numero } },
      update: {},
      create: { organizationId: org, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true },
    });
    ids.set(a.numero, r.id);
  }
  for (const t of TAX_CODES) {
    const lien = (n?: string) => (n ? ids.get(n) ?? null : null);
    await db.taxCode.upsert({
      where: { organizationId_code: { organizationId: org, code: t.code } },
      update: {},
      create: {
        organizationId: org, code: t.code, nom: t.nom, tauxTps: t.tauxTps, tauxTvq: t.tauxTvq,
        compteTpsAPercevoirId: lien(t.compteTpsAPercevoir), compteTpsCtiId: lien(t.compteTpsCti),
        compteTvqAPercevoirId: lien(t.compteTvqAPercevoir), compteTvqRtiId: lien(t.compteTvqRti),
      },
    });
  }
}

/** Facture ENVOYEE (numéro FAC- de la séquence de l'organisation) + paiement complet, comptabilisés. */
async function factureEtPaiement(org: string, ids: Map<string, string>, montant: number) {
  const db = prismaPourOrg(prisma, org);
  const client = await db.client.create({ data: { organizationId: org, name: `Client ${org}` } });
  const produit = CHART_ACCOUNTS.find((a) => a.type === "PRODUITS" && (a.actif ?? true))!.numero;
  return db.$transaction(async (tx) => {
    const taxe = await tx.taxCode.findUniqueOrThrow({ where: { organizationId_code: { organizationId: org, code: "TPS_TVQ" } } });
    const tps = new Prisma.Decimal(montant).times(taxe.tauxTps).toDecimalPlaces(2);
    const tvq = new Prisma.Decimal(montant).times(taxe.tauxTvq).toDecimalPlaces(2);
    const total = new Prisma.Decimal(montant).plus(tps).plus(tvq);
    const n = await nextSequence(tx, "invoice");
    const inv = await tx.invoice.create({
      data: {
        organizationId: org, numero: `FAC-${String(n).padStart(6, "0")}`, clientId: client.id, statut: "ENVOYEE", date: jour("2026-08-01"),
        sousTotal: montant, tps, tvq, total,
        lignes: { create: [{ organizationId: org, description: "Travaux", quantite: 1, prixUnitaire: montant, montant, compteProduitId: ids.get(produit)!, taxCodeId: taxe.id }] },
      },
    });
    const p = await nextSequence(tx, "payment");
    const pay = await tx.payment.create({
      data: { organizationId: org, numero: `PAY-${String(p).padStart(6, "0")}`, sens: "RECU", date: jour("2026-08-05"), montant: total, compteBanqueId: ids.get(COMPTES.BANQUE)!, invoiceId: inv.id },
    });
    const ef = await postInvoiceTx(tx, inv.id);
    const ep = await postPaymentRecuTx(tx, pay.id);
    return { inv, pay, ef, ep, total };
  });
}

let resB: Awaited<ReturnType<typeof factureEtPaiement>>;
let resA: Awaited<ReturnType<typeof factureEtPaiement>>;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prisma.organization.create({ data: { id: B, nom: "Entreprise de test comptable" } });
  await semer(A, comptesA);
  await semer(B, comptesB);
  // A a déjà de l'historique (séquences avancées) avant que B ne commence.
  resA = await factureEtPaiement(A, comptesA, 1000);
  resB = await factureEtPaiement(B, comptesB, 200);
});

afterAll(() => prisma.$disconnect());

describe("R2 — isolation de la comptabilité entre organisations (lot 3)", () => {
  it("R2 — la garde refuse une requête comptable sans organisation (vraie base)", async () => {
    await expect(prisma.invoice.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.journalEntry.count()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.acctSequence.upsert({ where: { organizationId_key: { organizationId: B, key: "x" } }, create: { organizationId: B, key: "x" }, update: {} })).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("R2 — même numéro de compte et même code de taxe permis dans deux organisations (comptes distincts)", async () => {
    expect(comptesA.get("1000")).toBeTruthy();
    expect(comptesB.get("1000")).toBeTruthy();
    expect(comptesA.get("1000")).not.toBe(comptesB.get("1000"));
    expect(await dbB.account.count()).toBe(CHART_ACCOUNTS.length);
    expect(await dbB.taxCode.count()).toBe(TAX_CODES.length);
    expect((await dbB.account.findMany({ select: { id: true } })).some((c) => [...comptesA.values()].includes(c.id))).toBe(false);
  });

  it("R2 — numérotation de B à 1 (FAC-, PAY-, EJ-), indépendante de celle de A", async () => {
    expect(resB.inv.numero).toBe("FAC-000001");
    expect(resB.pay.numero).toBe("PAY-000001");
    expect(resB.ef.numero).toBe("EJ-000001");
    expect(resB.ep.numero).toBe("EJ-000002");
    const seqB = await dbB.acctSequence.findMany({ orderBy: { key: "asc" } });
    expect(seqB.map((s) => `${s.key}=${s.value}`)).toEqual(["invoice=1", "journal=2", "payment=1"]);
    // La séquence de A a continué la sienne, sans être touchée par B.
    const journalA = await dbA.acctSequence.findUniqueOrThrow({ where: { organizationId_key: { organizationId: A, key: "journal" } } });
    expect(Number(resA.ep.numero.slice(3))).toBe(journalA.value);
  });

  it("R2 — écritures de B équilibrées, lignes et en-têtes dans B, comptes de B seulement", async () => {
    const lignes = await dbB.journalLine.findMany({ where: { journalEntryId: { in: [resB.ef.id, resB.ep.id] } } });
    expect(lignes.length).toBeGreaterThan(0);
    expect(lignes.every((l) => l.organizationId === B)).toBe(true);
    const ids = new Set(comptesB.values());
    expect(lignes.every((l) => ids.has(l.accountId))).toBe(true);
    const d = lignes.reduce((s, l) => s.plus(l.debit), new Prisma.Decimal(0));
    const c = lignes.reduce((s, l) => s.plus(l.credit), new Prisma.Decimal(0));
    expect(d.equals(c)).toBe(true);
    const entetes = await dbB.journalEntry.findMany({ where: { id: { in: [resB.ef.id, resB.ep.id] } } });
    expect(entetes.map((e) => e.organizationId)).toEqual([B, B]);
  });

  it("R2 — balance, bilan, âge des comptes clients et invariants de B ne voient rien de A", async () => {
    const bvB = await balanceVerification(dbB);
    const bvA = await balanceVerification(dbA);
    expect(bvB.equilibre).toBe(true);
    // B : 200 $ + taxes facturés et encaissés → encaisse = total de B ; ventes = 200.
    const ligneB = (n: string) => bvB.rows.find((r) => r.numero === n);
    expect(ligneB(COMPTES.BANQUE)?.debit.toFixed(2)).toBe(resB.total.toFixed(2));
    expect(bvB.totalDebit.equals(bvA.totalDebit)).toBe(false);
    // Le client brut + organisation explicite donne le même résultat que le client enveloppé.
    expect((await balanceVerification(prisma, {}, B)).totalDebit.toFixed(2)).toBe(bvB.totalDebit.toFixed(2));
    const bl = await bilan(dbB);
    expect(bl.equilibre).toBe(true);
    expect(bl.totalActif.toFixed(2)).toBe(resB.total.toFixed(2));
    const ag = await ageClients(dbB);
    expect(ag.rows).toEqual([]); // la facture de B est payée ; celle de A (payée aussi) n'apparaît pas
    expect((await grandLivre(dbB, comptesA.get(COMPTES.BANQUE)!)).mouvements).toEqual([]);
    const invB = await verifierInvariantsComptables(prisma, B);
    expect(invB.ecarts).toEqual([]);
    expect(invB.balanceGlobale).toBe("0.00");
    expect(invB.equilibreRapport).toBe(true);
    const invA = await verifierInvariantsComptables(prisma, A);
    expect(invA.ecarts).toEqual([]);
    expect(invA.balanceGlobale).toBe("0.00");
  });

  it("R2 — B ne peut ni utiliser un compte de A ni contrepasser une écriture de A", async () => {
    await expect(postEntry(dbB, { date: jour("2026-08-10"), description: "mélange", lignes: [
      { accountId: comptesA.get(COMPTES.BANQUE)!, debit: "5" },
      { accountId: comptesB.get(COMPTES.CLIENTS)!, credit: "5" },
    ] })).rejects.toThrow(/Compte introuvable/);
    await expect(reverseEntry(dbB, resA.ef.id)).rejects.toThrow(PostingError);
    expect(await dbB.journalEntry.findUnique({ where: { id: resA.ef.id } })).toBeNull();
    expect(await dbB.invoice.findUnique({ where: { id: resA.inv.id } })).toBeNull();
  });

  it("R2 — PDF de facture : l'organisation vient de la ligne (lien public) ; une autre organisation ne la trouve pas", async () => {
    expect(await organisationDeLaFacture(resB.inv.id)).toBe(B);
    expect(await organisationDeLaFacture("inexistante")).toBeNull();
    expect(await getInvoicePdfBuffer(resB.inv.id, A)).toBeNull();
  });
});

describe("R4 — trigger d'immuabilité (lot 3)", () => {
  it("R4 — une écriture COMPTABILISE de B ne change ni d'organisation ni de contenu, et ne se supprime pas", async () => {
    const e = resB.ef;
    await expect(prismaPlateforme.$executeRaw`UPDATE "JournalEntry" SET "organizationId" = ${A} WHERE "id" = ${e.id}`).rejects.toThrow(/modification interdite/);
    await expect(prismaPlateforme.$executeRaw`UPDATE "JournalLine" SET "organizationId" = ${A} WHERE "journalEntryId" = ${e.id}`).rejects.toThrow(/modification interdite/);
    await expect(dbB.journalEntry.update({ where: { id: e.id }, data: { description: "changée" } })).rejects.toThrow(/modification interdite/);
    await expect(dbB.journalEntry.delete({ where: { id: e.id } })).rejects.toThrow(/suppression interdite/);
    const relue = await dbB.journalEntry.findUniqueOrThrow({ where: { id: e.id } });
    expect(relue.organizationId).toBe(B);
    expect(relue.description).toBe(e.description);
  });

  it("R4 — contrepasser dans B : écriture miroir dans B, numéro de B", async () => {
    const r = await reverseEntry(dbB, resB.ep.id, { date: jour("2026-08-20") });
    expect(r.organizationId).toBe(B);
    expect(r.numero).toBe("EJ-000003");
    expect((await balanceVerification(dbB)).equilibre).toBe(true);
  });
});
