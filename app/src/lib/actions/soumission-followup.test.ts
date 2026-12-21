/**
 * Tests d'acceptation — Phase 5 : Suivis de soumission.
 * Critère : réponse du lead → les suivis restants sont annulés.
 * Couvre : planification J+2/5/10 à 10h, gabarits 2j/5j/10j, annulation sur
 * réponse (+ notification l'admin), soumission tranchée → skip, heures de
 * silence → report, marquerSoumissionEnvoyee.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      scheduledJob: { create: fn(), update: fn(), updateMany: fn(), findMany: fn() },
      lead: { findUnique: fn(), update: fn() },
      leadMessage: { create: fn(), findFirst: fn() },
      quote: { findUnique: fn(), findFirst: fn() },
      soumission: { findFirst: fn(), create: fn(), update: fn() },
      contact: { findFirst: fn() },
      vueSoumission: { aggregate: fn() },
      activity: { create: fn() },
    },
    aEcritDepuis: fn(),
    surOuverture: fn(),
    sendSms: fn(),
    sendEmail: fn(),
    texterAdmin: fn(),
  };
});

// Phase 4 : délais réglables (lib/leads/cadences.ts) = valeurs de départ dans ces tests.
vi.mock("@/lib/leads/cadences", () => ({ lireCadences: async () => ({ lead: [2, 4, 7], soumission: [2, 5, 10], filet: true }) }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale" };
});
vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: h.texterAdmin , texterAdminSeulement: h.texterAdmin, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail, aEcritDepuis: h.aEcritDepuis }));
vi.mock("@/lib/soumissions/a-signer", () => ({ DEBUT_COMPTE_VUES: new Date("2026-11-23T00:00:00Z"), surOuvertureSoumission: h.surOuverture }));
vi.mock("@/lib/orchestrator", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/orchestrator")>();
  return { ...real, sendSms: h.sendSms };
});

import {
  annulerSuivisRestants,
  marquerSoumissionEnvoyee,
  planifierSuivisSoumission,
  traiterSuiviSoumission,
} from "@/lib/actions/soumission-followup";

function leadFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "lead1",
    title: "Jean Tremblay",
    phone: "+14185551234",
    chatGuid: "iMessage;-;+14185551234",
    optOut: false,
    engagementStatus: "SOUMISSION_ENVOYEE",
    qualificationData: { type_projet: "pavage", prenom: "Jean" },
    ...overrides,
  };
}

function jobSuivi(step = "2j") {
  return {
    id: "job-suivi-1",
    type: "SUIVI_SOUMISSION",
    status: "PENDING",
    runAt: new Date(Date.now() - 60000),
    payload: { leadId: "lead1", step },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-08T18:00:00Z")); // mercredi 8 juillet 2026, 14 h heure de Québec
  vi.stubEnv("QUIET_HOURS", "21-09");
  vi.stubEnv("FOLLOWUP_OFFSETS_DAYS", "2,5,10");
  h.db.scheduledJob.create.mockResolvedValue({});
  h.db.scheduledJob.update.mockResolvedValue({});
  h.db.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
  h.db.scheduledJob.findMany.mockResolvedValue([]);
  h.db.lead.findUnique.mockResolvedValue(leadFixture());
  h.db.lead.update.mockResolvedValue({});
  h.db.leadMessage.create.mockResolvedValue({});
  h.db.leadMessage.findFirst.mockResolvedValue(null);
  h.db.quote.findFirst.mockResolvedValue({ status: "ENVOYE" });
  h.db.soumission.findFirst.mockResolvedValue({ id: "soum1", envoyeeAt: new Date(2026, 6, 7, 9, 0) });
  h.db.contact.findFirst.mockResolvedValue(null); // pas de courriel au dossier par défaut
  h.sendSms.mockResolvedValue("prov1");
  h.sendEmail.mockResolvedValue(undefined);
  h.db.vueSoumission.aggregate.mockResolvedValue({ _count: { _all: 0 }, _max: { createdAt: null } });
  h.db.activity.create.mockResolvedValue({});
  h.aEcritDepuis.mockResolvedValue(false);
  h.surOuverture.mockResolvedValue(undefined);
  h.texterAdmin.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("planifierSuivisSoumission — J+2 / J+5 / J+10 à 10h", () => {
  it("crée les 3 jobs aux bonnes dates avec les bons steps", async () => {
    await planifierSuivisSoumission("lead1");

    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(3);
    const jobs = h.db.scheduledJob.create.mock.calls.map((c) => c[0].data);
    expect(jobs.map((j) => j.type)).toEqual(["SUIVI_SOUMISSION", "SUIVI_SOUMISSION", "SUIVI_SOUMISSION"]);
    expect(jobs.map((j) => j.payload.step)).toEqual(["2j", "5j", "10j"]);
    expect(jobs[0].runAt).toEqual(new Date("2026-07-10T14:00:00Z")); // J+2 à 10 h, heure de Québec
    expect(jobs[1].runAt).toEqual(new Date("2026-07-13T14:00:00Z")); // J+5
    expect(jobs[2].runAt).toEqual(new Date("2026-07-18T14:00:00Z")); // J+10
  });
});

describe("annulerSuivisRestants", () => {
  it("annule tous les suivis PENDING du lead", async () => {
    await annulerSuivisRestants("lead1");
    expect(h.db.scheduledJob.updateMany).toHaveBeenCalledWith({
      where: {
        type: "SUIVI_SOUMISSION",
        status: "PENDING",
        payload: { path: ["leadId"], equals: "lead1" },
        organizationId: "org_principale",
      },
      data: { status: "CANCELLED" },
    });
  });
});

describe("plusieurs soumissions pour le même lead (projets différents)", () => {
  it("annulerSuivisRestants avec une soumission : seulement ses relances (et celles d'avant, sans soumission)", async () => {
    h.db.scheduledJob.findMany.mockResolvedValue([
      { id: "j-a", payload: { leadId: "lead1", quoteId: "qA", step: "2j" } },
      { id: "j-b", payload: { leadId: "lead1", quoteId: "qB", step: "2j" } },
      { id: "j-vieux", payload: { leadId: "lead1", step: "5j" } },
    ]);
    await annulerSuivisRestants("lead1", "qA");
    expect(h.db.scheduledJob.updateMany).toHaveBeenCalledTimes(1);
    expect(h.db.scheduledJob.updateMany.mock.calls[0][0].where.id).toEqual({ in: ["j-a", "j-vieux"] });
  });

  it("les relances portent la soumission visée", async () => {
    await planifierSuivisSoumission("lead1", "qB");
    expect(h.db.scheduledJob.create.mock.calls.map((c) => c[0].data.payload.quoteId)).toEqual(["qB", "qB", "qB"]);
  });

  it("lead déjà gagné par une autre soumission : la relance de la 2e soumission part quand même", async () => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ engagementStatus: "GAGNE", stage: "GAGNE" }));
    h.db.quote.findUnique.mockResolvedValue({ status: "ENVOYE", projectId: null });
    const r = await traiterSuiviSoumission({ id: "job1", payload: { leadId: "lead1", quoteId: "qB", step: "2j" } });
    expect(r).toBe("envoye");
    expect(h.sendSms).toHaveBeenCalledTimes(1);
  });

  it("soumission visée signée, refusée ou déjà rangée dans un projet : aucune relance", async () => {
    for (const q of [{ status: "ACCEPTE", projectId: null }, { status: "REFUSE", projectId: null }, { status: "ENVOYE", projectId: "p1" }, null]) {
      h.db.quote.findUnique.mockResolvedValue(q);
      expect(await traiterSuiviSoumission({ id: "job1", payload: { leadId: "lead1", quoteId: "qB", step: "2j" } })).toBe("saute");
    }
    expect(h.sendSms).not.toHaveBeenCalled();
  });

  it("2e soumission envoyée à un lead qui a déjà un projet : le lead ne recule pas dans le tableau", async () => {
    h.db.quote.findUnique.mockResolvedValue({ id: "qB", leadId: "lead1", total: 5000 });
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ stage: "EN_COURS" }));
    h.db.soumission.findFirst.mockResolvedValue(null);
    await marquerSoumissionEnvoyee("qB");
    expect(h.db.lead.update).not.toHaveBeenCalled();
    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(3);
  });
});

describe("marquerSoumissionEnvoyee", () => {
  it("annule les anciens suivis, crée la soumission, bascule le lead, replanifie", async () => {
    h.db.quote.findUnique.mockResolvedValue({ id: "q1", leadId: "lead1", total: 8000 });
    h.db.soumission.findFirst.mockResolvedValue(null);

    await marquerSoumissionEnvoyee("q1");

    expect(h.db.scheduledJob.updateMany).toHaveBeenCalled(); // pas de doublons
    expect(h.db.soumission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ leadId: "lead1", quoteId: "q1", statut: "ENVOYEE" }),
      }),
    );
    expect(h.db.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { engagementStatus: "SOUMISSION_ENVOYEE", stage: "SOUMISSION" },
      }),
    );
    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(3);
  });
});

describe("traiterSuiviSoumission — handler partagé des deux workers", () => {
  it("envoie le gabarit 2j par SMS et journalise", async () => {
    const resultat = await traiterSuiviSoumission(jobSuivi("2j"));

    expect(resultat).toBe("envoye");
    expect(h.sendSms).toHaveBeenCalledTimes(1);
    const [leadArg, body] = h.sendSms.mock.calls[0];
    expect(leadArg.id).toBe("lead1");
    expect(body).toContain("Jean");
    expect(body).toContain("soumission");
    expect(body).toContain("pavage");
    expect(h.db.leadMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ direction: "OUTBOUND", channel: "SMS" }),
      }),
    );
  });

  it("phase 2 : un canal à la fois — J+2 par courriel quand le client en a un, aucun texto", async () => {
    h.db.contact.findFirst.mockResolvedValue({ email: "jean@exemple.ca" });
    expect(await traiterSuiviSoumission(jobSuivi("2j"))).toBe("envoye");
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.sendEmail.mock.calls[0][0].html).not.toContain("L'équipe");
  });

  it("phase 2 : J+5 par texto seulement", async () => {
    h.db.contact.findFirst.mockResolvedValue({ email: "jean@exemple.ca" });
    await traiterSuiviSoumission(jobSuivi("5j"));
    expect(h.sendSms).toHaveBeenCalledTimes(1);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("phase 2 : soumission ouverte plusieurs fois cette semaine → aucun message, tâche d'appel", async () => {
    h.db.contact.findFirst.mockResolvedValue({ email: "jean@exemple.ca" });
    h.db.vueSoumission.aggregate.mockResolvedValue({ _count: { _all: 3 }, _max: { createdAt: new Date() } });
    h.db.quote.findUnique.mockResolvedValue({ status: "ENVOYE", projectId: null });
    const j = jobSuivi("2j");
    expect(await traiterSuiviSoumission({ ...j, payload: { ...(j.payload as object), quoteId: "q1" } })).toBe("saute");
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.surOuverture).toHaveBeenCalled();
  });

  it("phase 2 : le client a répondu au courriel de la soumission → relances arrêtées, l'admin avisé", async () => {
    h.db.contact.findFirst.mockResolvedValue({ email: "jean@exemple.ca" });
    h.aEcritDepuis.mockResolvedValue(true);
    expect(await traiterSuiviSoumission(jobSuivi("5j"))).toBe("annule");
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalled();
  });

  it("texte modifié à la main dans le plan de suivi : il remplace le gabarit", async () => {
    const j = jobSuivi("5j");
    await traiterSuiviSoumission({ ...j, payload: { ...(j.payload as object), message: "Bonjour Jean, petit mot écrit à la main." } });
    expect(h.sendSms.mock.calls[0][1]).toBe("Bonjour Jean, petit mot écrit à la main.");
  });

  it("gabarit 10j = dernier suivi", async () => {
    await traiterSuiviSoumission(jobSuivi("10j"));
    expect(h.sendSms.mock.calls[0][1]).toContain("Dernier suivi");
  });

  it("CRITÈRE : le lead a répondu depuis l'envoi → annule les suivis restants, n'envoie rien (pas de 2e alerte)", async () => {
    // Soumission envoyée le 7 juillet 9h; le lead a répondu le 8 juillet 11h
    h.db.leadMessage.findFirst.mockResolvedValue({
      direction: "INBOUND",
      createdAt: new Date(2026, 6, 8, 11, 0),
    });

    const resultat = await traiterSuiviSoumission(jobSuivi("2j"));

    expect(resultat).toBe("annule");
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.db.scheduledJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "CANCELLED" } }),
    );
    // La réponse a déjà alerté l'admin à son arrivée (sms-entrant / orchestrateur) : pas de 2e texto (2026-11-20).
    expect(h.texterAdmin).not.toHaveBeenCalled();
  });

  it("réponse ANTÉRIEURE à l'envoi de la soumission → le suivi part quand même", async () => {
    h.db.leadMessage.findFirst.mockResolvedValue({
      direction: "INBOUND",
      createdAt: new Date(2026, 6, 6, 15, 0), // avant l'envoi du 7 juillet
    });

    const resultat = await traiterSuiviSoumission(jobSuivi("2j"));

    expect(resultat).toBe("envoye");
    expect(h.sendSms).toHaveBeenCalledTimes(1);
  });

  it("soumission déjà tranchée (ACCEPTE) → skip sans envoi", async () => {
    h.db.quote.findFirst.mockResolvedValue({ status: "ACCEPTE" });
    const resultat = await traiterSuiviSoumission(jobSuivi("5j"));
    expect(resultat).toBe("saute");
    expect(h.sendSms).not.toHaveBeenCalled();
  });

  it.each(["GAGNE", "PERDU", "PAS_SUR", "PLUS_TARD", "A_RELANCER"])("lead converti / tranché (étape %s) mais engagementStatus resté SOUMISSION_ENVOYEE → skip", async (stage) => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ stage, engagementStatus: "SOUMISSION_ENVOYEE" }));
    const resultat = await traiterSuiviSoumission(jobSuivi("10j"));
    expect(resultat).toBe("saute");
    expect(h.sendSms).not.toHaveBeenCalled();
  });

  it("lead archivé → skip", async () => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ archivedAt: new Date(2026, 6, 8) }));
    expect(await traiterSuiviSoumission(jobSuivi("5j"))).toBe("saute");
    expect(h.sendSms).not.toHaveBeenCalled();
  });

  it("lead en HANDOFF → skip", async () => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ engagementStatus: "HANDOFF" }));
    const resultat = await traiterSuiviSoumission(jobSuivi("2j"));
    expect(resultat).toBe("saute");
    expect(h.sendSms).not.toHaveBeenCalled();
  });

  it("courriel au dossier → J+2 part par courriel seulement (un canal à la fois depuis la phase 2)", async () => {
    h.db.contact.findFirst.mockResolvedValue({ email: "jean@exemple.ca" });

    const resultat = await traiterSuiviSoumission(jobSuivi("2j"));

    expect(resultat).toBe("envoye");
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.sendEmail.mock.calls[0][0].to).toBe("jean@exemple.ca");
    // Convention Exemple : aucun prix dans le courriel — le gabarit n'en contient pas
    expect(h.sendEmail.mock.calls[0][0].html).not.toMatch(/\d+\s*\$/);
    const canaux = h.db.leadMessage.create.mock.calls.map((c) => c[0].data.channel);
    expect(canaux).toEqual(["EMAIL"]);
  });

  it("texto en panne mais courriel OK → suivi envoyé quand même + alerte l'admin", async () => {
    h.db.contact.findFirst.mockResolvedValue({ email: "jean@exemple.ca" });
    h.sendSms.mockRejectedValue(new Error("BlueBubbles 500 Message Send Error"));

    const resultat = await traiterSuiviSoumission(jobSuivi("5j"));

    expect(resultat).toBe("envoye");
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
    expect(h.texterAdmin.mock.calls[0][0]).toContain("texto en échec");
    const canaux = h.db.leadMessage.create.mock.calls.map((c) => c[0].data.channel);
    expect(canaux).toEqual(["EMAIL"]);
  });

  it("texto ET courriel en panne → erreur remontée (job réessayé) + alerte l'admin", async () => {
    h.db.contact.findFirst.mockResolvedValue({ email: "jean@exemple.ca" });
    h.sendSms.mockRejectedValue(new Error("BlueBubbles 500"));
    h.sendEmail.mockRejectedValue(new Error("Gmail non autorisé"));

    await expect(traiterSuiviSoumission(jobSuivi("2j"))).rejects.toThrow("Suivi non livré");
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
    expect(h.db.leadMessage.create).not.toHaveBeenCalled();
  });

  it("texto en panne et aucun courriel au dossier → erreur remontée (job réessayé)", async () => {
    h.sendSms.mockRejectedValue(new Error("BlueBubbles 500"));

    await expect(traiterSuiviSoumission(jobSuivi("2j"))).rejects.toThrow("Suivi non livré");
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
  });

  it("heures de silence → job reporté à la fin de la plage, pas d'envoi", async () => {
    vi.setSystemTime(new Date("2026-07-09T02:30:00Z")); // 22h30 heure de Québec, QUIET_HOURS=21-09

    const resultat = await traiterSuiviSoumission(jobSuivi("2j"));

    expect(resultat).toBe("reporte");
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.db.scheduledJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-suivi-1", organizationId: "org_principale" },
        data: expect.objectContaining({ status: "PENDING" }),
      }),
    );
    const runAt = h.db.scheduledJob.update.mock.calls[0][0].data.runAt;
    expect(runAt.toISOString()).toBe("2026-07-09T13:00:00.000Z"); // le lendemain 9 h, heure de Québec
  });
});
