/**
 * Tests d'acceptation — Phase 6 : Recette de bout en bout.
 * Critère : les 3 conversations de référence passent de bout en bout,
 * opt-out compris.
 *   A. Lead qualifié : accueil → échéancier → budget → visite → créneaux
 *      → RDV confirmé (Appointment + Google Calendar + rappels 24h/2h).
 *   B. Lead hors zone → DISQUALIFY poli, statut NON_QUALIFIE.
 *   C. Opt-out en pleine conversation → adieu, plus aucun traitement ensuite.
 * DB simulée par un store en mémoire qui ACCUMULE les messages entre les tours
 * (contrairement aux mocks statiques des phases précédentes).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmCompleteOptions, LlmProvider } from "@/lib/llm";
import type { AiResponse } from "@/lib/lead-prompt";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      lead: { findUnique: fn(), update: fn() },
      leadMessage: { create: fn(), findFirst: vi.fn().mockResolvedValue(null) },
      appSetting: { createMany: vi.fn().mockResolvedValue({ count: 1 }), deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      todo: { create: fn(), findMany: vi.fn(async () => []) },
      scheduledJob: { create: fn(), updateMany: vi.fn().mockResolvedValue({ count: 0 }), findMany: vi.fn().mockResolvedValue([]) },
      appointment: { create: fn(), update: fn(), findMany: fn(), findFirst: vi.fn().mockResolvedValue(null) },
      // Prise de RDV commune (lib/leads/rdv.ts, L2A-12) : transaction + verrou.
      $transaction: vi.fn(async (f: (tx: unknown) => unknown) => f(h.db)),
      $executeRaw: vi.fn().mockResolvedValue(1),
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

import { handleInboundMessage } from "@/lib/orchestrator";
import { instantQuebec } from "@/lib/fuseau-quebec";

// ─── LLM scripté ──────────────────────────────────────────────────────────────
class ScriptedLlm implements LlmProvider {
  readonly name = "scripted";
  calls: LlmCompleteOptions[] = [];
  private i = 0;
  constructor(private readonly scenario: AiResponse[]) {}
  async complete(opts: LlmCompleteOptions): Promise<string> {
    this.calls.push(opts);
    const r = this.scenario[this.i];
    if (!r) throw new Error(`Scénario épuisé (appel ${this.i + 1})`);
    this.i++;
    return JSON.stringify(r);
  }
}

function ia(partiel: Partial<AiResponse>): AiResponse {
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

// ─── Store en mémoire (la « DB » de la recette) ───────────────────────────────
interface MessageRow {
  direction: string;
  body: string;
  createdAt: Date;
  [k: string]: unknown;
}

function creerStore() {
  const store = {
    lead: {
      id: "lead1",
      title: "Jean Tremblay",
      chatGuid: "iMessage;-;+14185551234",
      phone: "+14185551234",
      optOut: false,
      engagementStatus: "EN_CONVERSATION",
      stage: "NOUVEAU",
      // geo_lat présent → pas de géocodage réseau pendant la recette
      qualificationData: { geo_lat: 46.8, adresse: "123 rue des Érables, Lévis" } as Record<string, unknown>,
    },
    messages: [] as MessageRow[],
    jobs: [] as Record<string, unknown>[],
    appointments: [] as Record<string, unknown>[],
    todos: [] as Record<string, unknown>[],
  };

  h.db.lead.findUnique.mockImplementation(async () => ({
    ...store.lead,
    messages: [...store.messages],
  }));
  h.db.lead.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    Object.assign(store.lead, data);
    return store.lead;
  });
  h.db.leadMessage.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    const row = { createdAt: new Date(), ...data } as MessageRow;
    store.messages.push(row);
    return row;
  });
  h.db.scheduledJob.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    store.jobs.push(data);
    return data;
  });
  h.db.appointment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    const rdv = { id: `apt${store.appointments.length + 1}`, ...data };
    store.appointments.push(rdv);
    return rdv;
  });
  h.db.todo.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    store.todos.push(data);
    return data;
  });
  h.db.appointment.update.mockImplementation(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
    const rdv = store.appointments.find((a) => a.id === where.id);
    if (rdv) Object.assign(rdv, data);
    return rdv;
  });
  h.db.appointment.findMany.mockResolvedValue([]);
  h.db.quote.findMany.mockResolvedValue([]);

  return store;
}

/** Le client écrit un texto, puis l'orchestrateur traite le message. */
async function tourClient(store: ReturnType<typeof creerStore>, texte: string) {
  store.messages.push({ direction: "INBOUND", body: texte, createdAt: new Date() });
  return handleInboundMessage("lead1");
}

