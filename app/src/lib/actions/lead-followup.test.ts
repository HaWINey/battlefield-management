import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {
    lead: { findUnique: vi.fn(), update: vi.fn() },
    leadMessage: { findFirst: vi.fn(), create: vi.fn() },
    appointment: { findFirst: vi.fn() },
    contact: { findFirst: vi.fn() },
    soumission: { findFirst: vi.fn() },
    scheduledJob: { updateMany: vi.fn(), update: vi.fn() },
    activity: { create: vi.fn() },
  },
}));
vi.mock("@/lib/leads/cadences", () => ({ lireCadences: async () => ({ lead: [2, 4, 7], soumission: [2, 5, 10], filet: true }) }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: h.db, orgId: "org_principale" }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_principale" }));
vi.mock("@/lib/orchestrator", () => ({ isQuietHours: vi.fn(() => false), sendSms: vi.fn() }));
vi.mock("@/lib/gmail", () => ({ sendEmail: vi.fn(), aEcritDepuis: vi.fn(async () => false) }));
vi.mock("@/lib/notify-admin", () => ({ estContactInterne: vi.fn(() => false), lienCrm: vi.fn(() => ""), texterAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: vi.fn(async () => ({ nom: "Exemple", representant: null })) }));
vi.mock("@/lib/organisation/voix", () => ({ prenomSignataire: () => "Alex", presentation: () => "C'est Alex de Exemple." }));
vi.mock("@/lib/ia-leads/objectif-reglage", () => ({ lireObjectifIa: async () => "appel" }));
vi.mock("@/lib/chatbot/conversation-sociale", () => ({ clientActifSurMessagerie: vi.fn(async () => false) }));

import { pourquoiPasDeRelance, raisonSansRelance, traiterSuiviLead } from "./lead-followup";
import { sendSms } from "@/lib/orchestrator";
import { sendEmail } from "@/lib/gmail";

const LEAD = { optOut: false, archivedAt: null, source: "WEB", engagementStatus: "CONTACTE_AUTO", stage: "NOUVEAU" };

describe("raisonSansRelance (L2A-06) : le bouton dit la même chose que le job", () => {
  it("lead neuf, sans réponse ni RDV : la séquence part", () => expect(raisonSansRelance(LEAD)).toBeNull());
  it("chaque raison", () => {
    expect(raisonSansRelance({ ...LEAD, optOut: true })?.code).toBe("DESABONNE");
    expect(raisonSansRelance({ ...LEAD, archivedAt: new Date() })?.code).toBe("ARCHIVE");
    expect(raisonSansRelance({ ...LEAD, source: "PORTE_A_PORTE" })?.code).toBe("PORTE_A_PORTE");
    expect(raisonSansRelance({ ...LEAD, engagementStatus: "SOUMISSION_ENVOYEE" })?.code).toBe("CLOS");
    expect(raisonSansRelance({ ...LEAD, stage: "GAGNE" })?.code).toBe("CLOS");
    expect(raisonSansRelance({ ...LEAD, stage: "PLUS_TARD" })?.code).toBe("ETAPE");
    expect(raisonSansRelance(LEAD, { aRepondu: true })).toEqual({ code: "A_REPONDU", message: "Ce client a déjà répondu : fais une tâche ou un texto à la main." });
    expect(raisonSansRelance(LEAD, { aUnRdv: true })?.code).toBe("RDV");
    expect(raisonSansRelance({ ...LEAD, stage: "RDV_BOOKE" })?.code).toBe("RDV");
    expect(raisonSansRelance(LEAD, { jaseSurMessagerie: true })?.code).toBe("MESSAGERIE");
    expect(raisonSansRelance(LEAD, { aUneSoumission: true })?.code).toBe("SOUMISSION");
    expect(raisonSansRelance(LEAD, { aUnCanal: false })?.code).toBe("AUCUN_CANAL");
  });
});

beforeEach(() => {
  vi.clearAllMocks();
  h.db.lead.findUnique.mockResolvedValue({ ...LEAD, id: "L1", title: "Jean Tremblay", phone: "+14185551234", chatGuid: null, createdAt: new Date("2026-12-01T15:00:00Z"), qualificationData: {} });
  h.db.lead.update.mockResolvedValue({});
  h.db.leadMessage.findFirst.mockResolvedValue(null);
  h.db.leadMessage.create.mockResolvedValue({});
  h.db.appointment.findFirst.mockResolvedValue(null);
  h.db.contact.findFirst.mockResolvedValue({ email: "jean@exemple.ca" });
  h.db.soumission.findFirst.mockResolvedValue(null);
  h.db.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
  vi.mocked(sendSms).mockResolvedValue("SM1");
  vi.mocked(sendEmail).mockResolvedValue(undefined);
});

describe("pourquoiPasDeRelance (bouton « Démarrer les relances »)", () => {
  it("client qui a déjà répondu : la raison, en clair", async () => {
    h.db.leadMessage.findFirst.mockResolvedValue({ id: "m1" });
    expect(await pourquoiPasDeRelance("L1")).toBe("Ce client a déjà répondu : fais une tâche ou un texto à la main.");
  });
  it("suivis arrêtés à la main (HANDOFF) : redémarrage permis", async () => {
    h.db.lead.findUnique.mockResolvedValue({ ...LEAD, id: "L1", phone: "+14185551234", chatGuid: null, engagementStatus: "HANDOFF" });
    expect(await pourquoiPasDeRelance("L1")).toBeNull();
  });
});

describe("une relance ne part jamais deux fois (L2A-10)", () => {
  it("texto parti mais journal en échec : « envoye », pas de courriel en plus, pas d'exception", async () => {
    h.db.leadMessage.create.mockRejectedValue(new Error("base indisponible"));
    await expect(traiterSuiviLead({ id: "J1", payload: { leadId: "L1", step: "7j", canal: "texto" } })).resolves.toBe("envoye");
    expect(sendSms).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });
  it("texto en échec : le courriel prend le relais (comportement gardé)", async () => {
    vi.mocked(sendSms).mockRejectedValue(new Error("Twilio en panne"));
    await expect(traiterSuiviLead({ id: "J1", payload: { leadId: "L1", step: "7j", canal: "texto" } })).resolves.toBe("envoye");
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});
