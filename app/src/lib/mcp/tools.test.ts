/**
 * L2B-26 : anciens outils comptables du connecteur alignés sur l'interface et le pont.
 * void_invoice passe par cancelInvoice (refus si encaissements) ; reverse_journal_entry refuse les écritures de pièce.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  facture: null as null | { id: string; numero: string; payments: { id: string }[] },
  ecriture: null as null | { id: string; numero: string; sourceType: string },
  cancelInvoice: vi.fn(async (id: string) => ({ ok: true, id })),
  reverseEntryTx: vi.fn(async () => ({ numero: "EJ-000900" })),
}));

const db = {
  invoice: {
    findUnique: async () => h.facture,
    findFirst: async () => h.facture,
  },
  journalEntry: { findFirst: async () => h.ecriture },
  // Audit 2e organisation : seuls client_b / projet_b existent dans l'organisation du jeton.
  client: { findUnique: async (a: { where: { id: string } }) => (a.where.id === "client_b" ? { id: "client_b" } : null) },
  lead: { findUnique: async () => null },
  project: { findUnique: async (a: { where: { id: string } }) => (a.where.id === "projet_b" ? { id: "projet_b" } : null) },
  $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
};

vi.mock("@/lib/organisation/contexte", async (orig) => ({
  ...(await orig<typeof import("@/lib/organisation/contexte")>()),
  getOrgId: async () => "org_test",
  prismaPourOrg: () => db,
}));
vi.mock("@/app/(app)/comptabilite/actions", () => ({ cancelInvoice: h.cancelInvoice }));
vi.mock("@/lib/accounting/posting", async (orig) => ({
  ...(await orig<typeof import("@/lib/accounting/posting")>()),
  reverseEntryTx: h.reverseEntryTx,
}));
vi.mock("@/lib/mcp/acteur", async (orig) => ({
  ...(await orig<typeof import("@/lib/mcp/acteur")>()),
  acteurMcp: () => ({ id: "u_test" }),
}));

import { MCP_TOOLS } from "@/lib/mcp/tools";

const outil = (nom: string) => MCP_TOOLS.find((t) => t.name === nom)!;

beforeEach(() => {
  h.cancelInvoice.mockClear();
  h.reverseEntryTx.mockClear();
  vi.stubEnv("MCP_WRITE_ENABLED", "true");
});

describe("void_invoice (L2B-26)", () => {
  it("facture payée : refus, rien n'est annulé ni contrepassé", async () => {
    h.facture = { id: "f1", numero: "FAC-000010", payments: [{ id: "p1" }] };
    const r = (await outil("void_invoice").handler({ numero: "FAC-000010" })) as { error?: string };
    expect(r.error).toMatch(/note de crédit/);
    expect(h.cancelInvoice).not.toHaveBeenCalled();
    expect(h.reverseEntryTx).not.toHaveBeenCalled();
  });
  it("facture sans encaissement : passe par cancelInvoice", async () => {
    h.facture = { id: "f2", numero: "FAC-000011", payments: [] };
    const r = (await outil("void_invoice").handler({ numero: "FAC-000011" })) as { ok?: boolean };
    expect(r.ok).toBe(true);
    expect(h.cancelInvoice).toHaveBeenCalledWith("f2");
  });
  it("refus de cancelInvoice relayé", async () => {
    h.facture = { id: "f3", numero: "FAC-000012", payments: [] };
    h.cancelInvoice.mockResolvedValueOnce({ ok: false, error: "Facture déjà annulée." } as never);
    const r = (await outil("void_invoice").handler({ numero: "FAC-000012" })) as { error?: string };
    expect(r.error).toBe("Facture déjà annulée.");
  });
});

describe("reverse_journal_entry (L2B-26)", () => {
  it("écriture d'une pièce : refus", async () => {
    h.ecriture = { id: "e1", numero: "EJ-000100", sourceType: "FACTURE_CLIENT" };
    const r = (await outil("reverse_journal_entry").handler({ numeroEJ: "EJ-000100" })) as { error?: string };
    expect(r.error).toMatch(/pièce/);
    expect(h.reverseEntryTx).not.toHaveBeenCalled();
  });
  it("écriture manuelle : contrepassée", async () => {
    h.ecriture = { id: "e2", numero: "EJ-000101", sourceType: "MANUEL" };
    const r = (await outil("reverse_journal_entry").handler({ numeroEJ: "EJ-000101" })) as { ok?: boolean; contrepassation?: string };
    expect(r.ok).toBe(true);
    expect(r.contrepassation).toBe("EJ-000900");
    expect(h.reverseEntryTx).toHaveBeenCalledOnce();
  });
});

describe("create_quote_draft : projet relu dans l'entreprise du jeton (audit 2e organisation, M1)", () => {
  it("projet d'une autre compagnie : « Projet introuvable », rien n'est créé", async () => {
    const r = (await outil("create_quote_draft").handler({ clientId: "client_b", projectId: "projet_a", lignes: [], totauxAttendus: {} })) as { error?: string };
    expect(r.error).toBe("Projet introuvable");
  });
  it("projet de sa compagnie : passe la vérification (refusé plus loin faute de ligne)", async () => {
    const r = (await outil("create_quote_draft").handler({ clientId: "client_b", projectId: "projet_b", lignes: [], totauxAttendus: {} })) as { error?: string };
    expect(r.error).toBe("Au moins une ligne est requise");
  });
});
