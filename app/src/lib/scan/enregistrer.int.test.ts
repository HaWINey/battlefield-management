/**
 * Scanner de factures — enregistrement d'un reçu validé (lib/scan/enregistrer.ts) sur une VRAIE base (jetable :
 * scripts/tests-integration.sh). Chaque écriture est vérifiée : équilibre débit = crédit, comptes touchés, totaux du reçu.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const UID = vi.hoisted(() => "utilisateur-test-scan-recus");
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: UID, role: "ADMIN", name: "Comptable test", orgId: "org_principale" } }), authBrut: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { Prisma } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { CHART_ACCOUNTS, COMPTES, TAX_CODES } from "@/lib/accounting/chart";
import { enregistrerRecu } from "./enregistrer";
import type { ValidationRecu } from "./types";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
const comptes = new Map<string, string>();
const compte = (n: string) => comptes.get(n)!;
const dansOrg = <T,>(fn: () => Promise<T>) => avecOrganisation(ORG, fn);

/** Mot de lettres au hasard : les chiffres isolés sont retirés des noms comparés, et deux noms proches se confondraient. */
const mot = () => Array.from({ length: 10 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
const fournisseur = (base: string) => `${base} ${mot()}`;

async function semerPlan() {
  for (const a of CHART_ACCOUNTS) {
    const r = await db.account.upsert({
      where: { organizationId_numero: { organizationId: ORG, numero: a.numero } },
      update: {},
      create: { organizationId: ORG, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true },
    });
    comptes.set(a.numero, r.id);
  }
  for (const t of TAX_CODES) {
    const link = (x?: string) => (x ? comptes.get(x) ?? null : null);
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
}

/** Écriture équilibrée : Σ débits = Σ crédits ; renvoie le net par numéro de compte (débit − crédit). */
async function ecriture(sourceType: string, sourceId: string) {
  const e = await db.journalEntry.findFirstOrThrow({ where: { sourceType: sourceType as never, sourceId }, include: { lignes: true } });
  const deb = e.lignes.reduce((s, l) => s.plus(l.debit), new Prisma.Decimal(0));
  const cre = e.lignes.reduce((s, l) => s.plus(l.credit), new Prisma.Decimal(0));
  expect(deb.toFixed(2)).toBe(cre.toFixed(2));
  const numeroDe = new Map([...comptes.entries()].map(([n, id]) => [id, n]));
  const net = new Map<string, string>();
  for (const l of e.lignes) {
    const n = numeroDe.get(l.accountId) ?? l.accountId;
    net.set(n, new Prisma.Decimal(net.get(n) ?? 0).plus(l.debit).minus(l.credit).toFixed(2));
  }
  return { e, net };
}

async function projet(nom: string) {
  const client = await db.client.create({ data: { organizationId: ORG, name: `Client ${nom}` } });
  return db.project.create({ data: { organizationId: ORG, name: nom, clientId: client.id, status: "EN_COURS" } });
}

/** Validation de base : dépense payée, Bureau (aucun projet exigé), 100 $ + TPS 5 + TVQ 9,98 = 114,98 $. */
function validation(o: Partial<ValidationRecu> = {}): ValidationRecu {
  return {
    recuScanId: null,
    mode: "PAYEE",
    date: "2026-10-05",
    heure: null,
    fournisseur: fournisseur("Papeterie"),
    categorie: "Bureau & Administration",
    description: "Papier et encre",
    sousTotal: 100,
    tps: 5,
    tvq: 9.98,
    pourboire: 0,
    compteBanqueId: compte(COMPTES.BANQUE),
    projectId: null,
    fraisGeneraux: false,
    vehicleId: null,
    odometre: null,
    litres: null,
    numeroPiece: null,
    echeance: null,
    repartition: [],
    transactionId: null,
    confirmerDoublon: false,
    documentId: null,
    ...o,
  };
}

const enregistrer = (v: ValidationRecu, accesBanque = false) => dansOrg(() => enregistrerRecu(ORG, UID, v, { accesBanque }));

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await semerPlan();
  await prismaPlateforme.user.upsert({
    where: { id: UID },
    update: {},
    create: { id: UID, email: "scan-recus@test.local", name: "Comptable test", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: ORG, role: "ADMIN" }] } },
  });
}, 60_000);
afterAll(() => prisma.$disconnect());

