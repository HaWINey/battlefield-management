import { describe, expect, it } from "vitest";
import { chronoPremierAppel, dansHeuresOuvrables, doitAlerterPremierAppel, doitAlerterVisite, etatVisite, traine } from "./regles";

// Décembre : Québec = UTC-5. 15:00Z = 10 h.
const D = (iso: string) => new Date(iso);
const nouveau = (cree: string, extra: Partial<Parameters<typeof chronoPremierAppel>[0]> = {}) =>
  ({ stage: "NOUVEAU" as const, createdAt: D(cree), premierAppelLe: null, source: "WEB", appels: 0, ...extra });

describe("chronomètre du premier appel (L4-08)", () => {
  it("compte en minutes ouvrables ; rouge dès 5 min", () => {
    expect(chronoPremierAppel(nouveau("2026-12-16T15:00:00Z"), D("2026-12-16T15:03:00Z"))).toEqual({ minutes: 3, enRetard: false, fige: false });
    expect(chronoPremierAppel(nouveau("2026-12-16T15:00:00Z"), D("2026-12-16T15:05:00Z"))).toMatchObject({ minutes: 5, enRetard: true });
  });
  it("lead arrivé à 19 h 58 : 5 min ouvrables le lendemain à 8 h 03, pas la nuit", () => {
    const l = nouveau("2026-12-17T00:58:00Z"); // 19 h 58
    expect(doitAlerterPremierAppel(l, D("2026-12-17T03:00:00Z"))).toBe(false); // 22 h
    expect(doitAlerterPremierAppel(l, D("2026-12-17T13:02:00Z"))).toBe(false); // 8 h 02 : 4 min
    expect(doitAlerterPremierAppel(l, D("2026-12-17T13:03:00Z"))).toBe(true); // 8 h 03
  });
  it("appelé : délai figé ; pas d'alerte", () => {
    const l = nouveau("2026-12-16T15:00:00Z", { premierAppelLe: D("2026-12-16T15:04:00Z") });
    expect(chronoPremierAppel(l, D("2026-12-16T18:00:00Z"))).toEqual({ minutes: 4, enRetard: false, fige: true });
    expect(doitAlerterPremierAppel(l, D("2026-12-16T18:00:00Z"))).toBe(false);
  });
  it("vieux lead sans date de premier appel mais déjà avancé ou déjà appelé : jamais « jamais appelé »", () => {
    const m = D("2026-12-16T16:00:00Z");
    expect(chronoPremierAppel(nouveau("2026-12-16T15:00:00Z", { stage: "APPEL_SANS_REPONSE" }), m)).toBeNull();
    expect(chronoPremierAppel(nouveau("2026-12-16T15:00:00Z", { appels: 1 }), m)).toBeNull();
    expect(doitAlerterPremierAppel(nouveau("2026-12-16T15:00:00Z", { stage: "CONTACTE" }), m)).toBe(false);
  });
  it("porte-à-porte exclu ; lead de plus de 24 h : plus d'alerte", () => {
    expect(chronoPremierAppel(nouveau("2026-12-16T15:00:00Z", { source: "PORTE_A_PORTE" }), D("2026-12-16T16:00:00Z"))).toBeNull();
    expect(doitAlerterPremierAppel(nouveau("2026-12-14T15:00:00Z"), D("2026-12-16T16:00:00Z"))).toBe(false);
  });
  it("heures ouvrables : 8 h – 20 h, heure de Québec", () => {
    expect(dansHeuresOuvrables(D("2026-12-16T15:00:00Z"))).toBe(true);
    expect(dansHeuresOuvrables(D("2026-12-16T02:00:00Z"))).toBe(false); // 21 h
  });
});

describe("visite → soumission envoyée (L4-09)", () => {
  const visite = (iso: string, statut = "COMPLETE") => ({ dateHeure: D(iso), dureeMin: 60, statut });
  const m = D("2026-12-16T15:00:00Z");
  it("compté depuis la fin de la visite ; client absent ignoré", () => {
    const e = { rdvs: [visite("2026-12-12T15:00:00Z"), visite("2026-12-15T15:00:00Z", "NO_SHOW")], rdvAt: null, envoyee: false };
    expect(etatVisite(e, m)).toMatchObject({ jours: 3, enRetard: true });
    expect(doitAlerterVisite(e, m)).toBe(true);
  });
  it("soumission envoyée, visite récente, trop vieille ou la nuit : pas d'alerte", () => {
    expect(doitAlerterVisite({ rdvs: [visite("2026-12-12T15:00:00Z")], rdvAt: null, envoyee: true }, m)).toBe(false);
    expect(doitAlerterVisite({ rdvs: [visite("2026-12-15T15:00:00Z")], rdvAt: null, envoyee: false }, m)).toBe(false);
    expect(doitAlerterVisite({ rdvs: [visite("2026-11-01T15:00:00Z")], rdvAt: null, envoyee: false }, m)).toBe(false);
    expect(doitAlerterVisite({ rdvs: [visite("2026-12-12T15:00:00Z")], rdvAt: null, envoyee: false }, D("2026-12-16T03:00:00Z"))).toBe(false);
  });
  it("délai réglé (seuil en jours) respecté", () => {
    expect(etatVisite({ rdvs: [visite("2026-12-12T15:00:00Z")], rdvAt: null, envoyee: false }, m, 5).enRetard).toBe(false);
  });
  it("« traîne » de Soumission à faire : depuis la visite quand elle est connue, sinon depuis l'étape", () => {
    const base = { stage: "SOUMISSION_A_FAIRE" as const, depuis: D("2026-12-15T15:00:00Z"), rdvAt: null, rappelLe: null };
    expect(traine({ ...base, finVisite: D("2026-12-12T16:00:00Z") }, m)).toBe("visite il y a 3 j");
    expect(traine(base, m)).toBeNull();
    expect(traine({ ...base, depuis: D("2026-12-12T15:00:00Z") }, m)).toBe("4 j dans l'étape");
  });
});
