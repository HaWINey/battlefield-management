import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ compte: 0, crees: [] as unknown[] }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    auditLog: {
      count: vi.fn(async () => db.compte),
      create: vi.fn(async (a: { data: unknown }) => { db.crees.push(a.data); return a.data; }),
    },
  },
}));

import { debutJourQuebec, PLAFOND_APPELS_IA_PAR_JOUR, PREFIXE_APPEL_IA, reserverAppelIa } from "./ia-quota";
import { prisma } from "@/lib/prisma";

const admin = { id: "u1", name: "l'admin", email: "m@x" };

describe("compteur d'appels IA (garde-fou contre une boucle)", () => {
  beforeEach(() => { db.compte = 0; db.crees.length = 0; vi.clearAllMocks(); });

  it("jour du Québec : minuit heure de l'Est, été (UTC−4) comme hiver (UTC−5)", () => {
    expect(debutJourQuebec(new Date("2026-10-09T03:59:00Z")).toISOString()).toBe("2026-10-08T04:00:00.000Z"); // 23 h 59 le 8
    expect(debutJourQuebec(new Date("2026-10-09T04:00:00Z")).toISOString()).toBe("2026-10-09T04:00:00.000Z"); // minuit le 9
    expect(debutJourQuebec(new Date("2026-01-15T12:00:00Z")).toISOString()).toBe("2026-01-15T05:00:00.000Z");
  });

  it("sous le plafond : l'appel est JOURNALISÉ (compté) puis autorisé", async () => {
    db.compte = PLAFOND_APPELS_IA_PAR_JOUR - 1;
    expect(await reserverAppelIa(admin, "scan_depense")).toEqual({ ok: true });
    expect(db.crees).toHaveLength(1);
    expect(db.crees[0]).toMatchObject({ entityType: "USER", entityId: "u1", userId: "u1", action: "CREATE", summary: `${PREFIXE_APPEL_IA} scan de facture ou reçu` });
    // Compté par utilisateur, depuis minuit (Québec), sur les seules entrées « Appel IA — ».
    expect(vi.mocked(prisma.auditLog.count).mock.calls[0][0]).toMatchObject({ where: { userId: "u1", entityType: "USER", summary: { startsWith: PREFIXE_APPEL_IA } } });
  });

  it("plafond atteint : refus en français, RIEN n'est compté de plus", async () => {
    db.compte = PLAFOND_APPELS_IA_PAR_JOUR;
    const r = await reserverAppelIa(admin, "scan_lead");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/^Limite quotidienne atteinte : 150 analyses IA par utilisateur et par jour\. Le compteur repart à minuit\./);
    expect(db.crees).toHaveLength(0);
  });
});