describe("dépense payée", () => {
  it("heure d'achat et numéro de pièce gardés ; taxes exactes ; écriture équilibrée au total du reçu", async () => {
    const r = await enregistrer(validation({ heure: "14:05", numeroPiece: "A-123", fournisseur: fournisseur("Bureautique") }));
    expect(r.ok, r.error).toBe(true);
    expect(r.numero).toMatch(/^DEP-\d{6}$/);
    const exp = await db.expense.findUniqueOrThrow({ where: { id: r.expenseId! } });
    expect(exp.heureAchat).toBe("14:05");
    expect(exp.numeroPiece).toBe("A-123");
    expect(exp.date.toISOString()).toBe("2026-10-05T12:00:00.000Z");
    expect(exp.total.toFixed(2)).toBe("114.98");
    expect(exp.taxCodeId).toBeNull();
    const { net } = await ecriture("DEPENSE", exp.id);
    expect(net.get("6230")).toBe("100.00");
    expect(net.get("1300")).toBe("5.00");
    expect(net.get("1310")).toBe("9.98");
    expect(net.get(COMPTES.BANQUE)).toBe("-114.98");
  });

  it("heure invalide refusée, rien de créé", async () => {
    const nom = fournisseur("Horloger");
    const r = await enregistrer(validation({ fournisseur: nom, heure: "25:61" }));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Heure/);
    expect(await db.vendor.count({ where: { nom } })).toBe(0);
  });
});

describe("doublon", () => {
  it("doublon certain refusé (doublons renvoyés), puis accepté avec confirmerDoublon", async () => {
    const v = validation({ fournisseur: fournisseur("Quincaillerie"), numeroPiece: "F-777" });
    const a = await enregistrer(v);
    expect(a.ok, a.error).toBe(true);
    const exp = await db.expense.findUniqueOrThrow({ where: { id: a.expenseId! } });

    const b = await enregistrer(v);
    expect(b.ok).toBe(false);
    expect(b.error).toMatch(/Doublon/);
    expect(b.doublons?.some((d) => d.certain && d.id === exp.id)).toBe(true);
    expect(await db.expense.count({ where: { vendorId: exp.vendorId } })).toBe(1);

    const c = await enregistrer({ ...v, confirmerDoublon: true });
    expect(c.ok, c.error).toBe(true);
    expect(await db.expense.count({ where: { vendorId: exp.vendorId } })).toBe(2);
  });
});

describe("projet exigé", () => {
  it("Matériaux sans projet refusé ; accepté avec « frais généraux »", async () => {
    const nom = fournisseur("Materiaux");
    const v = validation({ fournisseur: nom, categorie: "Matériaux & Fournitures" });
    const r = await enregistrer(v);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/projet/i);
    expect(await db.vendor.count({ where: { nom } })).toBe(0);
    const ok = await enregistrer({ ...v, fraisGeneraux: true });
    expect(ok.ok, ok.error).toBe(true);
    const exp = await db.expense.findUniqueOrThrow({ where: { id: ok.expenseId! } });
    expect(exp.projectId).toBeNull();
  });
});

