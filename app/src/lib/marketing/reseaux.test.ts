import { describe, expect, it } from "vitest";
import { compterPublications, joursPourReseau, leadsMeta, resumerCanal, resumerSerie } from "./reseaux";

const jours = (n: number, val: (i: number) => number | string) =>
  Array.from({ length: n }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, "0")}`, total: val(i) }));

describe("joursPourReseau", () => {
  it("compare quand l'historique couvre deux périodes", () => {
    expect(joursPourReseau("facebook", 30)).toEqual({ demande: 60, effectif: 30, comparable: true, borne: false });
  });
  it("borne à l'historique du réseau, sans comparaison", () => {
    expect(joursPourReseau("instagram", 90)).toEqual({ demande: 30, effectif: 30, comparable: false, borne: true });
    expect(joursPourReseau("facebook", 365)).toEqual({ demande: 90, effectif: 90, comparable: false, borne: true });
  });
  it("TikTok = état du compte", () => {
    expect(joursPourReseau("tiktok", 30).effectif).toBe(0);
  });
  it("réseau inconnu : 90 jours max", () => {
    expect(joursPourReseau("x", 365).effectif).toBe(90);
  });
});

describe("resumerSerie", () => {
  it("cumule la période courante et la précédente", () => {
    const r = resumerSerie({ label: "Page Impressions", data: jours(14, (i) => (i < 7 ? 1 : 2)) }, 7, true);
    expect(r).toMatchObject({ nom: "Impressions", valeur: 14, precedent: 7, principal: true });
    expect(r.points).toHaveLength(7);
  });
  it("moyenne pour un taux", () => {
    const r = resumerSerie({ label: "Engagement", data: jours(4, (i) => [0.1, 0.3, 0.2, 0.4][i]) }, 2, true);
    expect(r.taux).toBe(true);
    expect(r.valeur).toBeCloseTo(0.3);
    expect(r.precedent).toBeCloseTo(0.2);
  });
  it("valeur globale (un seul point) sans comparaison, chaînes converties", () => {
    const r = resumerSerie({ label: "Followers", data: [{ date: "2026-11-05", total: "4" }] }, 0, false);
    expect(r).toMatchObject({ nom: "Abonnés", valeur: 4, precedent: null, points: [] });
  });
  it("non comparable : toute la série = période courante", () => {
    const r = resumerSerie({ label: "Reach", data: jours(29, () => 1) }, 30, false);
    expect(r.valeur).toBe(29);
    expect(r.precedent).toBeNull();
  });
  it("série vide → null ; libellé inconnu conservé ; valeurs invalides = 0", () => {
    expect(resumerSerie({ label: "Reach", data: [] }, 7, true).valeur).toBeNull();
    const r = resumerSerie({ label: "Nouveau truc", data: jours(2, (i) => (i ? "abc" : 3)) }, 1, true);
    expect(r).toMatchObject({ nom: "Nouveau truc", valeur: 0, precedent: 3 });
  });
});

describe("resumerCanal", () => {
  it("met l'indicateur principal en premier et ignore les déchets", () => {
    const r = resumerCanal(
      [{ label: "Media views", data: [] }, { label: "Page Impressions", data: [] }, null as never],
      7,
      true,
    );
    expect(r.map((i) => i.cle)).toEqual(["Page Impressions", "Media views"]);
    expect(resumerCanal({} as never, 7, true)).toEqual([]);
  });
});

describe("compterPublications", () => {
  it("compte publiées / planifiées / échecs", () => {
    expect(compterPublications([{ state: "PUBLISHED" }, { state: "QUEUE" }, { state: "ERROR" }, { state: "PUBLISHED" }, { state: "DRAFT" }])).toEqual({
      publiees: 2,
      planifiees: 1,
      echecs: 1,
    });
  });
});


describe("leadsMeta", () => {
  it("prend le plus grand type de lead reconnu, sans additionner les doublons", () => {
    expect(
      leadsMeta([
        { action_type: "lead", value: "3" },
        { action_type: "onsite_conversion.lead_grouped", value: "3" },
        { action_type: "link_click", value: "40" },
      ]),
    ).toBe(3);
    expect(leadsMeta([{ action_type: "offsite_conversion.fb_pixel_lead", value: 5 }])).toBe(5);
    expect(leadsMeta(undefined)).toBe(0);
  });
});
