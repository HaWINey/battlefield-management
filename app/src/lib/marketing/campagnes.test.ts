import { describe, expect, it } from "vitest";
import { alerteVariante, avancement, lienPlateforme, ratios, serieParCases, statutAffiche, variantes, type EntiteVariante, type LigneDetail } from "./campagnes";

const MAINTENANT = new Date("2026-11-19T12:00:00Z");

describe("statutAffiche", () => {
  it("Meta : active, en pause, en pause par la campagne", () => {
    expect(statutAffiche({ status: "ACTIVE", effectiveStatus: "ACTIVE" }, MAINTENANT)).toEqual({ libelle: "Active", ton: "actif" });
    expect(statutAffiche({ status: "PAUSED", effectiveStatus: "PAUSED" }, MAINTENANT).ton).toBe("pause");
    expect(statutAffiche({ status: "ACTIVE", effectiveStatus: "CAMPAIGN_PAUSED" }, MAINTENANT)).toEqual({ libelle: "Campagne en pause", ton: "pause" });
    expect(statutAffiche({ status: "ACTIVE", effectiveStatus: "DISAPPROVED" }, MAINTENANT)).toEqual({ libelle: "Refusée", ton: "probleme" });
  });
  it("Google : ENABLED/ELIGIBLE = active, REMOVED = supprimée, ENDED = terminée", () => {
    expect(statutAffiche({ status: "ENABLED", effectiveStatus: "ELIGIBLE" }, MAINTENANT).ton).toBe("actif");
    expect(statutAffiche({ status: "REMOVED" }, MAINTENANT).libelle).toBe("Supprimée");
    expect(statutAffiche({ status: "ENABLED", effectiveStatus: "ENDED" }, MAINTENANT).ton).toBe("termine");
  });
  it("une date de fin passée = terminée même si encore « active »", () => {
    expect(statutAffiche({ status: "ACTIVE", stopTime: new Date("2026-11-01") }, MAINTENANT).libelle).toBe("Terminée");
  });
});

describe("lienPlateforme", () => {
  it("Meta : campagne → ses ensembles, pub → la pub sélectionnée", () => {
    const c = lienPlateforme({ plateforme: "META", niveau: "CAMPAIGN", id: "11", campaignId: "11" }, "act_44");
    expect(c).toBe("https://adsmanager.facebook.com/adsmanager/manage/adsets?act=44&selected_campaign_ids=11");
    const p = lienPlateforme({ plateforme: "META", niveau: "AD", id: "33", campaignId: "11", adsetId: "22" }, "44");
    expect(p).toContain("/manage/ads?");
    expect(p).toContain("selected_ad_ids=33");
    expect(p).toContain("selected_adset_ids=22");
  });
  it("Google : compte client sans tirets, campagne et groupe d'annonces", () => {
    const c = lienPlateforme({ plateforme: "GOOGLE", niveau: "CAMPAIGN", id: "24", campaignId: "24" }, "555-000-1234", "a@b.c");
    expect(c).toBe("https://ads.google.com/aw/adgroups?__e=5550001234&campaignId=24&authuser=a%40b.c");
    const g = lienPlateforme({ plateforme: "GOOGLE", niveau: "ADSET", id: "200", campaignId: "24" }, "5550001234");
    expect(g).toContain("/aw/ads?");
    expect(g).toContain("adGroupId=200");
  });
});

describe("ratios et alertes", () => {
  it("CTR, CPC, CPL ; null sans dénominateur", () => {
    expect(ratios({ depense: 50, impressions: 1000, clics: 20, leads: 2 })).toEqual({ ctr: 2, cpc: 2.5, cpl: 25 });
    expect(ratios({ depense: 0, impressions: 0, clics: 0, leads: 0 })).toEqual({ ctr: null, cpc: null, cpl: null });
  });
  it("dépense sans lead : seulement au-delà de 30 % et 15 $", () => {
    const camp = { depense: 100, impressions: 0, clics: 0, leads: 4 };
    expect(alerteVariante({ depense: 40, impressions: 0, clics: 0, leads: 0, part: 40 }, camp)).toBe("Dépense sans lead");
    expect(alerteVariante({ depense: 10, impressions: 0, clics: 0, leads: 0, part: 10 }, camp)).toBeNull();
  });
  it("lead plus de 2 fois plus cher que la moyenne de la campagne", () => {
    const camp = { depense: 100, impressions: 0, clics: 0, leads: 4 }; // 25 $ / lead
    expect(alerteVariante({ depense: 60, impressions: 0, clics: 0, leads: 1, part: 60 }, camp)).toBe("Lead 2× plus cher");
    expect(alerteVariante({ depense: 40, impressions: 0, clics: 0, leads: 2, part: 40 }, camp)).toBeNull();
  });
});

