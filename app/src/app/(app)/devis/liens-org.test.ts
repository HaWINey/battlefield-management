/**
 * Audit 2e organisation (M1) : createQuote vérifie client, lead et projet dans l'organisation courante AVANT d'écrire ;
 * updateQuote vérifie seulement les liens CHANGÉS (un devis existant de Exemple s'enregistre comme avant).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  visibles: new Set<string>(),
  creation: vi.fn(async () => ({ id: "q_nouveau", numero: "SOU-2027-0001" })),
  maj: vi.fn(async () => ({})),
  avant: null as null | Record<string, unknown>,
}));

const lecture = { findFirst: async (a: { where: { id: string } }) => (h.visibles.has(a.where.id) ? { id: a.where.id } : null) };
const db = {
  client: { ...lecture, findUnique: async () => null },
  lead: { ...lecture, findUnique: async () => null },
  project: lecture,
  quote: { findUnique: async () => h.avant, update: h.maj },
  quoteLineItem: { deleteMany: async () => ({ count: 0 }) },
  $transaction: async (ops: unknown[]) => ops,
};

vi.mock("@/server/action", () => ({
  action: (_o: unknown, fabrique: () => (...a: unknown[]) => unknown) => (...a: unknown[]) => fabrique()({ id: "u_b", name: "B", role: "ADMIN" }, ...a),
}));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db, orgId: "org_b" }) }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/devis-numero", () => ({
  avecNumeroDevis: async () => h.creation(),
  messageEchecCreationDevis: () => "échec",
}));
vi.mock("@/lib/fichiers/effacement", () => ({ effacerFichiersOrphelins: vi.fn() }));
vi.mock("@/lib/soumissions/appliquer-statut", () => ({ appliquerStatutDevis: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createQuote, updateQuote } from "./actions";

const ligne = [{ description: "Ligne", quantite: 1, prixUnitaire: 10 }];

beforeEach(() => {
  h.visibles = new Set(["client_b", "lead_b", "projet_b"]);
  h.creation.mockClear();
  h.maj.mockClear();
  h.avant = null;
});

describe("createQuote : liens vérifiés dans l'organisation", () => {
  it("client, lead ou projet d'une autre organisation : « … introuvable. », rien n'est créé", async () => {
    expect(await createQuote({ clientId: "client_a", lines: ligne })).toEqual({ ok: false, error: "Client introuvable." });
    expect(await createQuote({ leadId: "lead_operatrice", lines: ligne })).toEqual({ ok: false, error: "Lead introuvable." });
    expect(await createQuote({ clientId: "client_b", projectId: "projet_a", lines: ligne })).toEqual({ ok: false, error: "Projet introuvable." });
    expect(h.creation).not.toHaveBeenCalled();
  });

  it("liens de sa propre organisation : créé comme avant", async () => {
    expect(await createQuote({ clientId: "client_b", leadId: "lead_b", projectId: "projet_b", lines: ligne })).toEqual({ ok: true, id: "q_nouveau" });
  });
});

describe("updateQuote : seuls les liens changés sont vérifiés", () => {
  it("projet changé vers celui d'une autre organisation : refusé, rien n'est écrit", async () => {
    h.avant = { id: "q1", clientId: "client_b", leadId: null, projectId: null, signedAt: null, lignes: [] };
    expect(await updateQuote("q1", { clientId: "client_b", projectId: "projet_a", lines: ligne })).toEqual({ ok: false, error: "Projet introuvable." });
    expect(h.maj).not.toHaveBeenCalled();
  });
});
