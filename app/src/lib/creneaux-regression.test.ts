/**
 * Régression 2026-11-12 — dossier Robert Essai : le client disait « pas le 12 novembre,
 * la semaine prochaine » et l'IA renvoyait sans fin « jeudi 12 novembre à 01h00 ».
 * Vrai proposeSlots + vrai orchestrateur ; seuls prisma, SMS, Google et le LLM sont simulés.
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
    llmHolder: { provider: null as unknown as LlmProvider },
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
// Scénarios de créneaux de VISITE (30 min) : objectif figé, le défaut est l'appel depuis le 2026-11-27.
vi.mock("@/lib/ia-leads/objectif-reglage", () => ({ lireObjectifIa: async () => "visite" }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale" };
});
vi.mock("@/lib/llm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/llm")>();
  return { ...real, getLlm: () => h.llmHolder.provider, getAssistantLlm: () => h.llmHolder.provider };
});

import { instantQuebec, partiesQuebec, proposeSlots } from "@/lib/availability";
import { handleInboundMessage } from "@/lib/orchestrator";

class FakeLlm implements LlmProvider {
  readonly name = "fake";
  calls: LlmCompleteOptions[] = [];
  constructor(private readonly reponse: string) {}
  async complete(opts: LlmCompleteOptions): Promise<string> {
    this.calls.push(opts);
    return this.reponse;
  }
}

function ia(partiel: Partial<AiResponse>): string {
  return JSON.stringify({
    reply: "Super, je vous envoie nos disponibilités!",
    fields: { type_projet: "manteau de cheminée", code_postal: null, adresse: null, residentiel_commercial: null,
      proprietaire_terrain: null, echeancier: "3 mois", budget_approximatif: "< 15 000 $" },
    lead_status: "QUALIFIE", next_action: "BOOK", creneau_choisi: null, handoff_reason: null,
    ...partiel,
  });
}

const REGLES_SOIR = [1, 2, 3, 4, 5].map((j) => ({ jourSemaine: j, heureDebut: "17:00", heureFin: "21:00", actif: true }));
const INTRO = { direction: "OUTBOUND", body: "Bonjour Robert! 😊 C'est Alex de Exemple Construction. Quel moment vous conviendrait?" };

function lead(messages: { direction: string; body: string }[], qualificationData: Record<string, unknown> = {}) {
  return { id: "raph", title: "Robert Essai", chatGuid: "SMS;-;+15815558031", phone: "+15815558031", optOut: false,
    engagementStatus: "EN_CONVERSATION", qualificationData, messages };
}
const corpsEnvoye = () => h.sendText.mock.calls.at(-1)?.[1] as string;
const qualifSauvee = () => (h.db.lead.update.mock.calls.at(-1)?.[0] as { data: { qualificationData: Record<string, unknown> } }).data.qualificationData;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(instantQuebec(2026, 11, 11, 19, 51)); // mercredi 11 novembre, 19 h 51 à Québec
  vi.stubEnv("AUTO_MODE", "full");
  vi.stubEnv("QUIET_HOURS", "");
  vi.stubEnv("MAX_TURNS", "12");
  h.db.quote.findMany.mockResolvedValue([]);
  h.db.appointment.findMany.mockResolvedValue([]);
  h.db.referrer.findMany.mockResolvedValue([]);
  h.db.sousTraitant.findMany.mockResolvedValue([]);
  h.db.appointment.create.mockResolvedValue({ id: "apt1" });
  h.db.availabilityRule.findMany.mockResolvedValue(REGLES_SOIR);
  h.db.lead.update.mockResolvedValue({});
  h.db.leadMessage.create.mockResolvedValue({});
  h.db.todo.create.mockResolvedValue({});
  h.db.scheduledJob.create.mockResolvedValue({});
  h.sendText.mockResolvedValue({ providerId: "p1" });
  h.texterAdmin.mockResolvedValue(undefined);
  h.getBusySlots.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("proposeSlots — filtre des préférences", () => {
  it("fin max 20 h, un créneau par jour, dates et jours exclus respectés", async () => {
    const slots = await proposeSlots({
      count: 3, dureeMin: 30, daysAhead: 21,
      filtre: { finMaxMinutes: 20 * 60, maxParJour: 1, joursExclus: [4], datesExclues: ["2026-11-13"], aPartirDe: "2026-11-12" },
    });
    expect(slots).toHaveLength(3);
    const jours = slots.map((s) => partiesQuebec(s.start).jour);
    expect(new Set(jours).size).toBe(3);
    expect(jours).not.toContain(12); // jeudi exclu
    expect(jours).not.toContain(13); // date exclue
    for (const s of slots) {
      const q = partiesQuebec(s.start);
      expect(q.heure * 60 + q.minute + 30).toBeLessThanOrEqual(20 * 60);
    }
  });

  it("jamais un créneau déjà proposé", async () => {
    const premier = await proposeSlots({ count: 1, filtre: { aPartirDe: "2026-11-16" } });
    const second = await proposeSlots({ count: 1, filtre: { aPartirDe: "2026-11-16", exclure: [premier[0].start.getTime()] } });
    expect(second[0].start.getTime()).not.toBe(premier[0].start.getTime());
  });
});

describe("handleInboundMessage — scénario Robert Essai", () => {
  it("« pas le 12, la semaine prochaine » → créneaux à partir du 16, en heure de Québec, finis à 20 h", async () => {
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "INBOUND", body: "Je suis indisponible le 12 novembre, je veux une autre journée la semaine prochaine" }]));
    h.llmHolder.provider = new FakeLlm(ia({ preferences_rdv: { jours: null, jours_exclus: ["jeudi"], moments: null, dates_exclues: ["2026-11-12"], a_partir_de: "2026-11-16" } }));

    const r = await handleInboundMessage("raph");

    expect(r.engagementStatus).toBe("QUALIFIE");
    const corps = corpsEnvoye();
    expect(corps).not.toContain("12 novembre");
    expect(corps).not.toContain("jeudi");
    expect(corps).not.toMatch(/à (0\d|2\d)h/); // ni 01h00 ni 22h00 : uniquement des heures de Québec valides
    expect(corps).not.toMatch(/à (20|21)h/);
    expect(corps).toContain("lundi 16 novembre à 17h00");
    expect(corps).toContain("mardi 17 novembre à 18h00");
    expect(corps).toContain("mercredi 18 novembre à 19h00");
    expect((corps.match(/•/g) ?? []).length).toBe(3);
    expect(qualifSauvee().creneaux_proposes).toHaveLength(3);
  });

  it("jamais de visite proposée le soir même", async () => {
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "INBOUND", body: "N'importe quand" }]));
    h.llmHolder.provider = new FakeLlm(ia({}));
    await handleInboundMessage("raph");
    expect(corpsEnvoye()).not.toContain("11 novembre");
  });

  it("préférences impossibles (vendredi après-midi) → passage à l'admin, pas de créneaux bidon", async () => {
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "INBOUND", body: "Je suis disponible les vendredis après-midi" }]));
    h.llmHolder.provider = new FakeLlm(ia({ preferences_rdv: { jours: ["vendredi"], jours_exclus: null, moments: ["après-midi"], dates_exclues: null, a_partir_de: null } }));

    const r = await handleInboundMessage("raph");

    expect(r.engagementStatus).toBe("HANDOFF");
    expect(corpsEnvoye()).toContain("24 heures");
    expect(corpsEnvoye()).not.toContain("•");
    expect(h.texterAdmin).toHaveBeenCalled();
  });

  it("combinaisons précises : « vendredi après-midi ou lundi matin » → seulement ces plages", async () => {
    h.db.availabilityRule.findMany.mockResolvedValue([1, 2, 3, 4, 5].map((j) => ({ jourSemaine: j, heureDebut: "08:00", heureFin: "20:00", actif: true })));
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "INBOUND", body: "Je suis disponible les vendredis après-midi (sauf 13 novembre) ou les lundis matins" }]));
    h.llmHolder.provider = new FakeLlm(ia({ preferences_rdv: { jours: null, jours_exclus: null, moments: null, dates_exclues: ["2026-11-13"], a_partir_de: null,
      plages: [{ jour: "vendredi", moment: "après-midi" }, { jour: "lundi", moment: "matin" }] } }));

    await handleInboundMessage("raph");

    const lignes = corpsEnvoye().split("\n").filter((l) => l.startsWith("•"));
    expect(lignes).toHaveLength(3);
    for (const l of lignes) {
      const m = l.match(/• (\w+) (\d+) novembre à (\d+)h/)!;
      const [jour, date, heure] = [m[1], Number(m[2]), Number(m[3])];
      expect(date).not.toBe(13);
      if (jour === "lundi") expect(heure).toBeLessThan(12);
      else { expect(jour).toBe("vendredi"); expect(heure).toBeGreaterThanOrEqual(12); expect(heure).toBeLessThan(17); }
    }
  });

  it("les préférences dites plus tôt ne sont jamais oubliées", async () => {
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "INBOUND", body: "ok" }],
      { preferences_rdv: { jours: [], joursExclus: [1], moments: [], datesExclues: [], aPartirDe: null } }));
    h.llmHolder.provider = new FakeLlm(ia({ preferences_rdv: null }));
    await handleInboundMessage("raph");
    expect(corpsEnvoye()).not.toContain("lundi");
  });

  it("3 séries de créneaux déjà refusées → passage à l'admin au lieu d'une 4e série", async () => {
    const serie = { direction: "OUTBOUND", body: "Super! Voici nos disponibilités :\n\n• lundi 16 novembre à 17h00\n\nQuel moment?" };
    const serie2 = { direction: "OUTBOUND", body: "Pas de problème! Voici d'autres disponibilités :\n\n• mardi 17 novembre à 17h00\n\nQuel moment?" };
    const serie3 = { direction: "OUTBOUND", body: "Pas de problème! Voici d'autres disponibilités :\n\n• mercredi 18 novembre à 17h00\n\nQuel moment?" };
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "INBOUND", body: "a" }, serie, { direction: "INBOUND", body: "non" }, serie2, { direction: "INBOUND", body: "non plus" }, serie3, { direction: "INBOUND", body: "Aucune" }]));
    h.llmHolder.provider = new FakeLlm(ia({}));

    const r = await handleInboundMessage("raph");

    expect(r.engagementStatus).toBe("HANDOFF");
    expect(corpsEnvoye()).not.toContain("•");
    expect(h.db.availabilityRule.findMany).not.toHaveBeenCalled();
  });

  it("jamais deux fois le même texto : l'IA qui se répète est remplacée par un passage à l'admin", async () => {
    const repete = "Quel moment vous conviendrait le mieux?";
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "OUTBOUND", body: repete }, { direction: "INBOUND", body: "Aucune" }]));
    h.llmHolder.provider = new FakeLlm(ia({ next_action: "ASK", reply: repete }));

    const r = await handleInboundMessage("raph");

    expect(r.engagementStatus).toBe("HANDOFF");
    expect(corpsEnvoye()).not.toBe(repete);
    expect(corpsEnvoye()).toContain("24 heures");
  });

  it("CONFIRM_BOOKING d'un moment jamais proposé → aucun rendez-vous créé", async () => {
    const propose = instantQuebec(2026, 11, 16, 17, 0).toISOString();
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "INBOUND", body: "Vendredi 14h?" }], { creneaux_proposes: [propose] }));
    h.llmHolder.provider = new FakeLlm(ia({ next_action: "CONFIRM_BOOKING", reply: "Parfait, c'est confirmé!", creneau_choisi: "vendredi 20 novembre à 14h00" }));

    const r = await handleInboundMessage("raph");

    expect(h.db.appointment.create).not.toHaveBeenCalled();
    expect(r.engagementStatus).toBe("HANDOFF");
  });

  it("CONFIRM_BOOKING d'un créneau proposé → rendez-vous à la bonne heure de Québec", async () => {
    const propose = instantQuebec(2026, 11, 16, 17, 0);
    h.db.lead.findUnique.mockResolvedValue(lead([INTRO, { direction: "INBOUND", body: "Lundi 17h" }], { creneaux_proposes: [propose.toISOString()] }));
    h.llmHolder.provider = new FakeLlm(ia({ next_action: "CONFIRM_BOOKING", reply: "Parfait, c'est confirmé!", creneau_choisi: "lundi 16 novembre à 17h00" }));

    await handleInboundMessage("raph");

    expect(h.db.appointment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ dateHeure: propose }) }));
  });
});
