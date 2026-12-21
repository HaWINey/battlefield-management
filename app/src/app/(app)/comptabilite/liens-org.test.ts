/**
 * Audit 2e organisation (E1) : facture, facture fournisseur et dépense vérifient chaque lien reçu (client, fournisseur,
 * projet, véhicule, compte et code de taxe des lignes) dans l'organisation courante AVANT d'écrire.
 * Le client simulé ne « voit » que les ids de son organisation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  visibles: new Set<string>(),
  invoiceCreate: vi.fn(async () => ({ id: "fac_nouvelle" })),
  billCreate: vi.fn(async () => ({ id: "ff_nouvelle" })),
  expenseCreate: vi.fn(async () => ({ id: "dep_nouvelle" })),
}));

const lecture = { findFirst: async (a: { where: { id: string } }) => (h.visibles.has(a.where.id) ? { id: a.where.id } : null) };
const db: Record<string, unknown> = {
  client: lecture,
  vendor: lecture,
  project: lecture,
  vehicle: lecture,
  account: lecture,
  taxCode: { ...lecture, findMany: async () => [], findUnique: async () => null },
  invoice: { create: h.invoiceCreate },
  bill: { create: h.billCreate },
  expense: { create: h.expenseCreate },
};
db.$transaction = async (f: (tx: unknown) => unknown) => f(db);

vi.mock("@/server/action", () => ({
  action: (_o: unknown, fabrique: () => (...a: unknown[]) => unknown) => (...a: unknown[]) => fabrique()({ id: "u_b", name: "B", role: "ADMIN" }, ...a),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db, orgId: "org_b" }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_b", prismaPourOrg: () => db }));
vi.mock("@/lib/session", () => ({ requireFinance: vi.fn() }));
vi.mock("@/lib/accounting/posting", () => ({ nextSequence: async () => 1, reverseEntryTx: vi.fn() }));
vi.mock("@/lib/accounting/documents", () => ({ postInvoiceTx: vi.fn(), postBillTx: vi.fn(), postPaymentEmisTx: vi.fn(), postExpenseTx: vi.fn(async () => ({ id: "ej" })), encaisserFactureTx: vi.fn() }));
vi.mock("@/lib/actions/send-invoice", () => ({ sendInvoiceToClient: vi.fn() }));
vi.mock("@/lib/banque/rapprochement", () => ({ comptesDePaiement: vi.fn(), delier: vi.fn(), refusModifDepenseLiee: vi.fn(), relevesLiesADepense: vi.fn(async () => []), repointerReleves: vi.fn() }));
vi.mock("@/lib/finances-privees/verrou", () => ({ accesBanqueCourant: async () => true }));
vi.mock("@/lib/projects/versements", () => ({ facturesVersementSoumission: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createBill, createExpense, createInvoice } from "./actions";

const ligne = (autre: Record<string, unknown> = {}) => ({ description: "Ligne", quantite: 1, prixUnitaire: 10, compteId: "compte_b", ...autre });

beforeEach(() => {
  h.visibles = new Set(["client_b", "fourn_b", "projet_b", "vehicule_b", "compte_b", "banque_b"]);
  h.invoiceCreate.mockClear();
  h.billCreate.mockClear();
  h.expenseCreate.mockClear();
});

describe("createInvoice : liens vérifiés dans l'organisation", () => {
  it("client d'une autre organisation : « Client introuvable. », rien n'est écrit", async () => {
    expect(await createInvoice({ clientId: "client_a", lignes: [ligne()] })).toEqual({ ok: false, error: "Client introuvable." });
    expect(h.invoiceCreate).not.toHaveBeenCalled();
  });

  it("compte de produits ou projet d'une ligne étranger : refusé", async () => {
    expect(await createInvoice({ clientId: "client_b", lignes: [ligne({ compteId: "compte_operatrice" })] })).toEqual({ ok: false, error: "Compte introuvable." });
    expect(await createInvoice({ clientId: "client_b", projectId: "projet_a", lignes: [ligne()] })).toEqual({ ok: false, error: "Projet introuvable." });
    expect(h.invoiceCreate).not.toHaveBeenCalled();
  });

  it("liens de sa propre organisation : la facture est créée comme avant", async () => {
    expect(await createInvoice({ clientId: "client_b", projectId: "projet_b", lignes: [ligne({ projectId: "projet_b" })] })).toEqual({ ok: true, id: "fac_nouvelle" });
    expect(h.invoiceCreate).toHaveBeenCalledTimes(1);
  });
});

describe("createBill : fournisseur vérifié dans l'organisation", () => {
  it("fournisseur étranger : refusé ; le sien : accepté", async () => {
    expect(await createBill({ vendorId: "fourn_a", lignes: [ligne()] })).toEqual({ ok: false, error: "Fournisseur introuvable." });
    expect(h.billCreate).not.toHaveBeenCalled();
    expect(await createBill({ vendorId: "fourn_b", lignes: [ligne()] })).toEqual({ ok: true, id: "ff_nouvelle" });
  });
});

describe("createExpense : véhicule, projet, fournisseur vérifiés dans l'organisation", () => {
  const dep = (autre: Record<string, unknown> = {}) => ({ compteId: "compte_b", compteBanqueId: "banque_b", montant: 10, ...autre });
  it("véhicule étranger : « Véhicule introuvable. », rien n'est écrit", async () => {
    expect(await createExpense(dep({ vehicleId: "vehicule_operatrice" }))).toEqual({ ok: false, error: "Véhicule introuvable." });
    expect(h.expenseCreate).not.toHaveBeenCalled();
  });
  it("véhicule de son organisation : la vérification laisse passer (création tentée)", async () => {
    await createExpense(dep({ vehicleId: "vehicule_b", projectId: "projet_b", vendorId: "fourn_b" }));
    expect(h.expenseCreate).toHaveBeenCalledTimes(1);
  });
});
