/**
 * Prise de rendez-vous par l'agent IA de ChatbotX : qualification exigée, créneau revérifié,
 * rendez-vous + Google Agenda + rappels + alerte. Aucun réseau ni base : tout est simulé.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      lead: { findFirst: fn(), findUnique: fn(), create: fn(), update: fn() },
      activity: { create: fn() },
      appointment: { findFirst: fn(), findUnique: fn(), findMany: vi.fn().mockResolvedValue([]), create: fn(), update: fn() },
      scheduledJob: { create: fn(), updateMany: vi.fn().mockResolvedValue({ count: 0 }), findMany: vi.fn().mockResolvedValue([]) },
      // Prise de RDV commune (lib/leads/rdv.ts, L2A-12) : transaction + verrou.
      $transaction: vi.fn(async (f: (tx: unknown) => unknown) => f(h.db)),
      $executeRaw: vi.fn().mockResolvedValue(1),
      todo: { create: vi.fn(async () => ({ id: "t1" })), findMany: vi.fn(async () => []) },
    },
    proposeSlots: fn(),
    createCalendarEvent: fn(),
    texterAdmin: fn(),
    annulerRdvLead: fn(),
    appliquerEtape: fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/availability", () => ({
  proposeSlots: h.proposeSlots,
  demainQuebecCle: () => "2099-01-01",
  momentDe: (heure: number) => (heure < 12 ? "matin" : heure < 17 ? "apres-midi" : "soir"),
  formatSlotFr: (s: { start: Date }) => `créneau ${s.start.toISOString()}`,
}));
vi.mock("@/lib/leads/pieces-client", () => ({ planifierRangementMessagerie: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/gmail", () => ({ createCalendarEvent: h.createCalendarEvent, updateCalendarEvent: h.createCalendarEvent }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: h.texterAdmin , texterAdminSeulement: h.texterAdmin, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));
vi.mock("@/lib/leads/annuler-rdv", () => ({ annulerRdvLead: h.annulerRdvLead }));
vi.mock("@/lib/leads/etapes", () => ({
  appliquerEtape: h.appliquerEtape,
  lireDateRappel: (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T14:00:00.000Z`) : null),
}));
vi.mock("@/lib/lead-intake", () => ({
  telephoneValide: (raw?: string | null) => Boolean(raw && raw.replace(/\D/g, "").length >= 10),
}));

import { annulerRdv, creneauxDisponibles, enregistrerDemande, filtreDesPreferences, jourDuCreneau, memeCreneau, reserverRdv, validerQualification } from "./rdv";

const MAINTENANT = new Date("2026-11-10T15:00:00.000Z");
const creneau = (iso: string, min = 30) => ({ start: new Date(iso), end: new Date(new Date(iso).getTime() + min * 60000) });
const CLIENT = { prenom: "Julie", nom: "Tremblay", telephone: "418 555-1234", type_projet: "cuisine", ville: "Québec", adresse: "12 rue des Érables" };

beforeEach(() => {
  vi.clearAllMocks();
  h.db.lead.findFirst.mockResolvedValue(null);
  h.db.lead.create.mockResolvedValue({ id: "lead1" });
  h.db.appointment.findFirst.mockResolvedValue(null);
  h.db.appointment.findMany.mockResolvedValue([]);
  h.db.appointment.create.mockResolvedValue({ id: "rdv1" });
  // Lead relu par la prise de RDV commune (lib/leads/rdv.ts).
  h.db.lead.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({
    id: where.id, title: "Julie Tremblay", stage: "RDV_BOOKE", assignedToId: null, archivedAt: null, address: null, city: "Québec", phone: "+14185551234", engagementStatus: "RDV_PRIS",
  }));
  h.createCalendarEvent.mockResolvedValue("g1");
  h.texterAdmin.mockResolvedValue(undefined);
});

describe("validerQualification", () => {
  it("refuse une qualification incomplète en nommant ce qui manque", () => {
    expect(() => validerQualification({ prenom: "Julie", telephone: "555" }, true)).toThrow(/telephone.*type_projet.*ville.*adresse/);
  });
  it("normalise le téléphone", () => {
    expect(validerQualification(CLIENT, true).phone).toBe("+14185551234");
  });
});

describe("creneauxDisponibles", () => {
  it("propose au plus 2 créneaux par jour, de moments différents, et 6 en tout, avec le préavis", async () => {
    // 14 h Z = 9 h (matin), 15 h Z = 10 h (matin), 19 h Z = 14 h (après-midi), 22 h Z = 17 h (soir) à Québec.
    h.proposeSlots.mockResolvedValue([
      creneau("2026-11-11T14:00:00.000Z"), creneau("2026-11-11T15:00:00.000Z"), creneau("2026-11-11T19:00:00.000Z"), creneau("2026-11-11T22:00:00.000Z"),
      creneau("2026-11-12T14:00:00.000Z"), creneau("2026-11-12T22:00:00.000Z"),
      creneau("2026-11-13T19:00:00.000Z"), creneau("2026-11-13T22:00:00.000Z"), creneau("2026-11-16T22:00:00.000Z"),
    ]);
    const r = await creneauxDisponibles("visite", MAINTENANT);
    expect(r.map((c) => c.iso)).toEqual([
      "2026-11-11T14:00:00.000Z", "2026-11-11T19:00:00.000Z",
      "2026-11-12T14:00:00.000Z", "2026-11-12T22:00:00.000Z",
      "2026-11-13T19:00:00.000Z", "2026-11-13T22:00:00.000Z",
    ]);
    const opts = h.proposeSlots.mock.calls[0][0];
    expect(opts.dureeMin).toBe(30);
    expect(opts.from.getTime() - MAINTENANT.getTime()).toBe(18 * 3600_000);
    // Jamais le jour même (appel comme visite) et plages propres au type.
    expect(opts.filtre).toEqual({ aPartirDe: "2099-01-01" });
    expect(opts.type).toBe("visite");
  });
});

describe("reserverRdv", () => {
  it("réserve une visite : lead, rendez-vous, Google Agenda, rappels, alerte", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2026-11-12T22:00:00.000Z")]);
    const r = await reserverRdv({ ...CLIENT, type: "visite", creneau_iso: "2026-11-12T22:00:00.000Z", canal: "messenger" }, MAINTENANT);
    expect(r.ok).toBe(true);
    expect(h.db.lead.create.mock.calls[0][0].data).toMatchObject({ source: "RESEAU_SOCIAL", phone: "+14185551234", engagementStatus: "RDV_PRIS", stage: "RDV_BOOKE" });
    expect(h.db.appointment.create.mock.calls[0][0].data).toMatchObject({ leadId: "lead1", dureeMin: 30, type: "VISITE_SOUMISSION", statut: "CONFIRME" });
    expect(h.createCalendarEvent).toHaveBeenCalledOnce();
    expect(h.db.appointment.update).toHaveBeenCalledWith({ where: { id: "rdv1", organizationId: "org_principale" }, data: { googleEventId: "g1" } });
    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(2);
    expect(h.texterAdmin).toHaveBeenCalledOnce();
    expect(h.texterAdmin.mock.calls[0][0]).not.toMatch(/\$/);
  });

  it("réserve un appel de 15 min sans exiger d'adresse", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2026-11-10T22:00:00.000Z", 15)]);
    const { adresse: _adresse, ...sansAdresse } = CLIENT;
    await reserverRdv({ ...sansAdresse, type: "appel", creneau_iso: "2026-11-10T22:00:00.000Z" }, MAINTENANT);
    expect(h.db.appointment.create.mock.calls[0][0].data).toMatchObject({ dureeMin: 15, type: "Appel" });
    // 24 h avant = déjà passé : un seul rappel (2 h avant).
    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(1);
  });

  it("refuse un créneau qui n'est plus libre, sans rien créer", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2026-11-13T22:00:00.000Z")]);
    await expect(reserverRdv({ ...CLIENT, type: "visite", creneau_iso: "2026-11-12T22:00:00.000Z" }, MAINTENANT)).rejects.toThrow(/plus disponible/);
    expect(h.db.lead.create).not.toHaveBeenCalled();
    expect(h.db.appointment.create).not.toHaveBeenCalled();
  });

  it("réserve une visite sans adresse : adresse à confirmer, l'admin prévenu", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2026-11-12T22:00:00.000Z")]);
    const { adresse: _adresse, ...sansAdresse } = CLIENT;
    const r = await reserverRdv({ ...sansAdresse, type: "visite", creneau_iso: "2026-11-12T22:00:00.000Z" }, MAINTENANT);
    expect(r.ok).toBe(true);
    expect(h.texterAdmin.mock.calls[0][0]).toMatch(/ADRESSE À CONFIRMER/);
  });

  it("cherche à partir du jour du créneau demandé (réservation loin dans le temps)", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2027-02-03T19:00:00.000Z")]);
    await reserverRdv({ ...CLIENT, type: "visite", creneau_iso: "2027-02-03T19:00:00.000Z" }, MAINTENANT);
    expect(h.proposeSlots.mock.calls[0][0].filtre.aPartirDe).toBe("2099-01-01");
    expect(h.proposeSlots.mock.calls[0][0].daysAhead).toBe(183);
  });

  it("accepte le créneau en texte, avec ou sans le jour, et refuse un texte inconnu", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2026-11-12T22:00:00.000Z")]);
    const r = await reserverRdv({ ...CLIENT, type: "visite", creneau: "Créneau 2026-11-12T22:00:00.000Z" }, MAINTENANT);
    expect(r.ok).toBe(true);
    expect(h.db.appointment.create.mock.calls[0][0].data.dateHeure.toISOString()).toBe("2026-11-12T22:00:00.000Z");
    await expect(reserverRdv({ ...CLIENT, type: "visite", creneau: "créneau 2026-11-14T22:00:00.000Z" }, MAINTENANT)).rejects.toThrow(/disponible/);
    await expect(reserverRdv({ ...CLIENT, type: "visite", creneau_iso: "2024-11-12T22:00:00" }, MAINTENANT)).rejects.toThrow(/disponible/);
    await expect(reserverRdv({ ...CLIENT, type: "visite" }, MAINTENANT)).rejects.toThrow(/Créneau manquant/);
  });

  it("un deuxième appel identique confirme sans recréer", async () => {
    h.proposeSlots.mockResolvedValue([]);
    h.db.appointment.findFirst.mockResolvedValue({ id: "rdv1", leadId: "lead1", dateHeure: new Date("2026-11-12T22:00:00.000Z") });
    const r = await reserverRdv({ ...CLIENT, type: "visite", creneau_iso: "2026-11-12T22:00:00.000Z" }, MAINTENANT);
    expect(r.rendezVousId).toBe("rdv1");
    expect(h.db.appointment.create).not.toHaveBeenCalled();
    expect(h.texterAdmin).not.toHaveBeenCalled();
  });

  it("réutilise le lead ouvert au même numéro", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2026-11-12T22:00:00.000Z")]);
    h.db.lead.findFirst.mockResolvedValue({ id: "leadX", title: "Julie T.", stage: "NOUVEAU", city: null, address: null, qualificationData: { budget: "x" } });
    await reserverRdv({ ...CLIENT, type: "visite", creneau_iso: "2026-11-12T22:00:00.000Z" }, MAINTENANT);
    expect(h.db.lead.create).not.toHaveBeenCalled();
    expect(h.db.appointment.create.mock.calls[0][0].data.leadId).toBe("leadX");
    expect(h.db.lead.update.mock.calls[0][0].data).toMatchObject({ stage: "RDV_BOOKE", qualificationData: { budget: "x", type_projet: "cuisine" } });
  });
});

describe("memeCreneau", () => {
  const d = new Date("2026-11-12T22:00:00.000Z");
  it("compare l'iso avec fuseau, sinon le texte normalisé", () => {
    expect(memeCreneau("2026-11-12T22:00:00.000Z", d)).toBe(true);
    expect(memeCreneau("2026-11-12T17:00:00-05:00", d)).toBe(true);
    expect(memeCreneau("2026-11-12T22:00:00", d)).toBe(false);
    expect(memeCreneau("CRENEAU 2026-11-12t22:00:00.000z", d)).toBe(true);
    expect(memeCreneau("créneau 2026-11-13T22:00:00.000Z", d)).toBe(false);
    expect(memeCreneau("oui", d)).toBe(false);
  });
});

describe("enregistrerDemande", () => {
  it("crée un lead qualifié sans rendez-vous et alerte l'admin", async () => {
    const r = await enregistrerDemande({ ...CLIENT, canal: "instagram" });
    expect(r.ok).toBe(true);
    expect(h.db.lead.create.mock.calls[0][0].data).toMatchObject({ engagementStatus: "QUALIFIE", stage: "NOUVEAU" });
    expect(h.db.appointment.create).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalledOnce();
  });
});

describe("préférences d'horaire de l'agent", () => {
  it("jours, moments et date de départ deviennent un filtre", () => {
    expect(filtreDesPreferences({ jours: ["mercredi", "Jeudi"], moments: ["après-midi"], a_partir_du: "2100-01-05" }, MAINTENANT)).toEqual({
      jours: [3, 4],
      moments: ["apres-midi"],
      aPartirDe: "2100-01-05",
    });
    expect(filtreDesPreferences({ jours: "fin de semaine", moments: ["fin de journée"] }, MAINTENANT)).toEqual({ jours: [0, 6], moments: ["soir"], aPartirDe: "2099-01-01" });
    expect(filtreDesPreferences({ moments: ["heure du dîner"] }, MAINTENANT).moments).toEqual(["matin", "apres-midi"]);
    // Valeurs inconnues ou date passée : ignorées, jamais le jour même.
    expect(filtreDesPreferences({ jours: ["n'importe"], a_partir_du: "2020-01-01" }, MAINTENANT)).toEqual({ aPartirDe: "2099-01-01" });
    // Mauvaise année donnée par l'agent : même mois et même jour, à la prochaine occurrence.
    expect(filtreDesPreferences({ a_partir_du: "2025-03-05" }, MAINTENANT).aPartirDe).toBe("2099-03-05");
  });

  it("retrouve le jour d'un créneau en texte ou en iso", () => {
    expect(jourDuCreneau("mardi 24 novembre à 11 h 00", MAINTENANT)).toBe("2026-11-24");
    expect(jourDuCreneau("vendredi 1er janvier à 9 h 00", MAINTENANT)).toBe("2027-01-01");
    expect(jourDuCreneau("2026-11-24T16:00:00.000Z", MAINTENANT)).toBe("2026-11-24");
    expect(jourDuCreneau("demain", MAINTENANT)).toBeNull();
  });
});

describe("un seul rendez-vous par client (Ginette, 2026-11-22)", () => {
  it("un autre créneau dans la même conversation DÉPLACE le rendez-vous au lieu d'en créer un 2e", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2026-11-12T22:45:00.000Z")]);
    h.db.appointment.findFirst.mockResolvedValue({ id: "rdv1", leadId: "lead1", dateHeure: new Date("2026-11-12T17:00:00.000Z"), googleEventId: "g1", createdAt: new Date(MAINTENANT.getTime() - 3 * 60_000) });
    h.db.appointment.findUnique.mockResolvedValue({
      id: "rdv1", leadId: "lead1", dateHeure: new Date("2026-11-12T17:00:00.000Z"), dureeMin: 30, type: "VISITE_SOUMISSION", adresse: "12 rue des Érables", assigneeId: null, googleEventId: "g1", statut: "CONFIRME",
      lead: { id: "lead1", title: "Julie Tremblay", phone: "+14185551234", address: null, city: "Québec", assignedToId: null, archivedAt: null },
    });
    h.db.lead.update.mockResolvedValue({ id: "lead1", title: "Julie Tremblay" });
    const r = await reserverRdv({ ...CLIENT, type: "visite", creneau_iso: "2026-11-12T22:45:00.000Z" }, MAINTENANT);
    expect(r.rendezVousId).toBe("rdv1");
    expect(r.confirmation).toMatch(/déplacé/);
    expect(h.db.appointment.create).not.toHaveBeenCalled();
    expect(h.db.appointment.update.mock.calls[0][0].data.dateHeure.toISOString()).toBe("2026-11-12T22:45:00.000Z");
    expect(h.db.scheduledJob.create).toHaveBeenCalled();
  });

  it("un rendez-vous plus ancien n'est jamais changé par l'agent : l'équipe est prévenue", async () => {
    h.proposeSlots.mockResolvedValue([creneau("2026-11-12T22:45:00.000Z")]);
    h.db.appointment.findFirst.mockResolvedValue({ id: "rdv1", leadId: "lead1", dateHeure: new Date("2026-11-12T17:00:00.000Z"), googleEventId: null, createdAt: new Date(MAINTENANT.getTime() - 5 * 3600_000) });
    await expect(reserverRdv({ ...CLIENT, type: "visite", creneau_iso: "2026-11-12T22:45:00.000Z" }, MAINTENANT)).rejects.toThrow(/déjà un rendez-vous/);
    expect(h.db.appointment.create).not.toHaveBeenCalled();
    expect(h.db.appointment.update).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalled();
  });
});

describe("annulerRdv (Solange Essai, 2026-11-24)", () => {
  const LEAD = { id: "lead9", title: "Solange Essai", stage: "RDV_BOOKE", assignedToId: null };
  beforeEach(() => {
    h.db.appointment.findFirst.mockResolvedValue({ leadId: "lead9", dateHeure: new Date("2026-11-11T13:00:00.000Z"), dureeMin: 30 });
    h.db.lead.findUnique.mockResolvedValue(LEAD);
    h.annulerRdvLead.mockResolvedValue([{ id: "rdv9", dateHeure: new Date("2026-11-11T13:00:00.000Z"), type: "VISITE_SOUMISSION" }]);
  });

  it("annule le rendez-vous, met le lead en Plus tard à la date voulue, note + alerte", async () => {
    const r = await annulerRdv({ prenom: "Solange", telephone: "(418) 555-3143", raison: "trop tôt, on veut attendre quelques mois", recontacter_le: "2027-02-11" }, MAINTENANT);
    expect(r.annule).toBe(true);
    expect(h.db.appointment.findFirst.mock.calls[0][0].where.lead).toEqual({ phone: "+14185553143" });
    expect(h.annulerRdvLead).toHaveBeenCalledWith("lead9", { par: "le client via l'agent IA (messagerie)" }, "raison : trop tôt, on veut attendre quelques mois");
    expect(h.db.lead.update).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "lead9" }), data: { stage: "PLUS_TARD" } }));
    expect(h.appliquerEtape).toHaveBeenCalledWith(LEAD, "RDV_BOOKE", "PLUS_TARD", new Date("2027-02-11T14:00:00.000Z"), MAINTENANT);
    expect(h.db.activity.create).toHaveBeenCalled();
    expect(h.texterAdmin.mock.calls[0][0]).toMatch(/ANNULÉ.*trop tôt/);
  });

  it("simple annulation : lead revient à Contacté, pas de Plus tard", async () => {
    await annulerRdv({ telephone: "418 555-3143", raison: "j'ai un empêchement" }, MAINTENANT);
    expect(h.appliquerEtape).not.toHaveBeenCalled();
    expect(h.db.lead.update).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "lead9" }), data: { stage: "CONTACTE" } }));
  });

  it("aucune fiche au numéro : rien d'annulé, l'admin prévenu quand même", async () => {
    h.db.appointment.findFirst.mockResolvedValue(null);
    h.db.lead.findFirst.mockResolvedValue(null);
    const r = await annulerRdv({ telephone: "418 555-0000", raison: "annule" }, MAINTENANT);
    expect(r.annule).toBe(false);
    expect(h.annulerRdvLead).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalled();
  });

  it("exige un téléphone valide", async () => {
    await expect(annulerRdv({ raison: "x" }, MAINTENANT)).rejects.toThrow(/telephone/);
  });
});
