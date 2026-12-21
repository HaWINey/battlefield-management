/**
 * Bilan du funnel : l'outil MCP `bilan_funnel` et la page /dashboard rendent la MÊME chose (getBilanFunnel, mêmes
 * arguments pour un même utilisateur). La page appelle getBilanFunnel({ userId, vue, jours, montants: true (bureau), finance }).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  bilan: vi.fn(),
  user: { id: "u1", role: "ADMIN" as const },
}));

vi.mock("@/lib/session", () => ({
  requireRole: async () => h.user,
  canEditFinance: (r: string) => r === "SUPERADMIN" || r === "ADMIN",
  isOfficeOrAbove: (r: string) => ["SUPERADMIN", "ADMIN", "OFFICE"].includes(r),
}));
vi.mock("@/lib/tableau-bord/bilan", () => ({ getBilanFunnel: h.bilan }));
vi.mock("@/lib/tableau-bord/journee", () => ({ maJournee: vi.fn() }));
vi.mock("@/server/dashboard", () => ({ getDashboardData: vi.fn() }));
vi.mock("@/app/(app)/dashboard/journee-actions", () => ({ marquerAvisLus: vi.fn(), reglerSeuilsTraine: vi.fn(), reporterADemain: vi.fn() }));

import { ACTIONS_TABLEAU_BORD } from "./modules/tableau_bord";

const entree = ACTIONS_TABLEAU_BORD.find((a) => a.outil === "bilan_funnel")!;

describe("outil MCP bilan_funnel", () => {
  beforeEach(() => { h.bilan.mockReset(); });

  it("est une lecture branchée sur getBilanFunnel", () => {
    expect(entree).toBeDefined();
    expect(entree.categorie).toBe("lecture");
    expect(entree.nom).toBe("tableau_bord.bilan");
  });

  it("rend exactement la sortie de getBilanFunnel, avec les arguments de la page", async () => {
    const sortie = { vue: "tout", urgent: [{ id: "x" }] };
    h.bilan.mockResolvedValue(sortie);
    const r = await entree.appeler({ vue: "tout", jours: 30 });
    expect(r).toBe(sortie);
    // Mêmes arguments que la page /dashboard pour un ADMIN (bureau : montants ; finance : signé ce mois)
    expect(h.bilan).toHaveBeenCalledWith({ userId: "u1", vue: "tout", jours: 30, montants: true, finance: true });
  });

  it("vue par défaut « moi », entonnoir 90 jours", async () => {
    h.bilan.mockResolvedValue({});
    await entree.appeler({});
    expect(h.bilan).toHaveBeenCalledWith(expect.objectContaining({ vue: "moi", jours: 90 }));
  });
});
