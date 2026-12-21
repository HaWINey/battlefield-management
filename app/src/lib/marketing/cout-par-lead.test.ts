import { describe, expect, it } from "vitest";
import { calculerCoutParEtape, periodePrecedente, periodeQuebec, sourceDeTouche } from "./cout-par-lead";
import { avecPubDeLaTouche } from "./performance-pubs";

const lead = (source: Parameters<typeof calculerCoutParEtape>[1][number]["source"], stage = "NOUVEAU", rdvAt: Date | null = null) => ({ source, stage, rdvAt, evenements: [] as string[] });

describe("periodeQuebec", () => {
  it("commence à minuit, HEURE DE QUÉBEC, du premier jour civil", () => {
    // 21 nov. 2026, 2 h UTC = 20 nov., 21 h à Québec : le jour « aujourd'hui » est le 20, pas le 21.
    const p = periodeQuebec(7, new Date("2026-11-21T02:00:00Z"));
    expect(p.debut.toISOString()).toBe("2026-11-14T05:00:00.000Z"); // 14 nov., 0 h HNE
    expect(p.fin.toISOString()).toBe("2026-11-21T02:00:00.000Z");
  });
  it("heure avancée : minuit = 4 h UTC", () => {
    expect(periodeQuebec(1, new Date("2026-07-10T12:00:00Z")).debut.toISOString()).toBe("2026-07-10T04:00:00.000Z");
  });
  it("période précédente : les mêmes jours civils, juste avant", () => {
    const p = periodeQuebec(7, new Date("2026-11-21T15:00:00Z"));
    const prec = periodePrecedente(p, 7);
    expect(prec.fin).toEqual(p.debut);
    expect(prec.debut.toISOString()).toBe("2026-11-08T05:00:00.000Z");
  });
});

describe("calculerCoutParEtape", () => {
  it("une dépense et 3 leads : 1 calcul, le même chiffre pour les trois pages", () => {
    const depenses = [{ source: "Facebook / Instagram (pub)" as const, montant: 90 }];
    const leads = [lead("Facebook / Instagram (pub)", "RDV_BOOKE"), lead("Facebook / Instagram (pub)", "GAGNE"), lead("Facebook / Instagram (pub)")];
    const toutes = calculerCoutParEtape(depenses, leads); // /marketing, /marketing-analyse
    const meta = calculerCoutParEtape(depenses, leads, "Facebook / Instagram (pub)"); // /pubs
    expect(toutes).toMatchObject({ depense: 90, leads: 3, rdv: 2, contrats: 1, coutParLead: 30, coutParRdv: 45, coutParContrat: 90 });
    expect(meta.coutParLead).toBe(toutes.coutParLead);
  });
  it("leads non payants hors du total ; achetés et commissions comptés à leur source", () => {
    const depenses = [
      { source: "Google Ads" as const, montant: 100 },
      { source: "SoumissionRénovation (achetés)" as const, montant: 60 },
      { source: "Porte-à-porte" as const, montant: 40 },
    ];
    const leads = [lead("Google Ads"), lead("SoumissionRénovation (achetés)"), lead("SoumissionRénovation (achetés)"), lead("Porte-à-porte"), lead("Référence"), lead("Google (naturel)")];
    const t = calculerCoutParEtape(depenses, leads);
    expect(t).toMatchObject({ depense: 200, leads: 4, coutParLead: 50, detail: { pub: 100, achetes: 60, commissions: 40 } });
    expect(calculerCoutParEtape(depenses, leads, "SoumissionRénovation (achetés)")).toMatchObject({ depense: 60, leads: 2, coutParLead: 30 });
    expect(calculerCoutParEtape(depenses, leads, "Porte-à-porte").detail).toEqual({ pub: 0, achetes: 0, commissions: 40 });
  });
  it("aucun lead → pas de coût (jamais de division par zéro)", () => {
    expect(calculerCoutParEtape([{ source: "Google Ads", montant: 50 }], []).coutParLead).toBeNull();
  });
});

describe("sourceDeTouche (L2A-37)", () => {
  const t = (source: string, o: { canal?: string | null; metaAdId?: string | null; gclid?: string | null } = {}) => ({ source, canal: o.canal ?? null, metaAdId: o.metaAdId ?? null, gclid: o.gclid ?? null });
  it("pub Meta connue ou Lead Ads → Facebook / Instagram ; gclid → Google Ads", () => {
    expect(sourceDeTouche(t("PUBLICITE", { metaAdId: "AD1" }), null)).toBe("Facebook / Instagram (pub)");
    expect(sourceDeTouche(t("PUBLICITE", { canal: "meta_lead_ads (fusionné)" }), null)).toBe("Facebook / Instagram (pub)");
    expect(sourceDeTouche(t("WEB", { gclid: "abc" }), null)).toBe("Google Ads");
  });
  it("achat et porte-à-porte à leur nom ; texto d'un inconnu = Téléphone", () => {
    expect(sourceDeTouche(t("SOUMISSION_RENOVATION"), "Google Ads")).toBe("SoumissionRénovation (achetés)");
    expect(sourceDeTouche(t("PORTE_A_PORTE"), null)).toBe("Porte-à-porte");
    expect(sourceDeTouche(t("TELEPHONE", { canal: "SMS" }), "Google Ads")).toBe("Téléphone");
  });
});

describe("avecPubDeLaTouche (L2A-37)", () => {
  const l = { metaAdId: "AD_ORIGINE", metaAdName: "Pub d'origine", metaCampaignName: "Campagne A" };
  it("un lead revenu par une autre pub compte pour cette pub", () => {
    expect(avecPubDeLaTouche(l, { metaAdId: "AD_HIER" })).toEqual({ metaAdId: "AD_HIER", metaAdName: null, metaCampaignName: null });
  });
  it("même pub ou touche sans pub : lead inchangé", () => {
    expect(avecPubDeLaTouche(l, { metaAdId: "AD_ORIGINE" })).toBe(l);
    expect(avecPubDeLaTouche(l, undefined)).toBe(l);
  });
});
