import { describe, expect, it } from "vitest";
import { atteintes, calculerLignes, debutPeriode, jourCivil, lirePeriodePubs, periodePubs } from "./performance-pubs";

describe("performance-pubs", () => {
  it("étape atteinte : actuelle, déjà passée (événements) ou RDV fixé", () => {
    expect(atteintes("NOUVEAU", null, [])).toEqual({ rdv: false, soumission: false, gagne: false });
    expect(atteintes("CONTACTE", new Date(), [])).toEqual({ rdv: true, soumission: false, gagne: false });
    expect(atteintes("PERDU", null, ["Lead", "Soumission"])).toEqual({ rdv: true, soumission: true, gagne: false });
    expect(atteintes("FINI", null, [])).toEqual({ rdv: true, soumission: true, gagne: true });
  });
  it("coût par étape par pub, leads sans pub regroupés", () => {
    const noms = new Map([["ad1", { nom: "3 cuisines" }], ["c1", { nom: "Leads Cuisine" }]]);
    const lignes = calculerLignes(
      [
        { adId: "ad1", campaignId: "c1", adsetId: null, depense: 60, impressions: 1000, clics: 20, leadsMeta: 3 },
        { adId: "ad1", campaignId: "c1", adsetId: null, depense: 40, impressions: 500, clics: 10, leadsMeta: 1 },
      ],
      [
        { metaAdId: "ad1", metaAdName: null, metaCampaignName: null, stage: "RDV_BOOKE", rdvAt: null, evenements: [] },
        { metaAdId: "ad1", metaAdName: null, metaCampaignName: null, stage: "GAGNE", rdvAt: null, evenements: [] },
        { metaAdId: "ad1", metaAdName: null, metaCampaignName: null, stage: "NOUVEAU", rdvAt: null, evenements: [] },
        { metaAdId: "ad1", metaAdName: null, metaCampaignName: null, stage: "PERDU", rdvAt: null, evenements: [] },
        { metaAdId: null, metaAdName: null, metaCampaignName: null, stage: "NOUVEAU", rdvAt: null, evenements: [] },
      ],
      noms,
    );
    const a = lignes[0];
    expect(a).toMatchObject({ adId: "ad1", pub: "3 cuisines", campagne: "Leads Cuisine", depense: 100, leadsMeta: 4, leads: 4, rdv: 2, soumissions: 1, gagnes: 1, perdus: 1 });
    expect(a).toMatchObject({ coutParLead: 25, coutParRdv: 50, coutParSoumission: 100, coutParContrat: 100, tauxLeadRdv: 50 });
    expect(lignes[1]).toMatchObject({ adId: "", leads: 1, depense: 0, coutParLead: 0 });
  });
  it("période : 7 jours = aujourd'hui + 6 jours avant ; valeurs permises", () => {
    expect(debutPeriode(7, new Date("2026-11-21T15:00:00Z")).toISOString().slice(0, 10)).toBe("2026-11-15");
    expect(lirePeriodePubs("90")).toBe(90);
    expect(lirePeriodePubs("12")).toBe(30);
  });
  it("bord de journée : un lead de 23 h 30 (heure de Québec) compte pour SON jour de Québec, pas celui de UTC (L7-03)", () => {
    // Période de 7 jours finissant le samedi 21 novembre 2026 : du 15 novembre 0 h au 22 novembre 0 h, heure de Québec (UTC−5).
    const p = periodePubs(7, new Date("2026-11-21T15:00:00Z"));
    expect(p.debut.toISOString()).toBe("2026-11-15T05:00:00.000Z");
    expect(p.fin.toISOString()).toBe("2026-11-22T05:00:00.000Z");
    const dans = (d: Date) => d >= p.debut && d < p.fin;
    // 14 novembre 23 h 30 à Québec = 15 novembre 4 h 30 UTC : hors période (minuit UTC l'aurait compté).
    const veille = new Date("2026-11-15T04:30:00Z");
    expect(dans(veille)).toBe(false);
    expect(jourCivil(veille).toISOString().slice(0, 10)).toBe("2026-11-14");
    // 21 novembre 23 h 30 à Québec = 22 novembre 4 h 30 UTC : dernier jour de la période, compté.
    const dernier = new Date("2026-11-22T04:30:00Z");
    expect(dans(dernier)).toBe(true);
    expect(jourCivil(dernier).toISOString().slice(0, 10)).toBe("2026-11-21");
    // La dépense (colonne @db.Date) se lit sur [15 nov., 22 nov.[ : même découpage.
    expect(jourCivil(p.debut).toISOString().slice(0, 10)).toBe("2026-11-15");
    expect(jourCivil(p.fin).toISOString().slice(0, 10)).toBe("2026-11-22");
  });
});
