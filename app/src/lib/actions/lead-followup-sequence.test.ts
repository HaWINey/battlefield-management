import { describe, expect, it, vi } from "vitest";

// Phase 4 : délais réglables (lib/leads/cadences.ts) = valeurs de départ dans ces tests.
vi.mock("@/lib/leads/cadences", () => ({ lireCadences: async () => ({ lead: [2, 4, 7], soumission: [2, 5, 10], filet: true }) }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: vi.fn() }));
vi.mock("@/lib/orchestrator", () => ({ isQuietHours: vi.fn(), sendSms: vi.fn() }));
vi.mock("@/lib/gmail", () => ({ sendEmail: vi.fn(), aEcritDepuis: vi.fn() }));
vi.mock("@/lib/notify-admin", () => ({ estContactInterne: vi.fn(), lienCrm: vi.fn(), texterAdmin: vi.fn() }));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: vi.fn() }));
// Objectif de l'IA : ces tests portent sur la séquence (canaux, délais), pas sur le texte « visite / appel ».
vi.mock("@/lib/ia-leads/objectif-reglage", () => ({ lireObjectifIa: async () => "visite" }));

import { delaiBasculeMinutes, sequenceSuivi, traiterSuiviLead } from "./lead-followup";
import { prismaOrg } from "@/lib/organisation/db";
import { sendSms } from "@/lib/orchestrator";
import { sendEmail } from "@/lib/gmail";

describe("séquence de premier contact : un canal à la fois", () => {
  it("courriel d'abord → texto 2 h plus tard → J+4 courriel → J+7 texto", () => {
    expect(sequenceSuivi({ courriel: true, texto: true, premier: "courriel" })).toEqual([
      { step: "bascule", canal: "texto" },
      { step: "4j", canal: "courriel" },
      { step: "7j", canal: "texto" },
    ]);
  });
  it("pas de courriel : texto d'abord, puis relances par texto seulement", () => {
    expect(sequenceSuivi({ courriel: false, texto: true, premier: "texto" })).toEqual([
      { step: "4j", canal: "texto" },
      { step: "7j", canal: "texto" },
    ]);
  });
  it("pas de téléphone : courriel seulement, aucune bascule", () => {
    expect(sequenceSuivi({ courriel: true, texto: false, premier: "courriel" })).toEqual([
      { step: "4j", canal: "courriel" },
      { step: "7j", canal: "courriel" },
    ]);
  });
  it("courriel en échec à l'arrivée (texto parti) : pas de bascule, J+4 par courriel", () => {
    expect(sequenceSuivi({ courriel: true, texto: true, premier: "texto" })).toEqual([
      { step: "4j", canal: "courriel" },
      { step: "7j", canal: "texto" },
    ]);
  });
  it("relances redémarrées à la main : J+2 texto, J+4 courriel, J+7 texto", () => {
    expect(sequenceSuivi({ courriel: true, texto: true, premier: null }).map((e) => `${e.step}:${e.canal}`)).toEqual(["2j:texto", "4j:courriel", "7j:texto"]);
  });
  it("aucune coordonnée : rien", () => {
    expect(sequenceSuivi({ courriel: false, texto: false, premier: null })).toEqual([]);
  });
  it("jamais deux messages à la même étape", () => {
    for (const courriel of [true, false]) for (const texto of [true, false]) for (const premier of ["courriel", "texto", null] as const) {
      const steps = sequenceSuivi({ courriel, texto, premier }).map((e) => e.step);
      expect(new Set(steps).size).toBe(steps.length);
    }
  });
  it("délai de bascule : 2 h par défaut", () => {
    delete process.env.LEAD_BASCULE_MINUTES;
    expect(delaiBasculeMinutes()).toBe(120);
  });
});

describe("lead archivé (L1-01) : jamais relancé", () => {
  it("relance d'un lead archivé : sautée, rien n'est envoyé", async () => {
    const lead = { id: "L1", title: "Jean Test", optOut: false, archivedAt: new Date("2026-12-10T12:00:00Z"), source: "SITE_WEB", engagementStatus: "CONTACTE_AUTO", stage: "NOUVEAU", phone: "4185551234", chatGuid: null, qualificationData: {} };
    const findFirst = vi.fn();
    vi.mocked(prismaOrg).mockResolvedValue({ db: { lead: { findUnique: vi.fn(async () => lead) }, leadMessage: { findFirst } }, orgId: "org1" } as never);
    await expect(traiterSuiviLead({ id: "J1", payload: { leadId: "L1", step: "4j", canal: "texto" } })).resolves.toBe("saute");
    expect(findFirst).not.toHaveBeenCalled();
    expect(sendSms).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