describe("serieParCases", () => {
  const l = (d: string, v: number) => ({ date: new Date(`${d}T00:00:00Z`), v });
  it("une case par jour, hors période ignorée", () => {
    const s = serieParCases([l("2026-11-01", 5), l("2026-11-03", 2), l("2026-11-03", 1), l("2026-10-31", 9)], (x) => x.v, new Date("2026-11-01T00:00:00Z"), 3);
    expect(s).toEqual([5, 0, 3]);
  });
  it("cases d'une semaine", () => {
    const s = serieParCases([l("2026-11-01", 1), l("2026-11-08", 2)], (x) => x.v, new Date("2026-11-01T00:00:00Z"), 14, 7);
    expect(s).toEqual([1, 2]);
  });
});

describe("avancement", () => {
  it("budget quotidien : rythme des 7 derniers jours", () => {
    const a = avancement({ startTime: new Date("2026-11-06T12:00:00Z"), stopTime: null, dailyBudget: 50, lifetimeBudget: null, spendTotal: 247 }, 175, MAINTENANT);
    expect(a.joursDiffusion).toBe(13);
    expect(a.moyenne7j).toBe(25);
    expect(a.pctRythme).toBe(50);
    expect(a.pctBudget).toBeNull();
  });
  it("budget total et date de fin", () => {
    const a = avancement({ startTime: new Date("2026-11-01T00:00:00Z"), stopTime: new Date("2026-11-29T12:00:00Z"), dailyBudget: null, lifetimeBudget: 400, spendTotal: 300 }, 70, MAINTENANT);
    expect(a.pctBudget).toBe(75);
    expect(a.joursRestants).toBe(10);
  });
});

describe("variantes", () => {
  const ent = (level: "ADSET" | "AD", id: string, adsetId: string | null, status = "ACTIVE"): EntiteVariante => ({
    level,
    externalId: id,
    adsetId,
    name: `${level} ${id}`,
    status,
    effectiveStatus: status,
  });
  const ligne = (id: string, adsetId: string, depense: number, leads = 0): LigneDetail => ({ level: "AD", externalId: id, adsetId, depense, impressions: depense * 10, clics: depense, leads });

  it("regroupe les pubs dans leur ensemble, triées par dépense, avec la part du budget", () => {
    const lignes = [ligne("a1", "s1", 10, 1), ligne("a2", "s1", 35), ligne("a1", "s1", 10, 1), ligne("b1", "s2", 60, 2)];
    const r = variantes(lignes, [ent("ADSET", "s1", null), ent("ADSET", "s2", null), ent("AD", "a1", "s1"), ent("AD", "a2", "s1"), ent("AD", "b1", "s2")], {
      depense: 115,
      impressions: 1150,
      clics: 115,
      leads: 4,
    });
    expect(r.map((e) => e.id)).toEqual(["s2", "s1"]);
    expect(r[1].depense).toBe(55);
    expect(r[1].pubs.map((p) => [p.id, p.depense, p.part])).toEqual([
      ["a2", 35, 30.4],
      ["a1", 20, 17.4],
    ]);
    expect(r[1].pubs[0].alerte).toBe("Dépense sans lead");
  });
  it("garde les pubs actives sans dépense, oublie les pubs en pause sans dépense", () => {
    const r = variantes([ligne("a1", "s1", 10)], [ent("ADSET", "s1", null), ent("AD", "a1", "s1"), ent("AD", "a2", "s1"), ent("AD", "a3", "s1", "PAUSED")], {
      depense: 10,
      impressions: 100,
      clics: 10,
      leads: 0,
    });
    expect(r[0].pubs.map((p) => p.id)).toEqual(["a1", "a2"]);
  });
  it("Performance Max : lignes ADSET sans pubs", () => {
    const r = variantes([{ level: "ADSET", externalId: "g1", adsetId: null, depense: 5, impressions: 50, clics: 2, leads: 0 }], [ent("ADSET", "g1", null)], {
      depense: 5,
      impressions: 50,
      clics: 2,
      leads: 0,
    });
    expect(r).toHaveLength(1);
    expect(r[0].pubs).toEqual([]);
    expect(r[0].part).toBe(100);
  });
});
