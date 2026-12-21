/**
 * Planification des rappels de RDV / d'appel (rappels-rdv.ts) : moments d'envoi, remplacement
 * des rappels en attente et garde « date toujours prévue ». Prisma est mocké.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: { scheduledJob: { updateMany: vi.fn(), create: vi.fn() } } }));
vi.mock("@/lib/prisma", () => ({ prisma: h.db }));

import { dateToujoursPrevue, decalagesRappel, momentsRappel, planifierRappelsAppel, planifierRappelsClient, planifierRappelsLead, videoSiPremier } from "./rappels-rdv";

const dans = (heures: number) => new Date(Date.now() + heures * 3600_000);

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.REMINDER_OFFSETS_HOURS;
});

describe("moments des rappels", () => {
  it("24 h et 2 h par défaut", () => {
    expect(decalagesRappel(undefined)).toEqual([24, 2]);
    expect(decalagesRappel("48, 3,x,0")).toEqual([48, 3]);
  });

  it("ne garde que les rappels encore à venir", () => {
    const maintenant = new Date("2026-11-10T15:00:00Z");
    expect(momentsRappel(new Date("2026-11-12T15:00:00Z"), maintenant).map((m) => m.heures)).toEqual([24, 2]);
    expect(momentsRappel(new Date("2026-11-11T10:00:00Z"), maintenant).map((m) => m.heures)).toEqual([2]);
    expect(momentsRappel(new Date("2026-11-10T16:00:00Z"), maintenant)).toEqual([]);
  });
});

describe("planification", () => {
  it("lead sans rendez-vous lié : annule les anciens, recrée 24 h et 2 h avec la date visée", async () => {
    const date = dans(72);
    expect(await planifierRappelsLead("L1", date)).toBe(2);
    expect(h.db.scheduledJob.updateMany).toHaveBeenCalledWith({
      where: { type: "RAPPEL_RDV", status: "PENDING", payload: { path: ["leadId"], equals: "L1" }, organizationId: "org_principale" },
      data: { status: "CANCELLED" },
    });
    const crees = h.db.scheduledJob.create.mock.calls.map((c) => c[0].data);
    expect(crees.map((d) => d.payload)).toEqual([
      { leadId: "L1", prevuA: date.toISOString(), step: "24h", video: true },
      { leadId: "L1", prevuA: date.toISOString(), step: "2h" },
    ]);
    expect(crees[0].runAt.getTime()).toBe(date.getTime() - 24 * 3600_000);
    expect(crees.every((d) => d.type === "RAPPEL_RDV")).toBe(true);
  });

  it("lead avec rendez-vous lié : le rappel porte appointmentId", async () => {
    await planifierRappelsLead("L1", dans(72), "A1");
    expect(h.db.scheduledJob.create.mock.calls[0][0].data.payload).toMatchObject({ leadId: "L1", appointmentId: "A1" });
  });

  it("plan 21 : seul le rappel le plus tôt d'une visite de lead porte la vidéo", async () => {
    const date = dans(10); // le rappel de 24 h est déjà passé : celui de 2 h devient le premier
    await planifierRappelsLead("L1", date);
    expect(h.db.scheduledJob.create.mock.calls.map((c) => c[0].data.payload)).toEqual([{ leadId: "L1", prevuA: date.toISOString(), step: "2h", video: true }]);
    vi.clearAllMocks();
    await planifierRappelsClient("C1", dans(72));
    expect(h.db.scheduledJob.create.mock.calls.every((c) => !("video" in c[0].data.payload))).toBe(true);
  });

  it("plan 21 : jamais de vidéo pour un appel ni hors des rappels de lead", () => {
    expect(videoSiPremier("RAPPEL_RDV", "visite", 0)).toEqual({ video: true });
    expect(videoSiPremier("RAPPEL_RDV", "visite", 1)).toEqual({});
    expect(videoSiPremier("RAPPEL_RDV", "appel", 0)).toEqual({});
    expect(videoSiPremier("RAPPEL_RDV_CLIENT", "visite", 0)).toEqual({});
  });

  it("date retirée : annule sans rien recréer", async () => {
    expect(await planifierRappelsClient("C1", null)).toBe(0);
    expect(h.db.scheduledJob.updateMany).toHaveBeenCalledTimes(1);
    expect(h.db.scheduledJob.create).not.toHaveBeenCalled();
  });

  it("client et appels : leur propre type de job et leur propre clé", async () => {
    await planifierRappelsClient("C1", dans(72));
    await planifierRappelsAppel({ referrerId: "R1" }, dans(72));
    await planifierRappelsAppel({ sousTraitantId: "S1" }, dans(72));
    const vus = h.db.scheduledJob.updateMany.mock.calls.map((c) => [c[0].where.type, c[0].where.payload.path[0]]);
    expect(vus).toEqual([["RAPPEL_RDV_CLIENT", "clientId"], ["RAPPEL_APPEL", "referrerId"], ["RAPPEL_APPEL", "sousTraitantId"]]);
  });

  it("RDV dans moins de 2 h : aucun rappel", async () => {
    expect(await planifierRappelsLead("L1", dans(1))).toBe(0);
  });
});

describe("date toujours prévue", () => {
  it("vrai seulement si la fiche porte encore la date visée", () => {
    const d = new Date("2026-11-12T15:00:00Z");
    expect(dateToujoursPrevue(d, d.toISOString())).toBe(true);
    expect(dateToujoursPrevue(new Date("2026-11-12T16:00:00Z"), d.toISOString())).toBe(false);
    expect(dateToujoursPrevue(null, d.toISOString())).toBe(false);
    expect(dateToujoursPrevue(d, undefined)).toBe(false);
  });
});
