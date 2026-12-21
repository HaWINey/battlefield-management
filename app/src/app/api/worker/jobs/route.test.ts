/**
 * Tests d'acceptation — Phase 4 : Rappels (worker ScheduledJob).
 * Critère : RDV proche → rappels déclenchés (délais réduits via fake timers).
 * Couvre : auth du worker, gabarits 24 h (« demain ») et 2 h, SMS différé
 * SEND_SMS (heures de silence), opt-out, lead perdu, réessai sur échec.
 * Aucun réseau ni DB : prisma, gmail et l'envoi SMS sont mockés.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      scheduledJob: { findMany: fn(), update: fn() },
      lead: { findUnique: fn(), updateMany: fn().mockResolvedValue({ count: 0 }) },
      leadMessage: { create: fn() },
      organization: { findMany: vi.fn(async () => [{ id: "org_principale" }]) },
    },
    res: { reserver: fn(), terminer: fn(), echec: fn(), recuperer: fn() },
    sendSms: fn(),
    sendEmail: fn(),
    startChat: fn(),
  };
});

vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale" };
});
vi.mock("@/lib/prisma", () => ({ prisma: h.db, prismaPlateforme: h.db, sqlOrg: () => h.db, horsOrganisation: (fn: () => Promise<unknown>) => fn() }));
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail }));
vi.mock("@/lib/orchestrator", () => ({ sendSms: h.sendSms, formatHeureFR: () => "10h00" }));
vi.mock("@/lib/sms", () => ({ startChat: h.startChat, sendText: vi.fn() }));
vi.mock("@/lib/jobs/reservation", () => ({
  reserverJobsDus: h.res.reserver,
  terminerJob: h.res.terminer,
  echecJob: h.res.echec,
  recupererJobsBloques: h.res.recuperer,
}));
vi.mock("@/lib/partenaires/reponses", () => ({ scannerReponsesCourriel: async () => 0 }));
vi.mock("@/lib/partenaires/resume-matin", () => ({ envoyerResumeMatin: async () => false }));
vi.mock("@/lib/sous-traitants/reponses-prix", () => ({ scannerReponsesSousTraitants: async () => 0 }));
vi.mock("@/lib/leads/apres-rdv", () => ({ avancerApresRdv: async () => 0 }));
// Verrou des tâches périodiques (L2B-40) : testé à part (lib/jobs/verrou-periodique.int.test.ts) ; ici, toujours pris.
vi.mock("@/lib/jobs/verrou-periodique", () => ({ uneSeuleFois: async (_cle: string, fn: () => Promise<unknown>) => ({ fait: true, valeur: await fn() }) }));
vi.mock("@/lib/notify-admin", () => ({ suivreSante: async () => undefined, alerterBug: vi.fn(async () => false), texterAdmin: async () => undefined , texterAdminSeulement: async () => undefined, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));

import { POST } from "./route";
// Module 13 : toutes les fonctions incluses (le contrôle est testé dans lib/acces).
vi.mock("@/lib/acces/droits", () => ({ exigerFonction: async () => undefined, estFonctionNonIncluse: () => false }));

function requete(secret?: string): Request {
  return new Request("http://localhost/api/worker/jobs", {
    method: "POST",
    headers: secret ? { "x-worker-secret": secret } : {},
  });
}

function jobRappel(overrides: Record<string, unknown> = {}) {
  return {
    id: "job1",
    organizationId: "org_principale",
    type: "RAPPEL_RDV",
    status: "PENDING",
    runAt: new Date(Date.now() - 60000),
    payload: { leadId: "lead1", step: "24h", appointmentId: "apt1" },
    ...overrides,
  };
}

function leadAvecRdv(dansMs: number, overrides: Record<string, unknown> = {}) {
  return {
    id: "lead1",
    title: "Jean Tremblay",
    stage: "QUALIFIE",
    phone: "+14185551234",
    chatGuid: "iMessage;-;+14185551234",
    rdvAt: null,
    contacts: [],
    appointments: [
      { id: "apt1", statut: "CONFIRME", dateHeure: new Date(Date.now() + dansMs) },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 6, 8, 10, 0));
  vi.stubEnv("INTAKE_SECRET", "test-secret");
  h.db.scheduledJob.findMany.mockResolvedValue([]);
  h.res.reserver.mockResolvedValue([]);
  h.res.terminer.mockResolvedValue(undefined);
  h.res.echec.mockResolvedValue({ statut: "PENDING", essais: 1 });
  h.res.recuperer.mockResolvedValue(0);
  h.startChat.mockResolvedValue({ chatGuid: "g", providerId: "p" });
  h.db.scheduledJob.update.mockResolvedValue({});
  h.db.leadMessage.create.mockResolvedValue({});
  h.sendSms.mockResolvedValue("prov1");
  h.sendEmail.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("POST /api/worker/jobs — auth", () => {
  it("refuse sans le secret worker", async () => {
    const res = await POST(requete());
    expect(res.status).toBe(401);
    expect(h.res.reserver).not.toHaveBeenCalled();
  });

  it("refuse avec un mauvais secret", async () => {
    const res = await POST(requete("mauvais"));
    expect(res.status).toBe(401);
  });
});

describe("RAPPEL_RDV — RDV proche → rappels déclenchés (délais réduits)", () => {
  it("rappel 24 h : gabarit « demain » envoyé par SMS, journalisé, job DONE", async () => {
    h.res.reserver.mockResolvedValue([jobRappel()]);
    h.db.lead.findUnique.mockResolvedValue(leadAvecRdv(24 * 3600_000));

    const res = await POST(requete("test-secret"));
    const data = await res.json();

    expect(data).toMatchObject({ ok: true, processed: 1, archived: 0 });
    expect(h.sendSms).toHaveBeenCalledTimes(1);
    const [leadArg, body] = h.sendSms.mock.calls[0];
    expect(leadArg.id).toBe("lead1");
    expect(body).toContain("demain");
    expect(body).toContain("Exemple Construction");
    expect(h.db.leadMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ channel: "SMS", direction: "OUTBOUND" }),
      }),
    );
    expect(h.res.terminer).toHaveBeenCalledWith("job1", false);
  });

  it("rappel 2 h : gabarit « dans environ 2 heures »", async () => {
    h.res.reserver.mockResolvedValue([
      jobRappel({ payload: { leadId: "lead1", step: "2h", appointmentId: "apt1" } }),
    ]);
    h.db.lead.findUnique.mockResolvedValue(leadAvecRdv(2 * 3600_000));

    await POST(requete("test-secret"));

    expect(h.sendSms).toHaveBeenCalledTimes(1);
    expect(h.sendSms.mock.calls[0][1]).toContain("dans environ 2 heures");
  });

  it("envoie aussi un courriel quand le contact a une adresse", async () => {
    h.res.reserver.mockResolvedValue([jobRappel()]);
    h.db.lead.findUnique.mockResolvedValue(
      leadAvecRdv(24 * 3600_000, {
        contacts: [{ nom: "Jean Tremblay", email: "jean@example.com", telephone: null }],
      }),
    );

    await POST(requete("test-secret"));

    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.sendEmail.mock.calls[0][0]).toEqual(
      expect.objectContaining({ to: "jean@example.com" }),
    );
  });

  it("lead PERDU → aucun envoi, mais le job est clos", async () => {
    h.res.reserver.mockResolvedValue([jobRappel()]);
    h.db.lead.findUnique.mockResolvedValue(leadAvecRdv(24 * 3600_000, { stage: "PERDU" }));

    const res = await POST(requete("test-secret"));

    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect((await res.json()).processed).toBe(1);
    expect(h.res.terminer).toHaveBeenCalled();
  });
});

describe("SEND_SMS — SMS différé des heures de silence", () => {
  const jobSms = {
    id: "job2",
    organizationId: "org_principale",
    type: "SEND_SMS",
    status: "PENDING",
    runAt: new Date(Date.now() - 60000),
    payload: { leadId: "lead1", body: "Bonne question! C'est pour quand environ?" },
  };

  it("envoie le SMS différé au lead puis clôt le job", async () => {
    h.res.reserver.mockResolvedValue([jobSms]);
    h.db.lead.findUnique.mockResolvedValue(leadAvecRdv(0, { optOut: false }));

    const res = await POST(requete("test-secret"));

    expect(h.sendSms).toHaveBeenCalledTimes(1);
    expect(h.sendSms.mock.calls[0][1]).toBe("Bonne question! C'est pour quand environ?");
    expect((await res.json()).processed).toBe(1);
    expect(h.res.terminer).toHaveBeenCalledWith("job2", false);
  });

  it("lead opt-out entre-temps → rien n'est envoyé, job clos", async () => {
    h.res.reserver.mockResolvedValue([jobSms]);
    h.db.lead.findUnique.mockResolvedValue(leadAvecRdv(0, { optOut: true }));

    await POST(requete("test-secret"));

    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.res.terminer).toHaveBeenCalled();
  });

  it("échec d'envoi → job non clos, échec enregistré pour un nouvel essai différé", async () => {
    h.res.reserver.mockResolvedValue([jobSms]);
    h.db.lead.findUnique.mockResolvedValue(leadAvecRdv(0, { optOut: false }));
    h.sendSms.mockRejectedValue(new Error("BlueBubbles injoignable"));

    const res = await POST(requete("test-secret"));

    expect((await res.json()).processed).toBe(0);
    expect(h.res.terminer).not.toHaveBeenCalled();
    expect(h.res.echec).toHaveBeenCalledTimes(1);
  });
});

describe("Répartiteur — cas généraux", () => {
  it("RDV annulé → rien n'est envoyé (pas de repli sur un autre RDV), job clos", async () => {
    h.res.reserver.mockResolvedValue([jobRappel()]);
    h.db.lead.findUnique.mockResolvedValue(
      leadAvecRdv(24 * 3600_000, {
        appointments: [
          { id: "apt1", statut: "ANNULE", dateHeure: new Date(Date.now() + 24 * 3600_000) },
          { id: "apt2", statut: "CONFIRME", dateHeure: new Date(Date.now() + 48 * 3600_000) },
        ],
      }),
    );
    await POST(requete("test-secret"));
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.res.terminer).toHaveBeenCalledWith("job1", false);
  });

  it("NOTIF_CHANTIER est envoyée (avant : marquée DONE sans envoi par /jobs)", async () => {
    h.res.reserver.mockResolvedValue([
      { id: "job3", organizationId: "org_principale", type: "NOTIF_CHANTIER", status: "RUNNING", runAt: new Date(), payload: { phone: "+14185550000", nomClient: "Jean", taches: ["Pavé"] } },
    ]);
    await POST(requete("test-secret"));
    expect(h.startChat).toHaveBeenCalledTimes(1);
    expect(h.startChat.mock.calls[0][0]).toBe("+14185550000");
    expect(h.res.terminer).toHaveBeenCalledWith("job3", false);
  });

  it("type inconnu → échec enregistré (jamais clos en silence)", async () => {
    h.res.reserver.mockResolvedValue([{ id: "job4", organizationId: "org_principale", type: "TYPE_FANTOME", status: "RUNNING", runAt: new Date(), payload: {} }]);
    const res = await POST(requete("test-secret"));
    expect(h.res.terminer).not.toHaveBeenCalled();
    expect(h.res.echec).toHaveBeenCalledTimes(1);
    expect((await res.json()).echecs).toBe(1);
  });

  it("5e échec → FAILED et alerte à l'admin", async () => {
    h.res.reserver.mockResolvedValue([jobSms5()]);
    h.db.lead.findUnique.mockResolvedValue(leadAvecRdv(0, { optOut: false }));
    h.sendSms.mockRejectedValue(new Error("Twilio en panne"));
    h.res.echec.mockResolvedValue({ statut: "FAILED", essais: 5 });
    const { alerterBug } = await import("@/lib/notify-admin");
    await POST(requete("test-secret"));
    expect(alerterBug).toHaveBeenCalledWith("job-SEND_SMS", expect.stringContaining("5 échecs"));
  });
});

function jobSms5() {
  return { id: "job5", organizationId: "org_principale", type: "SEND_SMS", status: "RUNNING", runAt: new Date(), payload: { leadId: "lead1", body: "x", _essais: 4 } };
}

describe("Répartiteur — organisation du job (étape 7, T7.10)", () => {
  it("le handler s'exécute dans l'organisation de SON job (getOrgId)", async () => {
    const { getOrgId } = await import("@/lib/organisation/contexte");
    const vus: string[] = [];
    h.startChat.mockImplementation(async () => {
      vus.push(await getOrgId());
      return { chatGuid: "g", providerId: "p" };
    });
    h.res.reserver.mockResolvedValue([
      { id: "jA", organizationId: "org_principale", type: "NOTIF_CHANTIER", status: "RUNNING", runAt: new Date(), payload: { phone: "+14185550000", nomClient: "A", taches: ["x"] } },
      { id: "jB", organizationId: "org_b", type: "NOTIF_CHANTIER", status: "RUNNING", runAt: new Date(), payload: { phone: "+14185550001", nomClient: "B", taches: ["y"] } },
    ]);
    await POST(requete("test-secret"));
    expect(vus).toEqual(["org_principale", "org_b"]);
  });
});
