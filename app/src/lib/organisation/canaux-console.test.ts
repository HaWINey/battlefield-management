/** Lot 11 : attribution d'un canal par la console — un canal n'appartient qu'à UNE compagnie (sans base). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ pris: false, course: false, crees: [] as unknown[], journal: [] as unknown[] }));
vi.mock("@/lib/prisma", () => ({
  prisma: { organization: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === "org_a" ? { id: "org_a", nom: "Alpha" } : null) } },
  prismaPlateforme: { $queryRaw: async () => (h.pris ? [{ id: "c1" }] : []) },
}));
vi.mock("./contexte", () => ({
  prismaPourOrg: () => ({
    canalEntrant: {
      create: async ({ data }: { data: unknown }) => {
        if (h.course) throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        h.crees.push(data);
        return { id: "c2", ...(data as object) };
      },
    },
  }),
}));
vi.mock("@/lib/console/journal", () => ({ journaliserPlateformeAuMieux: async (e: unknown) => void h.journal.push(e) }));

import { attribuerCanal, MSG_CANAL_PRIS } from "./canaux-console";

const ADMIN = { id: "u1", name: "Plateforme" };
beforeEach(() => {
  h.pris = false;
  h.course = false;
  h.crees.length = 0;
  h.journal.length = 0;
});

describe("attribuerCanal", () => {
  it("valeur normalisée, écrite dans la compagnie visée, journalisée", async () => {
    expect(await attribuerCanal("org_a", "TWILIO_NUMERO", "418 555-0101", ADMIN)).toMatchObject({ ok: true });
    expect(h.crees).toEqual([{ organizationId: "org_a", type: "TWILIO_NUMERO", valeur: "+14185550101" }]);
    expect(h.journal).toHaveLength(1);
  });
  it("canal déjà attribué (à n'importe quelle compagnie) : refus, rien écrit", async () => {
    h.pris = true;
    expect(await attribuerCanal("org_a", "TWILIO_NUMERO", "+14185550101", ADMIN)).toEqual({ ok: false, error: MSG_CANAL_PRIS });
    expect(h.crees).toEqual([]);
  });
  it("course perdue contre l'index unique (P2002) : même refus", async () => {
    h.course = true;
    expect(await attribuerCanal("org_a", "SITE_ORIGINE", "https://www.site-alpha.test", ADMIN)).toEqual({ ok: false, error: MSG_CANAL_PRIS });
  });
  it("type ou valeur invalide, compagnie inconnue : refus", async () => {
    expect((await attribuerCanal("org_a", "AUTRE", "x", ADMIN)).ok).toBe(false);
    expect((await attribuerCanal("org_a", "TWILIO_NUMERO", "123", ADMIN)).ok).toBe(false);
    expect((await attribuerCanal("org_x", "META_PAGE", "200", ADMIN)).ok).toBe(false);
  });
});
