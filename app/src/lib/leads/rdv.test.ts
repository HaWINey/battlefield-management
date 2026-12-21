/**
 * L2A-12 — fonction unique de prise et de déplacement de RDV. Partie pure (types, titres, couverture d'un créneau) et
 * comportement de prendreRdv / deplacerRdv avec base, Google et créneaux simulés (aucun réseau ni base).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      lead: { findUnique: fn(), update: fn() },
      appointment: { findFirst: fn(), findUnique: fn(), findMany: fn(), create: fn(), update: fn() },
      scheduledJob: { create: fn(), updateMany: fn(), findMany: fn() },
      activity: { create: fn() },
      auditLog: { create: fn() },
      contact: { findFirst: fn() },
      $transaction: vi.fn(async (f: (tx: unknown) => unknown) => f(h.db)),
      $executeRaw: vi.fn(),
    },
    proposeSlots: fn(),
    createCalendarEvent: fn(),
    updateCalendarEvent: fn(),
    sendEmail: fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/availability", () => ({ proposeSlots: h.proposeSlots }));
vi.mock("@/lib/gmail", () => ({ createCalendarEvent: h.createCalendarEvent, updateCalendarEvent: h.updateCalendarEvent, sendEmail: h.sendEmail, deleteCalendarEvent: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/jobs/rappels-delais-reglage", () => ({ lireHeuresRappel: async () => [24, 2] }));
vi.mock("@/lib/leads/etapes", () => ({ appliquerEtape: vi.fn() }));

import { creneauCouvert, deplacerRdv, genreRdvDe, libelleRdv, prendreRdv, TYPE_APPT, typeRdvDe } from "./rdv";

const MAINTENANT = new Date("2026-11-10T15:00:00.000Z");
const QUAND = new Date("2026-11-12T19:00:00.000Z"); // jeudi 12 nov., 14 h à Québec
const libre = (debut: Date, min = 30) => [{ start: debut, end: new Date(debut.getTime() + min * 60_000) }];
const LEAD = { id: "lead1", title: "Julie Tremblay", stage: "NOUVEAU", assignedToId: null, archivedAt: null, address: "12 rue des Érables", city: "Québec", phone: "+14185551234", engagementStatus: "CONTACTE_AUTO" };
const ACTEUR = { user: { id: "u1", name: "Bureau" } };
const base = { leadId: "lead1", quand: QUAND, source: "fiche" as const, acteur: ACTEUR, maintenant: MAINTENANT };

beforeEach(() => {
  vi.clearAllMocks();
  h.db.lead.findUnique.mockResolvedValue(LEAD);
  h.db.lead.update.mockResolvedValue({});
  h.db.appointment.findFirst.mockResolvedValue(null);
  h.db.appointment.findMany.mockResolvedValue([]);
  h.db.appointment.create.mockResolvedValue({ id: "rdv1" });
  h.db.appointment.update.mockResolvedValue({});
  h.db.scheduledJob.create.mockResolvedValue({});
  h.db.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
  h.db.scheduledJob.findMany.mockResolvedValue([]);
  h.db.activity.create.mockResolvedValue({});
  h.db.auditLog.create.mockResolvedValue({});
  h.db.$executeRaw.mockResolvedValue(1);
  h.proposeSlots.mockResolvedValue(libre(QUAND));
  h.createCalendarEvent.mockResolvedValue("g1");
  h.updateCalendarEvent.mockResolvedValue(undefined);
});

describe("types et titres (purs)", () => {
  it("typeRdvDe : tout ce qui parle d'appel est un appel, le reste une visite", () => {
    expect(typeRdvDe("Appel")).toBe("appel");
    expect(typeRdvDe("Appel téléphonique")).toBe("appel");
    expect(typeRdvDe("Appel découverte — visualiseur")).toBe("appel");
    expect(typeRdvDe("VISITE_SOUMISSION")).toBe("visite");
    expect(typeRdvDe("Visite / estimation")).toBe("visite");
    expect(typeRdvDe("Visite gratuite à domicile — visualiseur")).toBe("visite");
    expect(typeRdvDe("Prise de mesures")).toBe("visite");
    expect(typeRdvDe(null)).toBe("visite");
  });
  it("genre présélectionné : vide = Appel", () => {
    expect(genreRdvDe(null)).toBe("Appel");
    expect(genreRdvDe("VISITE_SOUMISSION")).toBe("Visite");
    expect(genreRdvDe("Appel téléphonique")).toBe("Appel");
  });
  it("titre unique, jamais « Visite soumission » pour un appel", () => {
    expect(libelleRdv("appel", "Julie")).toBe("📞 Appel — Julie");
    expect(libelleRdv("visite", "Julie")).toBe("📍 Visite — Julie");
    expect(libelleRdv("visite", "Julie", "porte_a_porte")).toBe("📍 Visite (porte-à-porte) — Julie");
    expect(TYPE_APPT).toEqual({ visite: "VISITE_SOUMISSION", appel: "Appel" });
  });
  it("creneauCouvert : créneau exact, hors grille couvert par deux créneaux contigus, trou", () => {
    const a = new Date("2026-11-12T15:00:00Z");
    const b = new Date("2026-11-12T15:30:00Z");
    const c = new Date("2026-11-12T16:30:00Z");
    expect(creneauCouvert(libre(a), a, 30)).toBe(true);
    expect(creneauCouvert([...libre(b), ...libre(a)], new Date("2026-11-12T15:15:00Z"), 30)).toBe(true);
    expect(creneauCouvert([...libre(a), ...libre(c)], new Date("2026-11-12T15:15:00Z"), 30)).toBe(false);
    expect(creneauCouvert([], a, 30)).toBe(false);
  });
});

describe("prendreRdv", () => {
  it("prise simple : rendez-vous, fiche à « RDV booké », rappels, événement Google marqué CRM, relances annulées", async () => {
    const r = await prendreRdv({ ...base, type: "appel", creneau: "avertir", siDejaUnRdv: "refuser" });
    expect(r).toMatchObject({ ok: true, appointmentId: "rdv1", deplace: false, etapeChangee: true, avertissements: [] });
    expect(h.db.$executeRaw).toHaveBeenCalledOnce();
    expect(h.db.appointment.create.mock.calls[0][0].data).toMatchObject({ leadId: "lead1", dateHeure: QUAND, dureeMin: 15, type: "Appel", statut: "CONFIRME", adresse: null });
    expect(h.db.lead.update.mock.calls[0][0].data).toEqual({ rdvAt: QUAND, rdvType: "Appel", stage: "RDV_BOOKE", engagementStatus: "RDV_PRIS" });
    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(2);
    expect(h.db.scheduledJob.create.mock.calls[0][0].data.payload).toMatchObject({ leadId: "lead1", appointmentId: "rdv1", step: "24h" });
    const ev = h.createCalendarEvent.mock.calls[0][0];
    expect(ev).toMatchObject({ summary: "📞 Appel — Julie Tremblay", start: QUAND, durationMin: 15, crm: true });
    expect(ev.location).toBeUndefined();
    expect(ev.description).toContain("Tél : +14185551234");
    expect(h.db.scheduledJob.updateMany.mock.calls.some((c) => c[0].where.type === "SUIVI_LEAD")).toBe(true);
  });

  it("lead « Perdu » : passe à « RDV booké », raison de perte effacée", async () => {
    h.db.lead.findUnique.mockResolvedValue({ ...LEAD, stage: "PERDU" });
    await prendreRdv({ ...base, type: "visite", creneau: "avertir", siDejaUnRdv: "refuser" });
    expect(h.db.lead.update.mock.calls[0][0].data).toMatchObject({ stage: "RDV_BOOKE", perduRaison: null, perduNote: null, perduLe: null });
    expect(h.db.appointment.create.mock.calls[0][0].data).toMatchObject({ type: "VISITE_SOUMISSION", dureeMin: 30, adresse: "12 rue des Érables, Québec" });
  });

  it("lead déjà en « Soumission envoyée » : l'étape ne recule pas", async () => {
    h.db.lead.findUnique.mockResolvedValue({ ...LEAD, stage: "SOUMISSION", engagementStatus: "SOUMISSION_ENVOYEE" });
    const r = await prendreRdv({ ...base, type: "visite", creneau: "exiger_libre", siDejaUnRdv: "refuser" });
    expect(r).toMatchObject({ ok: true, etapeChangee: false });
    expect(h.db.lead.update.mock.calls[0][0].data).toEqual({ rdvAt: QUAND, rdvType: "VISITE_SOUMISSION" });
  });

  it("date passée ou lead archivé : refusé, rien n'est écrit", async () => {
    const passe = await prendreRdv({ ...base, quand: new Date("2026-11-09T12:00:00Z"), type: "visite", creneau: "avertir", siDejaUnRdv: "refuser" });
    expect(passe).toMatchObject({ ok: false, code: "DATE_INVALIDE" });
    h.db.lead.findUnique.mockResolvedValue({ ...LEAD, archivedAt: new Date() });
    expect(await prendreRdv({ ...base, type: "visite", creneau: "avertir", siDejaUnRdv: "refuser" })).toMatchObject({ ok: false, code: "LEAD_ARCHIVE" });
    expect(h.db.appointment.create).not.toHaveBeenCalled();
  });

  it("machine : créneau qui n'est plus libre → refusé ; personne : pris avec un avertissement", async () => {
    h.proposeSlots.mockResolvedValue([]);
    expect(await prendreRdv({ ...base, type: "visite", creneau: "exiger_libre", siDejaUnRdv: "refuser" })).toMatchObject({ ok: false, code: "CRENEAU_PRIS" });
    expect(h.db.appointment.create).not.toHaveBeenCalled();
    const r = await prendreRdv({ ...base, type: "visite", creneau: "avertir", siDejaUnRdv: "refuser" });
    expect(r.ok && r.avertissements.length).toBe(1);
  });

  it("deux réservations simultanées du même créneau : le chevauchement relu dans la transaction refuse la 2e", async () => {
    h.db.appointment.findMany.mockResolvedValue([{ id: "autre", dateHeure: QUAND, dureeMin: 30, assigneeId: null, lead: { title: "Autre client", assignedToId: null } }]);
    expect(await prendreRdv({ ...base, type: "visite", creneau: "exiger_libre", siDejaUnRdv: "refuser" })).toMatchObject({ ok: false, code: "CRENEAU_PRIS" });
    expect(h.db.appointment.create).not.toHaveBeenCalled();
  });

  it("un RDV à venir existe : refusé (refuser) ou déplacé, jamais un 2e (deplacer)", async () => {
    const existant = { id: "rdv0", dateHeure: new Date("2026-11-11T19:00:00Z") };
    h.db.appointment.findFirst.mockResolvedValue(existant);
    expect(await prendreRdv({ ...base, type: "visite", creneau: "avertir", siDejaUnRdv: "refuser" })).toMatchObject({ ok: false, code: "DEJA_UN_RDV", rdvExistant: { id: "rdv0" } });
    h.db.appointment.findUnique.mockResolvedValue({ ...existant, leadId: "lead1", dureeMin: 30, type: "VISITE_SOUMISSION", adresse: null, assigneeId: null, googleEventId: "g0", statut: "CONFIRME", lead: LEAD });
    const r = await prendreRdv({ ...base, type: "visite", creneau: "avertir", siDejaUnRdv: "deplacer" });
    expect(r).toMatchObject({ ok: true, appointmentId: "rdv0", deplace: true });
    expect(h.db.appointment.create).not.toHaveBeenCalled();
  });

  it("Google en panne : le RDV est pris quand même", async () => {
    h.createCalendarEvent.mockRejectedValue(new Error("Google indisponible"));
    const r = await prendreRdv({ ...base, type: "appel", creneau: "avertir", siDejaUnRdv: "refuser" });
    expect(r.ok).toBe(true);
    expect(h.db.appointment.create).toHaveBeenCalledOnce();
    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(2);
  });
});

describe("deplacerRdv", () => {
  const APPEL = {
    id: "rdv1", leadId: "lead1", dateHeure: QUAND, dureeMin: 15, type: "Appel", adresse: null, assigneeId: null, googleEventId: "g1", statut: "CONFIRME", lead: LEAD,
  };
  beforeEach(() => h.db.appointment.findUnique.mockResolvedValue(APPEL));

  it("Google ne reçoit QUE la nouvelle heure : description, lieu et titre (« Appel ») gardés", async () => {
    const apres = new Date("2026-11-13T19:00:00Z");
    const r = await deplacerRdv("rdv1", apres, { source: "calendrier", acteur: ACTEUR, creneau: "avertir", maintenant: MAINTENANT });
    expect(r).toMatchObject({ ok: true, deplace: true });
    expect(h.updateCalendarEvent).toHaveBeenCalledWith("g1", { start: apres, durationMin: 15 });
    expect(h.db.appointment.update.mock.calls[0][0].data).toEqual({ dateHeure: apres, dureeMin: 15 });
    // Rappels : anciens annulés, ceux de la nouvelle heure créés (aux délais des appels).
    expect(h.db.scheduledJob.updateMany.mock.calls[0][0].where.type).toBe("RAPPEL_RDV");
    expect(h.db.scheduledJob.create).toHaveBeenCalledTimes(2);
  });

  it("même heure : aucun rappel refait (aucun double), rien n'est envoyé à Google", async () => {
    await deplacerRdv("rdv1", QUAND, { source: "fiche", acteur: ACTEUR, creneau: "avertir", maintenant: MAINTENANT });
    expect(h.db.scheduledJob.updateMany).not.toHaveBeenCalled();
    expect(h.db.scheduledJob.create).not.toHaveBeenCalled();
    expect(h.updateCalendarEvent).not.toHaveBeenCalled();
  });

  it("type changé (appel → visite) : titre et lieu mis à jour", async () => {
    const apres = new Date("2026-11-13T19:00:00Z");
    await deplacerRdv("rdv1", apres, { type: "visite", adresse: "5 rue Principale", source: "fiche", acteur: ACTEUR, creneau: "avertir", maintenant: MAINTENANT });
    expect(h.updateCalendarEvent).toHaveBeenCalledWith("g1", { start: apres, durationMin: 30, summary: "📍 Visite — Julie Tremblay", location: "5 rue Principale" });
  });
});
