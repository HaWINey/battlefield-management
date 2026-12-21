/**
 * Tests d'acceptation — Phase 3 : Booking.
 * Critère : événement créé au calendrier sans intervention.
 * Couvre : free/busy Google Calendar injecté dans proposeSlots,
 * parsing du créneau choisi (FR), CONFIRM_BOOKING → Appointment + événement
 * Google + rappels planifiés, et les replis (créneau imparseable, rappel passé).
 * Aucun réseau ni DB : tout est mocké.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmCompleteOptions, LlmProvider } from "@/lib/llm";
import type { AiResponse } from "@/lib/lead-prompt";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      lead: { findUnique: fn(), update: fn(), findMany: vi.fn().mockResolvedValue([]) },
      client: { findMany: vi.fn().mockResolvedValue([]) },
      leadMessage: { create: fn(), findFirst: vi.fn().mockResolvedValue(null) },
      appSetting: { findUnique: vi.fn().mockResolvedValue(null), createMany: vi.fn().mockResolvedValue({ count: 1 }), deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      todo: { create: fn(), findMany: vi.fn(async () => []) },
      scheduledJob: { create: fn(), updateMany: vi.fn().mockResolvedValue({ count: 0 }), findMany: vi.fn().mockResolvedValue([]) },
      appointment: { create: fn(), update: fn(), findMany: fn(), findFirst: vi.fn().mockResolvedValue(null) },
      // Prise de RDV commune (lib/leads/rdv.ts, L2A-12) : transaction + verrou.
      $transaction: vi.fn(async (f: (tx: unknown) => unknown) => f(h.db)),
      $executeRaw: vi.fn().mockResolvedValue(1),
      referrer: { findMany: fn() },
      evenementAgenda: { findMany: vi.fn().mockResolvedValue([]) },
      sousTraitant: { findMany: fn() },
      quote: { findMany: fn() },
      availabilityRule: { findMany: fn() },
    },
    sendText: fn(),
    startChat: fn(),
    texterAdmin: fn(),
    createCalendarEvent: fn(),
    getBusySlots: fn(),
    // proposeSlots réel par défaut ; la revérification du créneau à la réservation (L2A-12) est simulée plus bas.
    proposeSlots: fn(),
    reel: { proposeSlots: null as unknown as (...a: unknown[]) => Promise<unknown> },
    llmHolder: { provider: null as unknown as LlmProvider },
    // Objectif de l'IA (Réglages → Disponibilités) : « visite » pour les tests d'origine, « appel » = réglage par défaut.
    objectif: { valeur: "visite" as "visite" | "appel" | "choix" },
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/sms", () => ({ sendText: h.sendText, startChat: h.startChat }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: h.texterAdmin , texterAdminSeulement: h.texterAdmin, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));
vi.mock("@/lib/gmail", () => ({
  createCalendarEvent: h.createCalendarEvent,
  getBusySlots: h.getBusySlots,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/availability", async (importOriginal) => {
  const reel = await importOriginal<typeof import("@/lib/availability")>();
  h.reel.proposeSlots = reel.proposeSlots as never;
  return { ...reel, proposeSlots: (...a: unknown[]) => h.proposeSlots(...a) };
});
vi.mock("@/lib/ia-leads/objectif-reglage", () => ({ lireObjectifIa: async () => h.objectif.valeur }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale" };
});
vi.mock("@/lib/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/llm")>();
  return { ...real, getLlm: () => h.llmHolder.provider, getAssistantLlm: () => h.llmHolder.provider };
});

import { instantQuebec, partiesQuebec, proposeSlots } from "@/lib/availability";
import { handleInboundMessage, parseCreneauChoisi } from "@/lib/orchestrator";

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
    reply: "Parfait, c'est confirmé!",
    fields: {
      type_projet: null,
      code_postal: null,
      adresse: null,
      residentiel_commercial: null,
      proprietaire_terrain: null,
      echeancier: null,
      budget_approximatif: null,
    },
    lead_status: "QUALIFIE",
    next_action: "CONFIRM_BOOKING",
    creneau_choisi: null,
    handoff_reason: null,
    ...partiel,
  };
}

function leadFixture() {
  return {
    id: "lead1",
    title: "Jean Tremblay",
    chatGuid: "iMessage;-;+14185551234",
    phone: "+14185551234",
    optOut: false,
    engagementStatus: "QUALIFIE",
    qualificationData: { type_projet: "pavage" },
    messages: [
      { direction: "OUTBOUND", body: "Voici nos disponibilités :\n• mardi 14 juillet à 10h00\n• mercredi 15 juillet à 14h00" },
      { direction: "INBOUND", body: "Mardi 10h ce serait parfait" },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.objectif.valeur = "visite";
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-08T14:00:00Z")); // mercredi 8 juillet 2026, 10 h 00 à Québec (rien après 20 h ni avant 8 h)
  h.proposeSlots.mockImplementation((...a: unknown[]) => h.reel.proposeSlots(...a));
  vi.stubEnv("AUTO_MODE", "full");
  vi.stubEnv("QUIET_HOURS", "");
  h.db.quote.findMany.mockResolvedValue([]);
  h.db.appointment.findMany.mockResolvedValue([]);
  h.db.referrer.findMany.mockResolvedValue([]);
  h.db.sousTraitant.findMany.mockResolvedValue([]);
  h.db.appointment.create.mockResolvedValue({ id: "apt1" });
  h.db.appointment.update.mockResolvedValue({});
  h.db.availabilityRule.findMany.mockResolvedValue([]);
  h.db.lead.update.mockResolvedValue({});
  h.db.leadMessage.create.mockResolvedValue({});
  h.db.todo.create.mockResolvedValue({});
  h.db.scheduledJob.create.mockResolvedValue({});
  h.sendText.mockResolvedValue({ providerId: "prov1" });
  h.texterAdmin.mockResolvedValue(undefined);
  h.createCalendarEvent.mockResolvedValue("gcal-event-1");
  h.getBusySlots.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

// ─── proposeSlots : free/busy Google Calendar injecté ─────────────────────────
describe("proposeSlots — fusion du free/busy Google Calendar", () => {
  it("exclut les créneaux occupés dans Google Calendar", async () => {
    const from = new Date(2026, 6, 13, 0, 0); // lundi 13 juillet
    h.db.availabilityRule.findMany.mockResolvedValue([
      { jourSemaine: 1, heureDebut: "09:00", heureFin: "12:00", actif: true },
    ]);
    // Google occupé de 9h à 10h le lundi 13 — les règles sont en heure de Québec, quel que soit le fuseau du serveur.
    h.getBusySlots.mockResolvedValue([
      { start: instantQuebec(2026, 7, 13, 9), end: instantQuebec(2026, 7, 13, 10) },
    ]);

    const slots = await proposeSlots({ count: 3, dureeMin: 30, from, daysAhead: 7 });

    expect(h.getBusySlots).toHaveBeenCalledTimes(1);
    const [busyFrom, busyTo] = h.getBusySlots.mock.calls[0];
    expect(busyFrom).toEqual(new Date(from.getTime() - 3600_000)); // 1 h plus tôt : battement autour des RDV

    expect(busyTo).toEqual(new Date(2026, 6, 20, 0, 0)); // from + 7 jours

    expect(slots.map((s) => partiesQuebec(s.start).heure + "h" + String(partiesQuebec(s.start).minute).padStart(2, "0"))).toEqual([
      // Occupé 9 h – 10 h + 30 min de battement après → premier créneau à 10 h 30.
      "10h30",
      "11h00",
      "11h30",
    ]);
  });

  it("sans règle de disponibilité → aucun créneau et Google jamais interrogé", async () => {
    const slots = await proposeSlots({ from: new Date(2026, 6, 13) });
    expect(slots).toEqual([]);
    expect(h.getBusySlots).not.toHaveBeenCalled();
  });
});

// ─── parseCreneauChoisi : parsing du créneau FR ───────────────────────────────
describe("parseCreneauChoisi — créneau texte → Date", () => {
  it("parse le format des créneaux proposés (« mardi 14 juillet à 10h00 »)", async () => {
    const d = await parseCreneauChoisi("mardi 14 juillet à 10h00");
    expect(d).toEqual(instantQuebec(2026, 7, 14, 10, 0));
  });

  it("parse sans les minutes (« 14 juillet à 10h »)", async () => {
    const d = await parseCreneauChoisi("14 juillet à 10h");
    expect(d).toEqual(instantQuebec(2026, 7, 14, 10, 0));
  });

  it("parse une date ISO", async () => {
    const d = await parseCreneauChoisi("2026-07-20T14:00:00");
    expect(d).toEqual(instantQuebec(2026, 7, 20, 14, 0));
  });

  it("bascule à l'année suivante si la date est déjà passée", async () => {
    const d = await parseCreneauChoisi("15 juin à 10h00"); // juin < juillet courant
    expect(d).toEqual(instantQuebec(2027, 6, 15, 10, 0));
  });

  it("retourne null si le texte est insaisissable ou vide", async () => {
    expect(await parseCreneauChoisi("quand vous voulez")).toBeNull();
    expect(await parseCreneauChoisi(null)).toBeNull();
  });
});

// ─── Critère d'acceptation : CONFIRM_BOOKING sans intervention ────────────────
describe("handleInboundMessage — CONFIRM_BOOKING crée l'événement sans intervention", () => {
  // Revérification du créneau à la réservation (lib/leads/rdv.ts) : ici, toujours libre.
  beforeEach(() => {
    h.proposeSlots.mockImplementation(async (o: { from: Date; dureeMin: number }) => {
      const debut = new Date(o.from.getTime() + (o.dureeMin + 1) * 60_000);
      return [{ start: debut, end: new Date(debut.getTime() + o.dureeMin * 60_000) }];
    });
  });

  it("RDV + événement Google Calendar + rappels 24h/2h + confirmation SMS", async () => {
    h.db.lead.findUnique.mockResolvedValue(leadFixture());
    h.llmHolder.provider = new FakeLlm([
      JSON.stringify(
        aiResponse({
          reply: "C'est confirmé pour mardi 14 juillet à 10h00! l'admin va se déplacer chez vous.",
          creneau_choisi: "mardi 14 juillet à 10h00",
          fields: {
            type_projet: "pavage",
            adresse: "123 rue des Érables, Lévis",
            code_postal: null,
            residentiel_commercial: null,
            proprietaire_terrain: null,
            echeancier: "été 2026",
            budget_approximatif: "8000$",
          },
        }),
      ),
    ]);
    // Ne pas géocoder pendant le test (l'adresse déclencherait un fetch réseau)
    h.db.lead.findUnique.mockResolvedValue({
      ...leadFixture(),
      qualificationData: { type_projet: "pavage", geo_lat: 46.8 },
    });

    const r = await handleInboundMessage("lead1");

    expect(r.ok).toBe(true);
    expect(r.action).toBe("confirm_booking");
    expect(r.engagementStatus).toBe("QUALIFIE");

    // 1. Le rendez-vous est créé à la bonne date
    expect(h.db.appointment.create).toHaveBeenCalledTimes(1);
    const rdv = h.db.appointment.create.mock.calls[0][0].data;
    expect(rdv.dateHeure).toEqual(instantQuebec(2026, 7, 14, 10, 0));
    expect(rdv.type).toBe("VISITE_SOUMISSION");
    expect(rdv.statut).toBe("CONFIRME");
    expect(rdv.adresse).toBe("123 rue des Érables, Lévis");

    // 2. L'événement Google Calendar est créé sans intervention et lié au RDV
    expect(h.createCalendarEvent).toHaveBeenCalledTimes(1);
    const ev = h.createCalendarEvent.mock.calls[0][0];
    expect(ev.start).toEqual(instantQuebec(2026, 7, 14, 10, 0));
    expect(ev.summary).toContain("Visite");
    expect(ev.location).toBe("123 rue des Érables, Lévis");
    expect(h.db.appointment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "apt1", organizationId: "org_principale" },
        data: { googleEventId: "gcal-event-1" },
      }),
    );

    // 3. Les rappels 24h et 2h avant sont planifiés
    const jobs = h.db.scheduledJob.create.mock.calls.map((c) => c[0].data);
    const rappels = jobs.filter((j) => j.type === "RAPPEL_RDV");
    expect(rappels).toHaveLength(2);
    expect(rappels[0].runAt).toEqual(instantQuebec(2026, 7, 13, 10, 0)); // -24h
    expect(rappels[0].payload).toEqual(expect.objectContaining({ step: "24h", appointmentId: "apt1" }));
    expect(rappels[1].runAt).toEqual(instantQuebec(2026, 7, 14, 8, 0)); // -2h
    expect(rappels[1].payload).toEqual(expect.objectContaining({ step: "2h" }));

    // 4. La confirmation part par SMS et l'admin est notifié
    expect(h.sendText).toHaveBeenCalledTimes(1);
    expect(h.sendText.mock.calls[0][1]).toContain("confirmé");
    expect(h.texterAdmin).toHaveBeenCalled();
  });

  // 2026-11-27 : Sophie Essai, lead « Perdu », réécrit et l'IA lui réserve un RDV. Avant : visite, et fiche restée
  // dans « Perdu ». Maintenant : appel téléphonique (objectif par défaut) et lead dans « RDV booké ».
  it("objectif « appel » + lead « Perdu » : appel de 15 min, sans adresse à l'agenda, lead passé à « RDV booké »", async () => {
    h.objectif.valeur = "appel";
    h.db.lead.findUnique.mockResolvedValue({
      ...leadFixture(),
      stage: "PERDU",
      assignedToId: null,
      qualificationData: { type_projet: "cuisine", geo_lat: 46.8, adresse: "230 rue de Cantaloup, Québec" },
    });
    h.llmHolder.provider = new FakeLlm([JSON.stringify(aiResponse({ reply: "Parfait, je vous appelle à ce moment-là!", creneau_choisi: "mardi 14 juillet à 10h00" }))]);

    const r = await handleInboundMessage("lead1");

    expect(r.ok).toBe(true);
    const rdv = h.db.appointment.create.mock.calls[0][0].data;
    expect(rdv.type).toBe("Appel");
    expect(rdv.dureeMin).toBe(15);
    const ev = h.createCalendarEvent.mock.calls[0][0];
    expect(ev.summary).toContain("Appel");
    expect(ev.location).toBeUndefined();
    const fiche = h.db.lead.update.mock.calls.map((c) => c[0].data).find((d) => d.rdvAt);
    expect(fiche).toEqual({ rdvAt: instantQuebec(2026, 7, 14, 10, 0), rdvType: "Appel", stage: "RDV_BOOKE", perduRaison: null, perduNote: null, perduLe: null, engagementStatus: "RDV_PRIS" });
  });

  it("objectif « visite » + lead déjà en soumission : le RDV est noté sur la fiche, l'étape ne recule pas", async () => {
    h.db.lead.findUnique.mockResolvedValue({ ...leadFixture(), stage: "SOUMISSION", assignedToId: null, qualificationData: { type_projet: "pavage", geo_lat: 46.8 } });
    h.llmHolder.provider = new FakeLlm([JSON.stringify(aiResponse({ creneau_choisi: "mardi 14 juillet à 10h00" }))]);

    await handleInboundMessage("lead1");

    const fiche = h.db.lead.update.mock.calls.map((c) => c[0].data).find((d) => d.rdvAt);
    expect(fiche).toEqual({ rdvAt: instantQuebec(2026, 7, 14, 10, 0), rdvType: "VISITE_SOUMISSION", engagementStatus: "RDV_PRIS" });
  });

  it("rappel 24h déjà passé (RDV dans 3h) → seul le rappel 2h est planifié", async () => {
    h.db.lead.findUnique.mockResolvedValue({
      ...leadFixture(),
      qualificationData: { type_projet: "pavage", geo_lat: 46.8 },
    });
    h.llmHolder.provider = new FakeLlm([
      JSON.stringify(aiResponse({ creneau_choisi: "8 juillet à 13h00" })), // aujourd'hui + 3h
    ]);

    await handleInboundMessage("lead1");

    const rappels = h.db.scheduledJob.create.mock.calls
      .map((c) => c[0].data)
      .filter((j) => j.type === "RAPPEL_RDV");
    expect(rappels).toHaveLength(1);
    expect(rappels[0].payload).toEqual(expect.objectContaining({ step: "2h" }));
    expect(rappels[0].runAt).toEqual(instantQuebec(2026, 7, 8, 11, 0));
  });

  // L2A-13 (01-B12) : le créneau a été pris entre la proposition et la réponse du client → rien n'est réservé.
  it("créneau pris entre-temps → aucun rendez-vous, un humain rappelle (HANDOFF), l'admin alerté", async () => {
    h.db.lead.findUnique.mockResolvedValue({ ...leadFixture(), qualificationData: { type_projet: "pavage", geo_lat: 46.8 } });
    h.proposeSlots.mockResolvedValue([]);
    h.llmHolder.provider = new FakeLlm([JSON.stringify(aiResponse({ creneau_choisi: "mardi 14 juillet à 10h00" }))]);

    const r = await handleInboundMessage("lead1");

    expect(r.engagementStatus).toBe("HANDOFF");
    expect(h.db.appointment.create).not.toHaveBeenCalled();
    expect(h.createCalendarEvent).not.toHaveBeenCalled();
    expect(h.sendText.mock.calls[0][1]).toContain("je vais vous appeler");
    expect(h.texterAdmin).toHaveBeenCalled();
  });

  it("créneau imparseable → pas de RDV, réponse envoyée, alerte HAUTE à l'admin", async () => {
    h.db.lead.findUnique.mockResolvedValue({
      ...leadFixture(),
      qualificationData: { type_projet: "pavage", geo_lat: 46.8 },
    });
    h.llmHolder.provider = new FakeLlm([
      JSON.stringify(aiResponse({ creneau_choisi: "quand ça vous convient" })),
    ]);

    const r = await handleInboundMessage("lead1");

    expect(r.ok).toBe(true);
    expect(h.db.appointment.create).not.toHaveBeenCalled();
    expect(h.createCalendarEvent).not.toHaveBeenCalled();
    expect(h.sendText).toHaveBeenCalledTimes(1); // la réponse part quand même
    expect(h.texterAdmin).toHaveBeenCalled();
    const todo = h.db.todo.create.mock.calls[0][0].data;
    expect(todo.description).toContain("manuellement");
  });

  it("échec Google Calendar → le RDV local et les rappels existent quand même", async () => {
    h.db.lead.findUnique.mockResolvedValue({
      ...leadFixture(),
      qualificationData: { type_projet: "pavage", geo_lat: 46.8 },
    });
    h.createCalendarEvent.mockRejectedValue(new Error("Google indisponible"));
    h.llmHolder.provider = new FakeLlm([
      JSON.stringify(aiResponse({ creneau_choisi: "mardi 14 juillet à 10h00" })),
    ]);

    const r = await handleInboundMessage("lead1");

    expect(r.ok).toBe(true);
    expect(h.db.appointment.create).toHaveBeenCalledTimes(1);
    expect(h.db.appointment.update).not.toHaveBeenCalled(); // pas de googleEventId
    const rappels = h.db.scheduledJob.create.mock.calls
      .map((c) => c[0].data)
      .filter((j) => j.type === "RAPPEL_RDV");
    expect(rappels).toHaveLength(2);
    expect(h.sendText).toHaveBeenCalledTimes(1);
  });
});
