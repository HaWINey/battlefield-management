/**
 * Attitrer un sous-traitant : la conformité est une INFORMATION, pas une barrière (décision d'Jean, 2026-11-10).
 * Un sous-traitant « pas en règle » s'attitre sans motif ; l'état de conformité est noté au journal.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  pieces: [] as unknown[],
  creees: [] as Record<string, unknown>[],
  audit: vi.fn(),
  deja: null as null | { id: string },
}));
vi.mock("@/lib/prisma", () => {
  const tx = {
    $executeRaw: async () => 0,
    project: { findUniqueOrThrow: async () => ({ dossierSousTraitantsId: "dossier-1" }), update: async () => ({}) },
    folder: { create: async () => ({ id: "dossier-1" }) },
  };
  return {
    prisma: {
      project: { findUnique: async () => ({ name: "Projet d'essai" }) },
      sousTraitant: { findUnique: async () => ({ nom: "Fiche test" }) },
      attributionSousTraitant: {
        findFirst: async () => h.deja,
        create: async (a: { data: Record<string, unknown> }) => { h.creees.push(a.data); return { id: "a1" }; },
      },
      conformiteSousTraitant: { findMany: async () => h.pieces },
      $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  };
});
vi.mock("@/lib/audit", () => ({ recordAudit: h.audit }));
vi.mock("@/lib/gmail", () => ({ sendEmail: vi.fn() }));

import { attribuer } from "./operatrice";

const user = { id: "u-op", name: "Jean" };
const debut = new Date("2026-11-11T00:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  h.pieces = [];
  h.creees = [];
  h.deja = null;
});

describe("attribuer — sans barrière de conformité", () => {
  it("un sous-traitant PAS EN RÈGLE (aucune pièce) s'attitre SANS motif", async () => {
    expect(await attribuer(user, { projectId: "p1", sousTraitantId: "st1", debut, fin: null })).toEqual({ ok: true });
    expect(h.creees).toHaveLength(1);
    expect(h.creees[0]).toMatchObject({ projectId: "p1", sousTraitantId: "st1", creeParId: "u-op" });
    expect(h.creees[0]).not.toHaveProperty("motifNonConforme");
  });
  it("l'état de conformité au moment d'attitrer est noté automatiquement au journal", async () => {
    await attribuer(user, { projectId: "p1", sousTraitantId: "st1", debut, fin: null });
    const resume = (h.audit.mock.calls[0][0] as { summary: string }).summary;
    expect(resume).toContain("conformité au moment d'attitrer : Pas en règle");
    expect(resume).not.toContain("MOTIF");
  });
  it("un sous-traitant EN RÈGLE s'attitre de la même façon", async () => {
    const loin = new Date("2030-01-01T00:00:00Z");
    h.pieces = (["RBQ", "CNESST", "ASSURANCE"] as const).map((type) => ({ type, statut: "VALIDE", expireLe: loin }));
    expect(await attribuer(user, { projectId: "p1", sousTraitantId: "st1", debut, fin: null })).toEqual({ ok: true });
    expect((h.audit.mock.calls[0][0] as { summary: string }).summary).toContain("En règle");
  });
  it("les autres contrôles restent : déjà attitré, fin avant le début", async () => {
    h.deja = { id: "x" };
    expect((await attribuer(user, { projectId: "p1", sousTraitantId: "st1", debut, fin: null })).ok).toBe(false);
    h.deja = null;
    expect((await attribuer(user, { projectId: "p1", sousTraitantId: "st1", debut, fin: new Date("2026-11-01") })).ok).toBe(false);
    expect(h.creees).toHaveLength(0);
  });
});
