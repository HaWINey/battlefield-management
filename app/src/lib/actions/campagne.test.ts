/**
 * L1-10 — campagnes courriel : pied LCAP selon le destinataire (avec lien de désabonnement), en-tête List-Unsubscribe,
 * désabonnement revérifié à l'envoi et à la relance (EXCLU, pas ECHEC), relance sautée pour qui a écrit depuis.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnvoiRefuse } from "@/lib/envoi/erreurs";

const h = vi.hoisted(() => ({
  campagne: { findUnique: vi.fn(), update: vi.fn() },
  dest: { findMany: vi.fn(), update: vi.fn() },
  job: { update: vi.fn(), create: vi.fn() },
  sendEmail: vi.fn(),
  aEcritDepuis: vi.fn(),
  refusEnvoi: vi.fn(),
}));
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({ db: { campagne: h.campagne, campagneDestinataire: h.dest, scheduledJob: h.job, client: { findFirst: async () => null } }, orgId: "org1" }),
}));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org1" }));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: async () => ({ nom: "Toitures Test", siteUrl: "https://toitures.test" }) }));
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail, aEcritDepuis: h.aEcritDepuis }));
vi.mock("@/lib/envoi/garde", async () => {
  const erreurs = await import("@/lib/envoi/erreurs");
  return { refusEnvoi: h.refusEnvoi, estEnvoiRefuse: erreurs.estEnvoiRefuse };
});
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, ignorerErreur: () => () => undefined }));

import { corpsHtml, dateRelanceCampagne, traiterCampagne } from "./campagne";

const ID = { nom: "Toitures Test" };
const LIEN = "https://crm.test/infolettre/desabonner/destinataire/d1/abc";

describe("pied LCAP selon le destinataire", () => {
  it("client : « fait affaire avec » + lien se désabonner", () => {
    const html = corpsHtml(ID, "Bonjour {prenom}", "Julie Test", false, { lien_desabonnement: LIEN }, "client");
    expect(html).toContain("vous avez fait affaire avec Toitures Test");
    expect(html).toContain(`href="${LIEN}"`);
  });
  it.each(["partenaire", "soustraitant", "autre"] as const)("%s : jamais « fait affaire avec », toujours le lien", (type) => {
    const html = corpsHtml(ID, "Bonjour {prenom}", "Julie Test", false, { lien_desabonnement: LIEN }, type);
    expect(html).not.toContain("fait affaire");
    expect(html).toContain("Toitures Test");
    expect(html).toContain(`href="${LIEN}"`);
  });
  it("corps avec son propre lien : le pied reste (provenance) sans doubler le lien", () => {
    const html = corpsHtml(ID, "Bonjour. <a href=\"{lien_desabonnement}\">Se désabonner</a>", "Julie Test", true, { lien_desabonnement: LIEN }, "client");
    expect(html.split(LIEN).length - 1).toBe(1);
    expect(html).toContain("fait affaire avec Toitures Test");
  });
  it("infolettre (document complet avec son pied) : telle quelle", () => {
    const corps = "<!doctype html><html><body>{salut} <a href=\"{lien_desabonnement}\">x</a></body></html>";
    expect(corpsHtml(ID, corps, "Julie", true, { lien_desabonnement: LIEN, salut: "Bonjour Julie," })).not.toContain("<hr");
  });
  it("aucune adresse postale au pied", () => {
    expect(corpsHtml(ID, "Bonjour", "Julie", false, { lien_desabonnement: LIEN }, "client")).not.toMatch(/\b(rue|avenue|boul\.?|G\d[A-Z] ?\d[A-Z]\d)\b/i);
  });
});

describe("traiterCampagne : désabonnement revérifié à l'envoi et à la relance", () => {
  const d1 = { id: "d1", nom: "Julie Test", email: "julie@exemple.ca", clientId: "c1", referrerId: null, sousTraitantId: null, envoyeAt: new Date("2026-12-01T15:00:00Z") };
  const d2 = { id: "d2", nom: "Paul Essai", email: "paul@exemple.ca", clientId: null, referrerId: "r1", sousTraitantId: null, envoyeAt: new Date("2026-12-01T15:00:00Z") };
  const campagne = { id: "k1", statut: "EN_COURS", sujet: "Printemps", corps: "Bonjour {prenom}", estHtml: false, relanceJours: null, relanceSujet: null, relanceCorps: null, lanceeAt: new Date() };

  beforeEach(() => {
    vi.stubEnv("AUTH_SECRET", "secret-test");
    vi.stubEnv("AUTH_URL", "https://crm.test");
    h.campagne.findUnique.mockResolvedValue(campagne);
    h.dest.findMany.mockResolvedValue([d1, d2]);
    h.refusEnvoi.mockResolvedValue(null);
    h.aEcritDepuis.mockResolvedValue(false);
    h.sendEmail.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  const statutDe = (id: string) => h.dest.update.mock.calls.find(([a]) => a.where.id === id)?.[0].data;

  it("désabonné entre la création et l'envoi → EXCLU, rien d'envoyé ; les autres partent avec List-Unsubscribe", async () => {
    h.refusEnvoi.mockImplementation(async (_c: string, to: string) => (to === "julie@exemple.ca" ? "DESABONNE" : null));
    await traiterCampagne({ id: "j1", payload: { campagneId: "k1", phase: "ENVOI" } });
    expect(statutDe("d1")).toEqual(expect.objectContaining({ statut: "EXCLU" }));
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    const opts = h.sendEmail.mock.calls[0][0];
    expect(opts.to).toBe("paul@exemple.ca");
    expect(opts.envoi.categorie).toBe("PARTENAIRE");
    expect(opts.listUnsubscribe).toMatch(/^https:\/\/crm\.test\/api\/public\/desabonner\?t=destinataire&id=d2&s=[0-9a-f]{24}$/);
    expect(opts.html).toContain("/infolettre/desabonner/destinataire/d2/");
    expect(opts.html).not.toContain("fait affaire");
    expect(statutDe("d2")).toEqual(expect.objectContaining({ statut: "ENVOYE" }));
  });

  it("refus de la garde (mode bloquant, DESABONNE) → EXCLU, pas ECHEC", async () => {
    h.dest.findMany.mockResolvedValue([d1]);
    h.sendEmail.mockRejectedValue(new EnvoiRefuse("DESABONNE", "COURRIEL"));
    await traiterCampagne({ id: "j1", payload: { campagneId: "k1", phase: "ENVOI" } });
    expect(statutDe("d1")).toEqual(expect.objectContaining({ statut: "EXCLU" }));
  });

  it("relance : désabonné depuis l'envoi → EXCLU ; a écrit depuis l'envoi → relance sautée (EXCLU)", async () => {
    h.campagne.findUnique.mockResolvedValue({ ...campagne, statut: "RELANCE_PLANIFIEE" });
    h.refusEnvoi.mockImplementation(async (_c: string, to: string) => (to === "julie@exemple.ca" ? "DESABONNE" : null));
    h.aEcritDepuis.mockResolvedValue(true);
    await traiterCampagne({ id: "j1", payload: { campagneId: "k1", phase: "RELANCE" } });
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(statutDe("d1")).toEqual(expect.objectContaining({ statut: "EXCLU" }));
    expect(statutDe("d2")).toEqual(expect.objectContaining({ statut: "EXCLU", erreur: expect.stringContaining("relance sautée") }));
    expect(h.aEcritDepuis).toHaveBeenCalledWith("paul@exemple.ca", d2.envoyeAt.getTime());
  });

  it("Gmail en panne pendant la relance : on relance quand même (au mieux)", async () => {
    h.campagne.findUnique.mockResolvedValue({ ...campagne, statut: "RELANCE_PLANIFIEE" });
    h.dest.findMany.mockResolvedValue([d2]);
    h.aEcritDepuis.mockRejectedValue(new Error("Gmail indisponible"));
    await traiterCampagne({ id: "j1", payload: { campagneId: "k1", phase: "RELANCE" } });
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(statutDe("d2")).toEqual(expect.objectContaining({ relanceEnvoyeAt: expect.any(Date) }));
  });
});

describe("relance à 10 h, heure de Québec (L2A-38)", () => {
  it("hiver (UTC-5) : 10 h à Québec = 15 h UTC, dans N jours civils de Québec", () => {
    // 16 déc. 2026, 23 h 30 à Québec (17 déc. 4 h 30 UTC) : le jour de base est le 16 à Québec.
    expect(dateRelanceCampagne(new Date("2026-12-17T04:30:00Z"), 5).toISOString()).toBe("2026-12-21T15:00:00.000Z");
  });
  it("été (UTC-4) : 10 h à Québec = 14 h UTC", () => {
    expect(dateRelanceCampagne(new Date("2026-07-01T12:00:00Z"), 1).toISOString()).toBe("2026-07-02T14:00:00.000Z");
  });
});