describe("facture fournisseur", () => {
  it("à payer plus tard : Bill A_PAYER avec échéance, aucun paiement, Cr fournisseurs au total du reçu", async () => {
    const p = await projet(`Chantier ${mot()}`);
    const r = await enregistrer(validation({
      mode: "A_PAYER", compteBanqueId: null, fournisseur: fournisseur("Soustraitant"), categorie: "Sous-traitance", projectId: p.id,
      sousTotal: 1000, tps: 50, tvq: 99.75, numeroPiece: "INV-42", echeance: "2026-11-04", heure: "09:30",
    }));
    expect(r.ok, r.error).toBe(true);
    expect(r.numero).toMatch(/^FF-\d{6}$/);
    const bill = await db.bill.findUniqueOrThrow({ where: { id: r.billId! }, include: { payments: true, lignes: true } });
    expect(bill.statut).toBe("A_PAYER");
    expect(bill.dateEcheance?.toISOString()).toBe("2026-11-04T12:00:00.000Z");
    expect(bill.payments).toHaveLength(0);
    expect(bill.numeroFournisseur).toBe("INV-42");
    expect(bill.projectId).toBe(p.id);
    expect([bill.sousTotal, bill.tps, bill.tvq, bill.total].map((x) => x.toFixed(2))).toEqual(["1000.00", "50.00", "99.75", "1149.75"]);
    expect(bill.notes).toMatch(/09:30/);
    const { net } = await ecriture("FACTURE_FOURNISSEUR", bill.id);
    expect(net.get("5100")).toBe("1000.00");
    expect(net.get("1300")).toBe("50.00");
    expect(net.get("1310")).toBe("99.75");
    expect(net.get(COMPTES.FOURNISSEURS)).toBe("-1149.75");
  });

  it("répartie et payée : Bill + Payment, taxes du reçu au cent (même hors taux), écritures équilibrées, projet par part", async () => {
    const a = await projet(`Chantier ${mot()}`);
    const b = await projet(`Chantier ${mot()}`);
    // TPS 5,01 et TVQ 9,97 : un recalcul par code de taxe donnerait 5,00 et 9,98 ; le reçu fait foi.
    const r = await enregistrer(validation({
      fournisseur: fournisseur("Centre renovation"), categorie: "Matériaux & Fournitures", sousTotal: 98, pourboire: 2, tps: 5.01, tvq: 9.97,
      repartition: [
        { categorie: "Matériaux & Fournitures", projectId: a.id, montant: 60, description: "Gypse" },
        { categorie: "Sous-traitance", projectId: b.id, montant: 40, description: "Livraison et pose" },
      ],
    }));
    expect(r.ok, r.error).toBe(true);
    const bill = await db.bill.findUniqueOrThrow({ where: { id: r.billId! }, include: { payments: true } });
    expect(bill.statut).toBe("PAYEE");
    expect(bill.projectId).toBeNull();
    expect([bill.sousTotal, bill.tps, bill.tvq, bill.total].map((x) => x.toFixed(2))).toEqual(["100.00", "5.01", "9.97", "114.98"]);
    expect(bill.payments).toHaveLength(1);
    expect(bill.payments[0].montant.toFixed(2)).toBe("114.98");
    expect(bill.payments[0].numero).toMatch(/^PAY-\d{6}$/);

    const f = await ecriture("FACTURE_FOURNISSEUR", bill.id);
    expect(f.net.get("5000")).toBe("60.00");
    expect(f.net.get("5100")).toBe("40.00");
    expect(f.net.get("1300")).toBe("5.01");
    expect(f.net.get("1310")).toBe("9.97");
    expect(f.net.get(COMPTES.FOURNISSEURS)).toBe("-114.98");
    const charge5000 = f.e.lignes.find((l) => l.accountId === compte("5000"));
    expect(charge5000?.projectId).toBe(a.id);

    const pay = await ecriture("PAIEMENT_EMIS", bill.payments[0].id);
    expect(pay.net.get(COMPTES.FOURNISSEURS)).toBe("114.98");
    expect(pay.net.get(COMPTES.BANQUE)).toBe("-114.98");
  });

  it("répartition dont la somme ne retombe pas sur le sous-total + pourboire : refusée", async () => {
    const r = await enregistrer(validation({
      fournisseur: fournisseur("Ecart"),
      repartition: [
        { categorie: "Bureau & Administration", projectId: null, montant: 60, description: null },
        { categorie: "Autre / Divers", projectId: null, montant: 30, description: null },
      ],
    }));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/somme des parts/);
  });
});

describe("lien avec le relevé bancaire", () => {
  it("refusé sans accès à la banque ; total différent refusé ; bon total relié (EXPENSE)", async () => {
    const ba = await db.bankAccount.create({ data: { organizationId: ORG, nom: `Compte scan ${mot()}`, accountId: compte(COMPTES.BANQUE) } });
    const bonne = await db.bankTransaction.create({ data: { organizationId: ORG, bankAccountId: ba.id, date: new Date("2026-10-06T12:00:00Z"), description: "ACHAT PAPETERIE", montant: new Prisma.Decimal(-114.98) } });
    const autre = await db.bankTransaction.create({ data: { organizationId: ORG, bankAccountId: ba.id, date: new Date("2026-10-06T12:00:00Z"), description: "ACHAT AUTRE", montant: new Prisma.Decimal(-50) } });
    const nom = fournisseur("Releve");

    const sansAcces = await enregistrer(validation({ fournisseur: nom, transactionId: bonne.id }), false);
    expect(sansAcces.ok).toBe(false);
    expect(sansAcces.error).toMatch(/accès à la banque/);
    expect(await db.vendor.count({ where: { nom } })).toBe(0);

    const mauvais = await enregistrer(validation({ fournisseur: nom, transactionId: autre.id }), true);
    expect(mauvais.ok).toBe(false);
    expect(mauvais.error).toMatch(/ne correspond pas à la transaction du relevé \(50,00 \$\)/);
    expect(await db.vendor.count({ where: { nom } })).toBe(0);
    expect((await db.bankTransaction.findUniqueOrThrow({ where: { id: autre.id } })).statut).toBe("A_CLASSER");

    const r = await enregistrer(validation({ fournisseur: nom, transactionId: bonne.id }), true);
    expect(r.ok, r.error).toBe(true);
    expect(r.relie).toBe(true);
    const t = await db.bankTransaction.findUniqueOrThrow({ where: { id: bonne.id } });
    expect(t.statut).toBe("LIE");
    expect(t.lienType).toBe("EXPENSE");
    expect(t.lienId).toBe(r.expenseId);
    expect(t.journalEntryId).not.toBeNull();
  });
});
