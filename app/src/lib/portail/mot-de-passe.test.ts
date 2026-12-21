/**
 * Changement de mot de passe depuis le portail : règles, refus, et AUCUNE trace du mot de passe
 * (ni dans AuditLog, ni dans le journal).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const h = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  update: vi.fn(),
  updateMany: vi.fn(),
  audit: vi.fn(),
  journal: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: async () => h.user, update: (a: unknown) => { h.update(a); return a; } },
    jetonActivation: { updateMany: (a: unknown) => { h.updateMany(a); return a; } },
    $transaction: async (ops: unknown[]) => ops,
    // Organisation du compte = celle de la fiche du sous-traitant (étape 7, lot 4).
    $queryRaw: async () => [{ organizationId: "org_principale" }],
  },
  // Recherche de l'organisation de la ligne (lib/organisation/ligne.ts) : client de la plateforme.
  prismaPlateforme: { $queryRaw: async () => [{ organizationId: "org_principale" }] },
}));
vi.mock("@/lib/audit", () => ({ recordAudit: h.audit }));
vi.mock("@/lib/journal", () => ({ journal: { info: h.journal, warn: h.journal, error: h.journal } }));

import { changerMotDePasse } from "./activation";

const ACTUEL = "ancien-secret-PIEGE-1";
const NOUVEAU = "nouveau-secret-PIEGE-2";

beforeEach(async () => {
  vi.clearAllMocks();
  h.user = { id: "u1", name: "Essai", email: "e@x.ca", role: "SOUS_TRAITANT", active: true, sousTraitantId: "st1", passwordHash: await bcrypt.hash(ACTUEL, 4) };
});

describe("changerMotDePasse (portail)", () => {
  it("refuse un mot de passe actuel incorrect, sans rien écrire", async () => {
    expect(await changerMotDePasse("u1", "mauvais-mot-de-passe", NOUVEAU, NOUVEAU)).toEqual({ ok: false, erreur: "Mot de passe actuel incorrect." });
    expect(h.update).not.toHaveBeenCalled();
  });
  it("refuse trop court, confirmation différente, ou identique à l'actuel", async () => {
    expect((await changerMotDePasse("u1", ACTUEL, "court", "court")).ok).toBe(false);
    expect((await changerMotDePasse("u1", ACTUEL, NOUVEAU, NOUVEAU + "x")).ok).toBe(false);
    expect((await changerMotDePasse("u1", ACTUEL, ACTUEL, ACTUEL)).ok).toBe(false);
    expect(h.update).not.toHaveBeenCalled();
  });
  it("refuse un compte qui n'est pas un sous-traitant actif", async () => {
    h.user = { ...h.user!, role: "ADMIN" };
    expect((await changerMotDePasse("u1", ACTUEL, NOUVEAU, NOUVEAU)).ok).toBe(false);
    h.user = { ...h.user!, role: "SOUS_TRAITANT", active: false };
    expect((await changerMotDePasse("u1", ACTUEL, NOUVEAU, NOUVEAU)).ok).toBe(false);
    expect(h.update).not.toHaveBeenCalled();
  });
  it("réussite : mot de passe HACHÉ (bcrypt), liens d'activation annulés, journal sans le mot de passe", async () => {
    expect(await changerMotDePasse("u1", ACTUEL, NOUVEAU, NOUVEAU)).toEqual({ ok: true });
    const data = (h.update.mock.calls[0][0] as { data: { passwordHash: string } }).data;
    expect(data.passwordHash).not.toBe(NOUVEAU);
    expect(await bcrypt.compare(NOUVEAU, data.passwordHash)).toBe(true);
    expect(h.updateMany).toHaveBeenCalledTimes(1);
    expect(h.updateMany.mock.calls[0][0]).toMatchObject({ where: { userId: "u1", organizationId: "org_principale" } });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ summary: "Portail : mot de passe changé par Essai" }));
    const traces = JSON.stringify([h.audit.mock.calls, h.journal.mock.calls]);
    expect(traces).not.toContain("PIEGE");
  });
});