function dansXJours(jours: number, heure: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + jours);
  d.setHours(heure, 0, 0, 0);
  return d;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 6, 8, 14, 0)); // mercredi 8 juillet 2026, 14h
  vi.stubEnv("AUTO_MODE", "full");
  vi.stubEnv("QUIET_HOURS", "");
  vi.stubEnv("MAX_TURNS", "12");
  h.sendText.mockResolvedValue({ providerId: "prov" });
  h.texterAdmin.mockResolvedValue(undefined);
  h.createCalendarEvent.mockResolvedValue("gcal-1");
  h.proposeSlots.mockResolvedValue([
    { start: instantQuebec(2026, 7, 14, 10, 0), end: instantQuebec(2026, 7, 14, 10, 30) },
    { start: instantQuebec(2026, 7, 14, 14, 0), end: instantQuebec(2026, 7, 14, 14, 30) },
    { start: instantQuebec(2026, 7, 15, 9, 0), end: instantQuebec(2026, 7, 15, 9, 30) },
  ]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

// ─── Conversation A : qualification complète jusqu'au RDV confirmé ────────────
describe("Recette A — lead qualifié de bout en bout jusqu'au RDV", () => {
  it("5 tours : accueil → échéancier → budget → créneaux → RDV confirmé", async () => {
    const store = creerStore();
    h.llmHolder.provider = new ScriptedLlm([
      ia({ reply: "Ah, un beau projet de pavage! C'est pour quand environ?", fields: { ...ia({}).fields, type_projet: "pavage" } }),
      ia({ reply: "Parfait! Avez-vous une fourchette de budget en tête?", fields: { ...ia({}).fields, type_projet: "pavage", echeancier: "été 2026" } }),
      ia({ reply: "Aimeriez-vous qu'on envoie quelqu'un faire une soumission gratuite sur place?", fields: { ...ia({}).fields, type_projet: "pavage", echeancier: "été 2026", budget_approximatif: "8000$" } }),
      ia({ reply: "Super, je vous envoie nos disponibilités!", lead_status: "QUALIFIE", next_action: "BOOK" }),
      ia({
        reply: "C'est confirmé pour mardi 14 juillet à 10h00! l'admin va se déplacer chez vous.",
        lead_status: "QUALIFIE",
        next_action: "CONFIRM_BOOKING",
        creneau_choisi: "mardi 14 juillet à 10h00",
      }),
    ]);

    // Tour 1-3 : qualification naturelle
    await tourClient(store, "Bonjour, j'aimerais faire paver mon entrée");
    await tourClient(store, "Cet été idéalement");
    await tourClient(store, "Environ 8000$");
    expect(store.lead.engagementStatus).toBe("EN_CONVERSATION");
    expect((store.lead.qualificationData as Record<string, unknown>).budget_approximatif).toBe("8000$");

    // Tour 4 : le client accepte la visite → créneaux proposés
    const r4 = await tourClient(store, "Oui ce serait parfait");
    expect(r4.action).toBe("book");
    expect(store.lead.engagementStatus).toBe("QUALIFIE");
    const smsCreneaux = h.sendText.mock.calls.at(-1)![1] as string;
    expect((smsCreneaux.match(/•/g) ?? []).length).toBe(3);

    // Tour 5 : le client choisit → RDV + Calendar + rappels, sans intervention
    const r5 = await tourClient(store, "Mardi 14 juillet à 10h00 ce serait parfait");
    expect(r5.action).toBe("confirm_booking");
    expect(store.appointments).toHaveLength(1);
    expect(store.appointments[0].dateHeure).toEqual(instantQuebec(2026, 7, 14, 10, 0));
    expect(store.appointments[0].googleEventId).toBe("gcal-1");
    const rappels = store.jobs.filter((j) => j.type === "RAPPEL_RDV");
    expect(rappels).toHaveLength(2);

    // Bilan de la conversation : 5 entrants + 5 sortants journalisés, l'admin averti
    expect(store.messages.filter((m) => m.direction === "INBOUND")).toHaveLength(5);
    expect(store.messages.filter((m) => m.direction === "OUTBOUND")).toHaveLength(5);
    expect(h.texterAdmin).toHaveBeenCalled();
    expect((h.llmHolder.provider as ScriptedLlm).calls).toHaveLength(5);
  });
});

// ─── Conversation B : hors zone → disqualification polie ─────────────────────
describe("Recette B — lead hors zone disqualifié poliment", () => {
  it("DISQUALIFY → statut NON_QUALIFIE, message poli envoyé", async () => {
    const store = creerStore();
    h.llmHolder.provider = new ScriptedLlm([
      ia({
        reply: "Merci pour votre intérêt! Malheureusement nous ne desservons pas la région de Montréal. Bonne chance dans votre projet!",
        fields: { ...ia({}).fields, type_projet: "pavage", code_postal: "H2X" },
        lead_status: "NON_QUALIFIE",
        next_action: "DISQUALIFY",
      }),
    ]);

    const r = await tourClient(store, "Bonjour, j'aimerais un pavage à Montréal, H2X 1Y4");

    expect(r.action).toBe("disqualify");
    expect(store.lead.engagementStatus).toBe("NON_QUALIFIE");
    expect(h.sendText).toHaveBeenCalledTimes(1);
    expect(h.sendText.mock.calls[0][1]).toContain("ne desservons pas");
    expect(store.appointments).toHaveLength(0);
    expect(store.jobs).toHaveLength(0);
  });
});

// ─── Conversation C : opt-out en pleine conversation ─────────────────────────
describe("Recette C — opt-out au milieu de la conversation", () => {
  it("« ARRÊT » → adieu, opt-out permanent, plus aucun traitement ensuite", async () => {
    const store = creerStore();
    h.llmHolder.provider = new ScriptedLlm([
      ia({ reply: "Beau projet! C'est pour quand environ?", fields: { ...ia({}).fields, type_projet: "excavation" } }),
    ]);

    // Tour 1 : conversation normale
    await tourClient(store, "J'aimerais creuser une piscine");
    expect(store.lead.engagementStatus).toBe("EN_CONVERSATION");

    // Tour 2 : opt-out — déterministe, sans IA
    const r2 = await tourClient(store, "ARRÊT");
    expect(r2).toEqual({ ok: true, action: "opt_out", engagementStatus: "OPT_OUT" });
    expect(store.lead.optOut).toBe(true);
    const adieu = h.sendText.mock.calls.at(-1)![1] as string;
    expect(adieu).toContain("plus de messages");

    // Tour 3 : le lead réécrit → plus AUCUN traitement ni envoi
    const envoisAvant = h.sendText.mock.calls.length;
    const r3 = await tourClient(store, "En fait non, finalement...");
    expect(r3.action).toBe("already_opted_out");
    expect(h.sendText.mock.calls.length).toBe(envoisAvant);

    // L'IA n'a été consultée qu'au tour 1
    expect((h.llmHolder.provider as ScriptedLlm).calls).toHaveLength(1);
  });
});
