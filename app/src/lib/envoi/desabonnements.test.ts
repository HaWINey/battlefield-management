/**
 * L1-01 — STOP sur un numéro qui a deux dossiers : les deux passent « opt-out », leurs relances automatiques sont
 * annulées (texto planifié oui, courriel planifié manuel non), une seule ligne dans la table. START : ligne retirée.
 * Aucune base : Prisma et le SQL brut simulés.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    interne: false,
    leadsSql: [] as { id: string }[],
    db: {
      desabonnementContact: { findUnique: fn(), create: fn(), update: fn(), updateMany: fn(), findMany: fn(), findFirst: fn() },
      lead: { updateMany: fn() },
      scheduledJob: { findMany: fn(), updateMany: fn() },
    },
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db, sqlOrg: () => ({ $queryRaw: async () => h.leadsSql }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org1", prismaPourOrg: (db: unknown) => db }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/notify-admin", () => ({ estContactInterne: () => h.interne }));
// garde.ts (importé pour la normalisation) lit les réglages : sans objet ici.
vi.mock("@/lib/reglages", () => ({ reglagesDe: () => ({ lire: async () => null }) }));

import { desabonnerNumero, listerDesabonnements, reabonner } from "./desabonnements";

beforeEach(() => {
  h.interne = false;
  h.leadsSql = [{ id: "lead-ancien" }, { id: "lead-recent" }];
  for (const m of Object.values(h.db)) for (const f of Object.values(m)) (f as ReturnType<typeof vi.fn>).mockReset();
  h.db.desabonnementContact.findUnique.mockResolvedValue(null);
  h.db.desabonnementContact.create.mockResolvedValue({ id: "d1" });
  h.db.lead.updateMany.mockResolvedValue({ count: 2 });
  h.db.scheduledJob.findMany.mockResolvedValue([
    { id: "j1", type: "SUIVI_LEAD", payload: { leadId: "lead-ancien" } },
    { id: "j2", type: "SUIVI_SOUMISSION", payload: { leadId: "lead-recent" } },
    { id: "j3", type: "ENVOI_PLANIFIE", payload: { leadId: "lead-ancien", canal: "SMS" } },
    { id: "j4", type: "ENVOI_PLANIFIE", payload: { leadId: "lead-ancien", canal: "COURRIEL" } },
  ]);
  h.db.scheduledJob.updateMany.mockResolvedValue({ count: 3 });
});

describe("desabonnerNumero (STOP)", () => {
  it("deux dossiers du même numéro : une ligne SMS (10 chiffres), les deux optOut, relances annulées", async () => {
    const r = await desabonnerNumero("SMS;-;+14185551234", { source: "mot : STOP", motRecu: "STOP", leadId: "lead-recent" });
    expect(r.issue).toBe("cree");
    expect(h.db.desabonnementContact.create).toHaveBeenCalledTimes(1);
    expect(h.db.desabonnementContact.create.mock.calls[0][0].data).toMatchObject({ organizationId: "org1", canal: "SMS", valeur: "4185551234", source: "mot : STOP" });
    expect(new Set(r.leadIds)).toEqual(new Set(["lead-ancien", "lead-recent"]));
    expect(h.db.lead.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { in: expect.arrayContaining(["lead-ancien", "lead-recent"]) } }), data: { optOut: true, engagementStatus: "OPT_OUT" } }),
    );
    // Texto planifié annulé ; courriel planifié (manuel) gardé.
    expect(h.db.scheduledJob.updateMany.mock.calls[0][0].where.id.in).toEqual(["j1", "j2", "j3"]);
  });

  it("déjà désabonné : pas de 2e ligne", async () => {
    h.db.desabonnementContact.findUnique.mockResolvedValue({ id: "d1", retireLe: null });
    const r = await desabonnerNumero("+14185551234", { source: "mot : stop" });
    expect(r.issue).toBe("deja");
    expect(h.db.desabonnementContact.create).not.toHaveBeenCalled();
  });

  it("réabonné puis STOP de nouveau : la ligne est réactivée (nouvelle date)", async () => {
    h.db.desabonnementContact.findUnique.mockResolvedValue({ id: "d1", retireLe: new Date() });
    const r = await desabonnerNumero("+14185551234", { source: "mot : stop" });
    expect(r.issue).toBe("reactive");
    expect(h.db.desabonnementContact.update.mock.calls[0][0].data).toMatchObject({ retireLe: null, retireParId: null });
  });

  it("numéro de l'équipe : rien n'est inscrit", async () => {
    h.interne = true;
    const r = await desabonnerNumero("+14185550100", { source: "mot : stop" });
    expect(r.issue).toBe("interne");
    expect(h.db.desabonnementContact.create).not.toHaveBeenCalled();
    expect(h.db.lead.updateMany).not.toHaveBeenCalled();
  });

  it("numéro invalide : rien", async () => {
    expect((await desabonnerNumero("123", { source: "x" })).issue).toBe("invalide");
  });
});

describe("reabonner (START)", () => {
  it("ligne retirée, optOut levé, OPT_OUT → HANDOFF", async () => {
    h.db.desabonnementContact.updateMany.mockResolvedValue({ count: 1 });
    h.db.lead.updateMany.mockResolvedValue({ count: 2 });
    const r = await reabonner("SMS", "+14185551234", { source: "mot : START" });
    expect(r).toEqual({ ligneRetiree: true, leadsReabonnes: 2 });
    expect(h.db.desabonnementContact.updateMany.mock.calls[0][0].where).toMatchObject({ canal: "SMS", valeur: "4185551234", retireLe: null });
    const datas = h.db.lead.updateMany.mock.calls.map((c) => c[0].data);
    expect(datas).toContainEqual({ engagementStatus: "HANDOFF" });
    expect(datas).toContainEqual({ optOut: false });
  });
});

describe("listerDesabonnements", () => {
  it("valeurs masquées", async () => {
    h.db.desabonnementContact.findMany.mockResolvedValue([
      { id: "d1", canal: "SMS", valeur: "4185551234", source: "mot : stop", motRecu: "STOP", createdAt: new Date(), leadId: "l1", clientId: null, retireLe: null },
      { id: "d2", canal: "COURRIEL", valeur: "julie@x.ca", source: "reprise", motRecu: null, createdAt: new Date(), leadId: null, clientId: "c1", retireLe: null },
    ]);
    const l = await listerDesabonnements();
    expect(l.map((x) => x.valeur)).toEqual(["…1234", "j***@x.ca"]);
  });
});
