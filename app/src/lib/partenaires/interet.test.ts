/** Clic « Ça m'intéresse » confié à l'IA des partenaires. Aucune base ni réseau : tout est simulé. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {
    referrer: { findUnique: vi.fn(), update: vi.fn() },
    referrerMessage: { findFirst: vi.fn(), create: vi.fn() },
  },
  iaActive: vi.fn(),
  iaCoupeePour: vi.fn(),
  planifierReponseIa: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/partenaires/agent", () => ({ iaActive: h.iaActive, iaCoupeePour: h.iaCoupeePour, planifierReponseIa: h.planifierReponseIa }));

import { MARQUE_CLIC, confierInteretALia, corpsClicInteret } from "./interet";

beforeEach(() => {
  vi.clearAllMocks();
  h.iaActive.mockReturnValue(true);
  h.iaCoupeePour.mockResolvedValue(false);
  h.db.referrer.findUnique.mockResolvedValue({ email: "a@b.ca", emailOptOut: false, statut: "INTERESSE" });
  h.db.referrerMessage.findFirst.mockResolvedValue({ sujet: "Des soumissions rapides" });
});

describe("corpsClicInteret", () => {
  it("avec et sans message", () => {
    expect(corpsClicInteret(null, null)).toBe(`${MARQUE_CLIC} de notre courriel, sans écrire de message.]`);
    expect(corpsClicInteret(" la commission? ", "418 555-0100")).toBe(`${MARQUE_CLIC} de notre courriel et a écrit : « la commission? ». Téléphone donné : 418 555-0100.]`);
  });
});

describe("confierInteretALia", () => {
  it("inscrit le clic comme courriel reçu, lève la relance manuelle et planifie l'IA", async () => {
    const maintenant = new Date("2026-11-10T15:00:00Z");
    expect(await confierInteretALia("r1", "la commission?", null, maintenant)).toBe(true);
    expect(h.db.referrerMessage.create.mock.calls[0][0].data).toMatchObject({ referrerId: "r1", canal: "EMAIL", sens: "ENTRANT", sujet: "Des soumissions rapides" });
    expect(h.db.referrerMessage.create.mock.calls[0][0].data.corps).toContain("la commission?");
    expect(h.db.referrer.update).toHaveBeenCalledWith({ where: { id: "r1", organizationId: "org_principale" }, data: { rappelContactAt: null } });
    expect(h.planifierReponseIa).toHaveBeenCalledWith("r1", maintenant);
  });

  it.each([
    ["IA coupée partout", () => h.iaActive.mockReturnValue(false)],
    ["IA coupée pour ce partenaire", () => h.iaCoupeePour.mockResolvedValue(true)],
    ["pas de courriel", () => h.db.referrer.findUnique.mockResolvedValue({ email: null, emailOptOut: false, statut: "INTERESSE" })],
    ["désabonné", () => h.db.referrer.findUnique.mockResolvedValue({ email: "a@b.ca", emailOptOut: true, statut: "INTERESSE" })],
  ])("%s → rien n'est fait, l'admin garde la main", async (_nom, preparer) => {
    preparer();
    expect(await confierInteretALia("r1", null, null)).toBe(false);
    expect(h.db.referrerMessage.create).not.toHaveBeenCalled();
    expect(h.planifierReponseIa).not.toHaveBeenCalled();
  });
});

describe("prompt de l'agent", () => {
  it("sait quoi faire d'un clic « Ça m'intéresse »", async () => {
    const reel = await vi.importActual<typeof import("./agent")>("./agent");
    const reelG = await vi.importActual<typeof import("./gabarits")>("./gabarits");
    const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
    const p = reel.promptSysteme({ nom: "Olivier Sarrazin", agence: "Planiprêt", type: "Courtier hypothécaire", canal: "EMAIL", occupes: [], maintenant: new Date("2026-11-10T15:00:00Z"), identite: reelG.expediteurDepuis(IDENTITE_OPERATRICE, { adressePostale: "" }) });
    expect(p).toContain(MARQUE_CLIC);
    // L'admin, 2026-11-10 : on jase avant — le clic offre le choix (appel ou entente), rien ne part d'office.
    expect(p).toMatch(/Action REPONDRE \(rien n'est envoyé d'office\)[^\n]*DEUX premiers PROCHAINS MOMENTS LIBRES[^\n]*recevoir l'entente/);
  });
});
