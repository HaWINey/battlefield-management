/** Import d'un lead Lead Ads (sans base) : colonnes Meta + nom du formulaire ; même téléphone = fusion sans 2e lead. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  existant: null as null | { id: string; title: string; stage: string; metaLeadId: string | null; qualificationData: unknown; createdAt?: Date; archivedAt?: Date | null },
  crees: [] as Record<string, unknown>[],
  maj: [] as Record<string, unknown>[],
  notes: [] as string[],
  textos: [] as string[],
  touches: [] as Record<string, unknown>[],
}));
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_principale",
    db: {
      lead: {
        findFirst: async () => null,
        findMany: async (q: { where: { phone?: string } }) => (q.where.phone && h.existant ? [{ createdAt: new Date("2026-11-01"), archivedAt: null, clientId: null, ...h.existant }] : []),
        update: async (q: Record<string, unknown>) => (h.maj.push(q), {}),
      },
      activity: { create: async (q: { data: { contenu: string } }) => (h.notes.push(q.data.contenu), {}) },
    },
  }),
}));
vi.mock("@/lib/marketing/meta-ads", () => ({
  fetchMetaLead: async (id: string) => ({
    id, created_time: "2026-11-21T10:00:00+0000", form_id: "F1", ad_id: "AD1", ad_name: "3 cuisines", adset_id: "AS1", campaign_id: "C1", campaign_name: "Leads Cuisine",
    field_data: [{ name: "full_name", values: ["Julie Test"] }, { name: "phone_number", values: ["418 555-1234"] }, { name: "quel_est_votre_budget?", values: ["20_000_$_à_40_000_$"] }],
  }),
  nomFormulaireMeta: async () => "Formulaire v3",
}));
vi.mock("@/lib/lead-intake", () => ({
  telephoneValide: (t: string) => t.replace(/\D/g, "").length >= 10,
  creerLeadEntrant: async (i: Record<string, unknown>) => (h.crees.push(i), { leadId: "nouveau", contacted: true, emailed: false }),
}));
vi.mock("@/lib/sms", () => ({ toE164: () => "+14185551234" }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async (t: string) => void h.textos.push(t) }));
vi.mock("@/lib/marketing/touches", () => ({ enregistrerTouche: async (t: Record<string, unknown>) => void h.touches.push(t) }));

import { importerLeadgen, noteReponses } from "./lead-ads-import";

beforeEach(() => {
  h.existant = null;
  h.crees.length = h.maj.length = h.notes.length = h.textos.length = h.touches.length = 0;
});

describe("importerLeadgen", () => {
  it("nouveau : colonnes Meta (pub, ensemble, campagne, formulaire) + réponses dans la note", async () => {
    const r = await importerLeadgen("123456789012345");
    expect(r.leadId).toBe("nouveau");
    expect(h.crees[0].colonnesMeta).toEqual({
      metaLeadId: "123456789012345", metaAdId: "AD1", metaAdName: "3 cuisines", metaAdsetId: "AS1", metaCampaignId: "C1",
      metaCampaignName: "Leads Cuisine", metaFormId: "F1", metaFormName: "Formulaire v3",
    });
    expect(h.notes[0]).toContain("• quel est votre budget? : 20 000 $ à 40 000 $");
    expect(h.notes[0]).toContain("Formulaire : Formulaire v3");
  });
  it("même téléphone : fusion dans le lead existant, aucun nouveau lead ni texto au client, l'admin averti", async () => {
    h.existant = { id: "L0", title: "Julie T.", stage: "CONTACTE", metaLeadId: null, qualificationData: {} };
    const r = await importerLeadgen("123456789012345");
    expect(r).toMatchObject({ leadId: "L0", fusionne: true });
    expect(h.crees).toHaveLength(0);
    expect(h.maj[0]).toMatchObject({ where: { id: "L0" }, data: { metaLeadId: "123456789012345", metaFormName: "Formulaire v3" } });
    expect(h.textos[0]).toContain("déjà dans le CRM");
  });
  it("L2A-37 : 2e formulaire du même numéro → une touche de plus sur le lead existant, avec la pub", async () => {
    h.existant = { id: "L0", title: "Julie T.", stage: "CONTACTE", metaLeadId: "999", qualificationData: {} };
    await importerLeadgen("123456789012345");
    expect(h.touches).toHaveLength(1);
    expect(h.touches[0]).toMatchObject({ leadId: "L0", source: "PUBLICITE", metaAdId: "AD1", metaCampaignId: "C1" });
  });
  it("fusion dans un lead qui a déjà son lead Meta : son metaLeadId est gardé, le nouveau va dans la liste", async () => {
    h.existant = { id: "L0", title: "Julie T.", stage: "RDV_BOOKE", metaLeadId: "999", qualificationData: { meta_leadgen_ids_fusionnes: ["888"] } };
    await importerLeadgen("123456789012345");
    const data = h.maj[0].data as Record<string, unknown>;
    expect(data.metaLeadId).toBeUndefined();
    expect((data.qualificationData as Record<string, unknown>).meta_leadgen_ids_fusionnes).toEqual(["888", "123456789012345"]);
  });
  it("client déjà servi (lead gagné / fini / perdu) : NOUVEAU lead avec premier contact, rien de fusionné, note du lead précédent", async () => {
    for (const stage of ["GAGNE", "EN_COURS", "FINI", "PERDU"]) {
      h.crees.length = h.maj.length = h.notes.length = h.textos.length = 0;
      h.existant = { id: "L0", title: "Julie T.", stage, metaLeadId: null, qualificationData: {} };
      const r = await importerLeadgen("123456789012345");
      expect(r).toMatchObject({ leadId: "nouveau" });
      expect(r.fusionne).toBeUndefined();
      expect(h.crees).toHaveLength(1);
      expect(h.maj.some((m) => (m.where as { id: string }).id === "L0")).toBe(false);
      expect(h.notes.some((n) => n.includes("« Julie T. » est fermé"))).toBe(true);
    }
  });
  it("lead archivé = fermé : nouveau lead", async () => {
    h.existant = { id: "L0", title: "Julie T.", stage: "CONTACTE", metaLeadId: null, qualificationData: {}, archivedAt: new Date("2026-11-02") };
    const r = await importerLeadgen("123456789012345");
    expect(r.leadId).toBe("nouveau");
  });
  it("note sans question personnalisée", () => {
    expect(noteReponses({}, {})).toBe("Formulaire Facebook sans question personnalisée.");
  });
});
