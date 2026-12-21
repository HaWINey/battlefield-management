import { describe, expect, it } from "vitest";
import { etapeApresFusion, metaApresFusion } from "./fusion";

const sansMeta = { metaLeadId: null, qualificationData: null, metaAdId: null };

describe("fusion de leads (L2A-03) : étape", () => {
  it("la plus avancée des deux", () => {
    expect(etapeApresFusion("NOUVEAU", "RDV_BOOKE")).toBe("RDV_BOOKE");
    expect(etapeApresFusion("SOUMISSION", "CONTACTE")).toBe("SOUMISSION");
  });
  it("jamais Perdu si l'autre fiche est vivante", () => {
    expect(etapeApresFusion("PERDU", "CONTACTE")).toBe("CONTACTE");
    expect(etapeApresFusion("RDV_BOOKE", "PERDU")).toBe("RDV_BOOKE");
    expect(etapeApresFusion("PERDU", "PERDU")).toBe("PERDU");
  });
});

describe("fusion de leads (L2A-03) : pub Meta d'origine", () => {
  it("la gardée n'a pas de pub : celle de l'absorbée, en bloc, et son leadgen (absorbée vidée d'abord)", () => {
    const r = metaApresFusion(sansMeta, { metaLeadId: "111", qualificationData: null, metaAdId: "ad1", metaAdName: "Cuisine", metaCampaignId: "c1" });
    expect(r.viderAbsorbee).toBe(true);
    expect(r.data).toMatchObject({ metaLeadId: "111", metaAdId: "ad1", metaAdName: "Cuisine", metaCampaignId: "c1", metaFormId: null });
  });
  it("les deux ont un leadgen : la gardée garde le sien, l'autre va dans meta_leadgen_ids_fusionnes", () => {
    const r = metaApresFusion(
      { metaLeadId: "999", qualificationData: { prenom: "Julie", meta_leadgen_ids_fusionnes: ["888"] }, metaAdId: "adG" },
      { metaLeadId: "111", qualificationData: { meta_leadgen_ids_fusionnes: ["777"] }, metaAdId: "adA" },
    );
    expect(r.viderAbsorbee).toBe(true);
    expect(r.data.metaLeadId).toBeUndefined();
    expect(r.data.metaAdId).toBeUndefined();
    expect(r.data.qualificationData).toEqual({ prenom: "Julie", meta_leadgen_ids_fusionnes: ["888", "777", "111"] });
  });
  it("aucune pub d'un côté ni de l'autre : rien ne change", () => {
    expect(metaApresFusion({ ...sansMeta, qualificationData: { prenom: "Jean" } }, sansMeta)).toEqual({ data: {}, viderAbsorbee: false });
  });
  it("demande structurée vide sur la gardée : celle de l'absorbée", () => {
    expect(metaApresFusion({ ...sansMeta, qualificationData: {} }, { ...sansMeta, qualificationData: { prenom: "Jean" } }).data).toEqual({ qualificationData: { prenom: "Jean" } });
  });
});
