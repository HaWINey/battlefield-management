/**
 * Lot 1, L1-09 — paiements sur une VRAIE base (jetable : scripts/tests-integration.sh).
 * Deux encaissements lancés ensemble (double clic, deux onglets, rejeu) → un seul paiement, une seule écriture ;
 * une facture annulée ne redevient jamais ENVOYÉE et n'est jamais recomptabilisée.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const UID = vi.hoisted(() => "utilisateur-test-l109");
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: UID, role: "ADMIN", name: "Comptable test", orgId: "org_principale" } }), authBrut: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { CHART_ACCOUNTS, COMPTES } from "@/lib/accounting/chart";
import { nextSequence } from "@/lib/accounting/posting";
import { postInvoiceTx } from "@/lib/accounting/documents";
import { recordPaymentRecu, sendAndPostInvoice } from "./actions";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
const comptes = new Map<string, string>();
const jour = (iso: string) => new Date(`${iso}T12:00:00Z`);

/** Facture de 100 $ (sans taxe) au statut donné ; comptabilisée si elle n'est ni brouillon ni annulée. */
async function facture(statut: "ENVOYEE" | "ANNULEE" | "BROUILLON") {
  const client = await db.client.create({ data: { organizationId: ORG, name: `Client L1-09 ${statut}` } });
  const produit = CHART_ACCOUNTS.find((a) => a.type === "PRODUITS" && (a.actif ?? true))!.numero;
  return db.$transaction(async (tx) => {
    const n = await nextSequence(tx, "invoice", ORG);
    const inv = await tx.invoice.create({
      data: {
        organizationId: ORG, numero: `FAC-${String(n).padStart(6, "0")}`, clientId: client.id, statut, date: jour("2026-09-01"),
        sousTotal: 100, tps: 0, tvq: 0, total: 100,
        lignes: { create: [{ organizationId: ORG, description: "Travaux", quantite: 1, prixUnitaire: 100, montant: 100, compteProduitId: comptes.get(produit)! }] },
      },
    });
    if (statut === "ENVOYEE") await postInvoiceTx(tx, inv.id, { organizationId: ORG });
    return inv;
  });
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  for (const a of CHART_ACCOUNTS) {
    const r = await db.account.upsert({
      where: { organizationId_numero: { organizationId: ORG, numero: a.numero } },
      update: {},
      create: { organizationId: ORG, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true },
    });
    comptes.set(a.numero, r.id);
  }
  await prismaPlateforme.user.upsert({
    where: { id: UID },
    update: {},
    create: { id: UID, email: "l109@test.local", name: "Comptable test", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: ORG, role: "ADMIN" }] } },
  });
});

afterAll(() => prisma.$disconnect());

describe("L1-09 — paiements", () => {
  it("deux encaissements simultanés de 100 $ sur une facture de 100 $ → un seul paiement, une seule écriture", async () => {
    const inv = await facture("ENVOYEE");
    const banque = comptes.get(COMPTES.BANQUE)!;
    const [r1, r2] = await avecOrganisation(ORG, () => Promise.all([
      recordPaymentRecu(inv.id, 100, banque, "2026-09-05"),
      recordPaymentRecu(inv.id, 100, banque, "2026-09-05"),
    ]));
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
    expect([r1, r2].find((r) => !r.ok)?.error).toMatch(/déjà payée|reste dû/);

    const paiements = await db.payment.findMany({ where: { invoiceId: inv.id } });
    expect(paiements).toHaveLength(1);
    expect(await db.journalEntry.count({ where: { sourceType: "PAIEMENT_RECU", sourceId: { in: paiements.map((p) => p.id) } } })).toBe(1);
    expect((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).statut).toBe("PAYEE");
  });

  it("refuse l'encaissement d'un brouillon et d'une facture annulée", async () => {
    const banque = comptes.get(COMPTES.BANQUE)!;
    for (const statut of ["BROUILLON", "ANNULEE"] as const) {
      const inv = await facture(statut);
      const r = await avecOrganisation(ORG, () => recordPaymentRecu(inv.id, 50, banque, "2026-09-05"));
      expect(r.ok).toBe(false);
      expect(await db.payment.count({ where: { invoiceId: inv.id } })).toBe(0);
    }
  });

  it("facture ANNULÉE → sendAndPostInvoice refuse, le statut reste ANNULÉE, rien n'est comptabilisé", async () => {
    const inv = await facture("ANNULEE");
    const r = await avecOrganisation(ORG, () => sendAndPostInvoice(inv.id));
    expect(r.ok).toBe(false);
    expect((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).statut).toBe("ANNULEE");
    expect(await db.journalEntry.count({ where: { sourceType: "FACTURE_CLIENT", sourceId: inv.id } })).toBe(0);
  });
});
