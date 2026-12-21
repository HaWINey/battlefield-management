/**
 * Tests d'acceptation — Phase 2 : Orchestrateur.
 * Critère : conversation qualifiée jusqu'à BOOK (créneaux envoyés au client).
 * Couvre aussi : opt-out déterministe, heures de silence, MAX_TURNS,
 * JSON illisible → HANDOFF, mode semi-auto.
 * Aucun réseau ni DB : prisma, BlueBubbles, Google Calendar et LLM sont mockés.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmCompleteOptions, LlmProvider } from "@/lib/llm";
import type { AiResponse } from "@/lib/lead-prompt";

// ─── Mocks hissés (partagés entre les factories vi.mock) ─────────────────────
const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      lead: { findUnique: fn(), update: fn() },
      leadMessage: { create: fn(), findFirst: fn() },
      appSetting: { createMany: fn(), deleteMany: fn() },
      todo: { create: fn(), findMany: vi.fn(async () => []) },
      scheduledJob: { create: fn() },
      appointment: { create: fn(), update: fn(), findMany: fn() },
      quote: { findMany: fn() },
    },
    sendText: fn(),
    startChat: fn(),
    texterAdmin: fn(),
    createCalendarEvent: fn(),
    proposeSlots: fn(),
    llmHolder: { provider: null as unknown as LlmProvider },
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/sms", () => ({ sendText: h.sendText, startChat: h.startChat }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: h.texterAdmin , texterAdminSeulement: h.texterAdmin, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));
vi.mock("@/lib/gmail", () => ({ createCalendarEvent: h.createCalendarEvent }));
vi.mock("@/lib/availability", () => ({ proposeSlots: h.proposeSlots, formatSlotFr: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale" };
});
vi.mock("@/lib/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/llm")>();
  return { ...real, getLlm: () => h.llmHolder.provider, getAssistantLlm: () => h.llmHolder.provider };
});

import { filetPeutReprendre, handleInboundMessage, isOptOut, isQuietHours } from "@/lib/orchestrator";

// ─── Aides ────────────────────────────────────────────────────────────────────
class FakeLlm implements LlmProvider {
  readonly name = "fake";
  calls: LlmCompleteOptions[] = [];
  private i = 0;
  constructor(private readonly reponses: string[]) {}
  async complete(opts: LlmCompleteOptions): Promise<string> {
    this.calls.push(opts);
    return this.reponses[Math.min(this.i++, this.reponses.length - 1)];
  }
}

function aiResponse(partiel: Partial<AiResponse>): AiResponse {
  return {
    reply: "OK!",
    fields: {
      type_projet: null,
      code_postal: null,
      adresse: null,
      residentiel_commercial: null,
      proprietaire_terrain: null,
      echeancier: null,
      budget_approximatif: null,
    },
    lead_status: "EN_CONVERSATION",
    next_action: "ASK",
    creneau_choisi: null,
    handoff_reason: null,
    ...partiel,
  };
}

const CONVERSATION_QUALIFIEE = [
  { direction: "OUTBOUND", body: "Bonjour! Ici Alex de Exemple Construction 😊 Comment allez-vous?" },
  { direction: "INBOUND", body: "Bonjour, j'aimerais faire paver mon entrée" },
  { direction: "OUTBOUND", body: "Beau projet! C'est pour quand environ?" },
  { direction: "INBOUND", body: "Cet été idéalement" },
  { direction: "OUTBOUND", body: "Avez-vous une fourchette de budget en tête?" },
  { direction: "INBOUND", body: "Environ 8000$" },
  { direction: "OUTBOUND", body: "Parfait! Aimeriez-vous qu'on envoie quelqu'un faire une soumission gratuite sur place?" },
  { direction: "INBOUND", body: "Oui ce serait parfait" },
];

function leadFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "lead1",
    title: "Jean Tremblay",
    chatGuid: "iMessage;-;+14185551234",
    phone: "+14185551234",
    optOut: false,
    engagementStatus: "EN_CONVERSATION",
    qualificationData: { type_projet: "pavage" },
    messages: CONVERSATION_QUALIFIEE,
    ...overrides,
  };
}

function dansXJours(jours: number, heure: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + jours);
  d.setHours(heure, 0, 0, 0);
  return d;
}

beforeEach(() => {
  vi.clearAllMocks();
  // Heure fixe en journée (13 h 30 à Québec) : rien ne part après 20 h (L2A-39), un build lancé le soir ne doit pas échouer.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T18:30:00Z"));
  vi.stubEnv("AUTO_MODE", "full");
  vi.stubEnv("QUIET_HOURS", "");
  vi.stubEnv("MAX_TURNS", "12");
  h.db.quote.findMany.mockResolvedValue([]);
  h.db.appointment.findMany.mockResolvedValue([]);
  h.db.appointment.create.mockResolvedValue({ id: "apt1" });
  h.db.lead.update.mockResolvedValue({});
  h.db.leadMessage.create.mockResolvedValue({});
  h.db.leadMessage.findFirst.mockResolvedValue(null);
  // Réservation unique par texto reçu : la 1re insertion réussit, les suivantes (même clé) échouent.
  const reservees = new Set<string>();
  h.db.appSetting.createMany.mockImplementation(async ({ data }: { data: { key: string }[] }) => {
    const k = data[0].key;
    if (reservees.has(k)) return { count: 0 };
    reservees.add(k);
    return { count: 1 };
  });
  h.db.appSetting.deleteMany.mockResolvedValue({ count: 0 });
  h.db.todo.create.mockResolvedValue({});
  h.db.scheduledJob.create.mockResolvedValue({});
  h.sendText.mockResolvedValue({ providerId: "prov1" });
  h.startChat.mockResolvedValue({ providerId: "prov2", chatGuid: "SMS;-;+14185551234" });
  h.texterAdmin.mockResolvedValue(undefined);
  h.proposeSlots.mockResolvedValue([
    { start: dansXJours(2, 10), end: dansXJours(2, 10) },
    { start: dansXJours(2, 14), end: dansXJours(2, 14) },
    { start: dansXJours(3, 9), end: dansXJours(3, 9) },
  ]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

// ─── Garde-fous déterministes (purs) ─────────────────────────────────────────
describe("isOptOut — désinscription CASL déterministe", () => {
  it.each(["STOP", "stop", "Arrêtez", "arrete", "désabonner", "retirez-moi"])(
    "détecte « %s »",
    (texte) => expect(isOptOut(texte)).toBe(true),
  );
  it("ne se déclenche pas sur un message normal", () => {
    expect(isOptOut("On peut arranger ça pour mardi?")).toBe(false);
    expect(isOptOut("Oui parfait pour la visite")).toBe(false);
  });
});

describe("isQuietHours — heures de silence", () => {
  // Heure de QUÉBEC (juillet = HAE, UTC−4), quel que soit le fuseau de la machine.
  const a = (h_: number) => new Date(Date.UTC(2026, 6, 8, h_ + 4, 30));
  it("plage à cheval sur minuit (21-09)", () => {
    expect(isQuietHours(a(22), "21-09")).toBe(true);
    expect(isQuietHours(a(3), "21-09")).toBe(true);
    expect(isQuietHours(a(10), "21-09")).toBe(false);
  });
  // L2A-39 : rien après 20 h, quel que soit le réglage (avant : 20 h 30 permis avec « 21-09 », tout permis sans réglage).
  it("rien après 20 h ni avant 8 h, même avec « 21-09 », sans réglage ou avec un réglage invalide", () => {
    expect(isQuietHours(a(20), "21-09")).toBe(true);
    expect(isQuietHours(a(23), undefined)).toBe(true);
    expect(isQuietHours(a(23), "n'importe quoi")).toBe(true);
    expect(isQuietHours(a(7), "")).toBe(true);
    expect(isQuietHours(a(19), undefined)).toBe(false);
  });
});

// ─── Critère d'acceptation : conversation qualifiée jusqu'à BOOK ─────────────
describe("handleInboundMessage — conversation qualifiée jusqu'à BOOK", () => {
  it("le lead qualifié qui accepte la visite reçoit les créneaux par SMS", async () => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture());
    h.llmHolder.provider = new FakeLlm([
      JSON.stringify(
        aiResponse({
          reply: "Super, je vous envoie nos disponibilités!",
          fields: {
            type_projet: "pavage",
            echeancier: "été 2026",
            budget_approximatif: "8000$",
            code_postal: null,
            adresse: null,
            residentiel_commercial: null,
            proprietaire_terrain: null,
          },
          lead_status: "QUALIFIE",
          next_action: "BOOK",
        }),
      ),
    ]);

    const r = await handleInboundMessage("lead1");

    expect(r.ok).toBe(true);
    expect(r.action).toBe("book");
    expect(r.engagementStatus).toBe("QUALIFIE");

    // L'IA a reçu tout l'historique (8 messages) + le prompt d'Jean
    const llm = h.llmHolder.provider as FakeLlm;
    expect(llm.calls[0]?.messages).toHaveLength(8);
    expect(llm.calls[0]?.system).toContain("Alex");

    // Le SMS envoyé contient les 3 créneaux proposés
    expect(h.sendText).toHaveBeenCalledTimes(1);
    const [guid, body] = h.sendText.mock.calls[0];
    expect(guid).toBe("iMessage;-;+14185551234");
    expect((body.match(/•/g) ?? []).length).toBe(3);
    expect(body).toContain("disponibilités");

    // Journalisé en OUTBOUND aiGenerated + statut persisté QUALIFIE
    expect(h.db.leadMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ direction: "OUTBOUND", aiGenerated: true }),
      }),
    );
    expect(h.db.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ engagementStatus: "QUALIFIE" }),
      }),
    );
  });

  it("aucun créneau disponible → HANDOFF + tâche HAUTE pour l'admin", async () => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture());
    h.proposeSlots.mockResolvedValue([]);
    h.llmHolder.provider = new FakeLlm([
      JSON.stringify(aiResponse({ lead_status: "QUALIFIE", next_action: "BOOK" })),
    ]);

    const r = await handleInboundMessage("lead1");
    expect(r.engagementStatus).toBe("HANDOFF");
    expect(h.texterAdmin).toHaveBeenCalled();
    const [, body] = h.sendText.mock.calls[0];
    expect(body).toContain("24 heures");
  });
});

// ─── Opt-out déterministe (sans IA) ───────────────────────────────────────────
describe("handleInboundMessage — opt-out", () => {
  it("STOP → opt-out immédiat, adieu envoyé, IA jamais appelée", async () => {
    h.db.lead.findUnique.mockResolvedValue(
      leadFixture({ messages: [...CONVERSATION_QUALIFIEE, { direction: "INBOUND", body: "STOP" }] }),
    );
    h.llmHolder.provider = new FakeLlm(["NE DOIT PAS ÊTRE APPELÉ"]);

    const r = await handleInboundMessage("lead1");

    expect(r).toEqual({ ok: true, action: "opt_out", engagementStatus: "OPT_OUT" });
    expect((h.llmHolder.provider as FakeLlm).calls).toHaveLength(0);
    expect(h.db.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ optOut: true, engagementStatus: "OPT_OUT" }),
      }),
    );
    expect(h.sendText).toHaveBeenCalledTimes(1);
    expect(h.sendText.mock.calls[0][1]).toContain("plus de messages");
  });

  it("lead déjà opt-out → aucun traitement", async () => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ optOut: true }));
    const r = await handleInboundMessage("lead1");
    expect(r.action).toBe("already_opted_out");
    expect(h.sendText).not.toHaveBeenCalled();
  });
});

// ─── Heures de silence ────────────────────────────────────────────────────────
describe("handleInboundMessage — heures de silence", () => {
  it("réponse en pleine nuit → SMS planifié à la fin du silence, pas d'envoi", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-09T02:30:00Z")); // 22h30 heure de Québec (HAE)
    vi.stubEnv("QUIET_HOURS", "21-09");
    h.db.lead.findUnique.mockResolvedValue(leadFixture());
    h.llmHolder.provider = new FakeLlm([
      JSON.stringify(aiResponse({ reply: "Bonne question! C'est pour quand environ?" })),
    ]);

    await handleInboundMessage("lead1");

    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(1);
    const job = h.db.scheduledJob.create.mock.calls[0][0].data;
    expect(job.type).toBe("SEND_SMS");
    expect(job.runAt.toISOString()).toBe("2026-07-09T13:00:00.000Z"); // le lendemain 9 h, heure de Québec
    expect(job.payload).toEqual(
      expect.objectContaining({ leadId: "lead1", body: "Bonne question! C'est pour quand environ?" }),
    );
  });
});

// ─── Garde-fous ───────────────────────────────────────────────────────────────
describe("handleInboundMessage — garde-fous", () => {
  it("MAX_TURNS atteint → HANDOFF sans appel IA", async () => {
    vi.stubEnv("MAX_TURNS", "4");
    h.db.lead.findUnique.mockResolvedValue(leadFixture()); // 4 OUTBOUND dans l'historique
    h.llmHolder.provider = new FakeLlm(["NE DOIT PAS ÊTRE APPELÉ"]);

    const r = await handleInboundMessage("lead1");

    expect(r.action).toBe("max_turns");
    expect(r.engagementStatus).toBe("HANDOFF");
    expect((h.llmHolder.provider as FakeLlm).calls).toHaveLength(0);
    expect(h.texterAdmin).toHaveBeenCalled();
  });

  it("IA illisible après retries → HANDOFF + notification", async () => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture());
    h.llmHolder.provider = new FakeLlm(['{"pas":"conforme"}']);

    const r = await handleInboundMessage("lead1");

    expect(r.ok).toBe(false);
    expect(r.action).toBe("bad_json");
    expect(r.engagementStatus).toBe("HANDOFF");
    expect(h.db.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ engagementStatus: "HANDOFF" }) }),
    );
    expect(h.texterAdmin).toHaveBeenCalled();
    expect(h.sendText).not.toHaveBeenCalled();
  });
});

// ─── Mode semi-auto (défaut) ──────────────────────────────────────────────────
describe("handleInboundMessage — mode semi-auto", () => {
  it("la réponse IA devient une tâche à valider, rien n'est envoyé", async () => {
    vi.stubEnv("AUTO_MODE", "semi");
    h.db.lead.findUnique.mockResolvedValue(leadFixture());
    h.llmHolder.provider = new FakeLlm([JSON.stringify(aiResponse({ reply: "Réponse à valider" }))]);

    const r = await handleInboundMessage("lead1");

    expect(r.ok).toBe(true);
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.db.todo.create).toHaveBeenCalledTimes(1);
    expect(h.db.leadMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ direction: "OUTBOUND", body: "Réponse à valider" }),
      }),
    );
  });
});

// ─── Doublon du 2026-11-17 (Martine) : webhook + filet du poll sur le même texto ────────────────
describe("handleInboundMessage — un seul répondant par texto reçu", () => {
  const fil = [
    { id: "m1", direction: "OUTBOUND", channel: "SMS", body: "Bonjour Martine! C'est Alex.", createdAt: new Date("2026-11-17T21:02:34Z") },
    { id: "m2", direction: "INBOUND", channel: "SMS", body: "Bonjour", createdAt: new Date("2026-11-17T21:02:59Z") },
  ];

  it("deux traitements simultanés → un seul texto envoyé", async () => {
    h.llmHolder.provider = new FakeLlm([JSON.stringify(aiResponse({ reply: "Comment allez-vous aujourd'hui?" }))]);
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ messages: fil }));
    const [a, b] = await Promise.all([handleInboundMessage("lead1"), handleInboundMessage("lead1")]);
    expect(h.sendText.mock.calls.length + h.startChat.mock.calls.length).toBe(1);
    expect([a.action, b.action]).toContain("deja_repondu");
  });

  it("dernier message déjà sortant → rien", async () => {
    h.llmHolder.provider = new FakeLlm([JSON.stringify(aiResponse({}))]);
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ messages: fil.slice(0, 1) }));
    expect((await handleInboundMessage("lead1")).action).toBe("deja_repondu");
    expect(h.sendText).not.toHaveBeenCalled();
  });

  it("le client a réécrit pendant l'appel IA → réponse périmée, rien envoyé", async () => {
    h.llmHolder.provider = new FakeLlm([JSON.stringify(aiResponse({}))]);
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ messages: fil }));
    h.db.leadMessage.findFirst.mockResolvedValue({ id: "m3" });
    expect((await handleInboundMessage("lead1")).action).toBe("perime");
    expect(h.sendText).not.toHaveBeenCalled();
  });

  it("erreur imprévue → réservation libérée pour le filet", async () => {
    h.llmHolder.provider = new FakeLlm([JSON.stringify(aiResponse({}))]);
    h.db.lead.findUnique.mockResolvedValue(leadFixture({ messages: fil }));
    h.db.leadMessage.findFirst.mockRejectedValue(new Error("base indisponible"));
    await expect(handleInboundMessage("lead1")).rejects.toThrow("base indisponible");
    expect(h.db.appSetting.deleteMany).toHaveBeenCalled();
  });
});

describe("filetPeutReprendre — le filet du poll attend 2 min", () => {
  const t = new Date("2026-11-17T21:05:00Z");
  it("texto reçu il y a 30 s → non (le webhook s'en occupe)", () => {
    expect(filetPeutReprendre({ direction: "INBOUND", createdAt: new Date(t.getTime() - 30_000) }, t)).toBe(false);
  });
  it("texto reçu il y a 3 min sans réponse → oui", () => {
    expect(filetPeutReprendre({ direction: "INBOUND", createdAt: new Date(t.getTime() - 180_000) }, t)).toBe(true);
  });
  it("dernier message sortant → non", () => {
    expect(filetPeutReprendre({ direction: "OUTBOUND", createdAt: new Date(0) }, t)).toBe(false);
  });
});
