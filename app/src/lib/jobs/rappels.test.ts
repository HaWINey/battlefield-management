import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  sendSms: vi.fn(),
  startChat: vi.fn(),
  sendEmail: vi.fn(),
  refusEnvoi: vi.fn(),
  todoCreate: vi.fn(),
  lead: null as Record<string, unknown> | null,
  client: null as Record<string, unknown> | null,
}));
vi.mock("@/lib/orchestrator", () => ({ sendSms: h.sendSms, formatHeureFR: () => "10 h 00" }));
vi.mock("@/lib/sms", () => ({ startChat: h.startChat }));
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail }));
vi.mock("@/lib/envoi/garde", () => ({ refusEnvoi: h.refusEnvoi }));
vi.mock("@/lib/chantier-notifs", () => ({ composeNotifChantier: () => "" }));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: async () => ({ nom: "Exemple" }) }));
vi.mock("@/lib/videotheque/serveur", () => ({ marquerEnvoiRappel: vi.fn(async () => undefined), preparerVideoRappel: vi.fn(async () => null) }));
vi.mock("@/lib/rencontre/video", () => ({ canalPrincipal: vi.fn(async () => null), estPremiereRencontre: vi.fn(async () => false) }));
vi.mock("./rappels-rdv", () => ({ dateToujoursPrevue: (a: Date | null, p?: string) => !!a && !!p && a.getTime() === new Date(p).getTime() }));
vi.mock("./rappels-delais", () => ({ estTypeAppel: () => false }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_principale" }));
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_principale",
    db: {
      lead: { findUnique: async () => h.lead },
      client: { findUnique: async () => h.client },
      leadMessage: { create: vi.fn() },
      activity: { create: vi.fn() },
      todo: { findFirst: vi.fn(async () => null), create: h.todoCreate },
    },
  }),
}));
import { handleRappelRdv, handleRappelRdvClient } from "./rappels";

const RDV = new Date("2026-12-20T15:00:00Z");

beforeEach(() => {
  for (const f of [h.sendSms, h.startChat, h.sendEmail, h.refusEnvoi, h.todoCreate]) f.mockReset();
  h.refusEnvoi.mockResolvedValue(null);
  h.lead = {
    id: "L1", title: "Jean Test", optOut: false, archivedAt: null, stage: "RDV_BOOKE", chatGuid: "SMS;-;+14185551234", phone: "+14185551234", rdvAt: RDV,
    contacts: [{ nom: "Jean Test", email: "jean@exemple.ca", telephone: null }], appointments: [],
  };
  h.client = { id: "C1", name: "Marie Client", phone: "+14185559999", email: null, emailOptOut: false, rdvAt: RDV, contacts: [] };
});

const job = (payload: Record<string, unknown>) => ({ id: "J1", payload: { prevuA: RDV.toISOString(), ...payload } });

describe("rappel de RDV et désabonnement des textos (L1-01)", () => {
  it("numéro abonné : texto ET courriel, classés CLIENT_TRANSACTION automatiques", async () => {
    await handleRappelRdv(job({ leadId: "L1" }));
    expect(h.sendSms).toHaveBeenCalledWith(expect.anything(), expect.any(String), expect.objectContaining({ categorie: "CLIENT_TRANSACTION", automatique: true, leadId: "L1" }));
    expect(h.sendEmail.mock.calls[0][0].envoi).toMatchObject({ categorie: "CLIENT_TRANSACTION", automatique: true });
  });
  it("lead désabonné des textos (STOP) : pas de texto, le rappel part par courriel", async () => {
    h.lead = { ...h.lead, optOut: true };
    h.refusEnvoi.mockResolvedValue("DESABONNE");
    await handleRappelRdv(job({ leadId: "L1" }));
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.todoCreate).not.toHaveBeenCalled();
  });
  it("désabonné et sans adresse : rien n'est envoyé, une tâche pour l'admin", async () => {
    h.lead = { ...h.lead, contacts: [{ nom: "Jean Test", email: null, telephone: null }] };
    h.refusEnvoi.mockResolvedValue("DESABONNE");
    await handleRappelRdv(job({ leadId: "L1" }));
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.todoCreate.mock.calls[0][0].data).toMatchObject({ leadId: "L1", statut: "A_FAIRE", origine: "RAPPEL_RDV" });
  });
  it("lead archivé : aucun rappel", async () => {
    h.lead = { ...h.lead, archivedAt: new Date("2026-12-15T12:00:00Z") };
    await handleRappelRdv(job({ leadId: "L1" }));
    expect(h.sendSms).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
  });
  it("fiche client désabonnée sans adresse : pas de texto, tâche pour l'admin", async () => {
    h.refusEnvoi.mockResolvedValue("DESABONNE");
    await handleRappelRdvClient(job({ clientId: "C1" }));
    expect(h.startChat).not.toHaveBeenCalled();
    expect(h.todoCreate.mock.calls[0][0].data).toMatchObject({ clientId: "C1", origine: "RAPPEL_RDV" });
  });
  it("lecture du désabonnement en panne : le texto part (la garde de sendText tranchera)", async () => {
    h.refusEnvoi.mockRejectedValue(new Error("base indisponible"));
    await handleRappelRdvClient(job({ clientId: "C1" }));
    expect(h.startChat).toHaveBeenCalledWith("+14185559999", expect.any(String), expect.objectContaining({ categorie: "CLIENT_TRANSACTION" }));
  });
});
