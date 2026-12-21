import { describe, it, expect } from "vitest";
import { dansHeuresSilence, finHeuresSilence, heureQuebec } from "@/lib/heures-silence";

// Repères : juillet = HAE (UTC−4), janvier = HNE (UTC−5).
describe("heures de silence — heure de Québec, pas UTC", () => {
  it("17 h à Québec (21 h UTC) n'est PAS silencieux (ancien défaut)", () => {
    const t = new Date("2026-07-08T21:30:00Z");
    expect(heureQuebec(t)).toBe(17);
    expect(dansHeuresSilence(t, "21-09")).toBe(false);
  });
  it("22 h et 3 h à Québec sont silencieux ; 9 h et 20 h ne le sont pas", () => {
    expect(dansHeuresSilence(new Date("2026-07-09T02:00:00Z"), "21-09")).toBe(true); // 22 h
    expect(dansHeuresSilence(new Date("2026-07-09T07:00:00Z"), "21-09")).toBe(true); // 3 h
    expect(dansHeuresSilence(new Date("2026-07-09T13:00:00Z"), "21-09")).toBe(false); // 9 h
    expect(dansHeuresSilence(new Date("2026-07-09T00:59:00Z"), "21-09")).toBe(false); // 20 h 59
  });
  it("hiver (HNE) : 21 h à Québec = 02:00 UTC", () => {
    expect(dansHeuresSilence(new Date("2026-01-15T02:00:00Z"), "21-09")).toBe(true);
    expect(dansHeuresSilence(new Date("2026-01-15T01:59:00Z"), "21-09")).toBe(false);
  });
  it("plage diurne et spec invalide", () => {
    expect(dansHeuresSilence(new Date("2026-07-08T16:00:00Z"), "12-13")).toBe(true); // 12 h
    expect(dansHeuresSilence(new Date("2026-07-08T16:00:00Z"), undefined)).toBe(false);
    expect(dansHeuresSilence(new Date("2026-07-08T16:00:00Z"), "abc")).toBe(false);
  });
  it("fin de plage : le soir → lendemain 9 h Québec", () => {
    expect(finHeuresSilence(new Date("2026-07-09T02:00:00Z"), "21-09").toISOString()).toBe("2026-07-09T13:00:00.000Z");
  });
  it("fin de plage : la nuit (3 h) → même jour 9 h Québec", () => {
    expect(finHeuresSilence(new Date("2026-07-09T07:00:00Z"), "21-09").toISOString()).toBe("2026-07-09T13:00:00.000Z");
  });
  it("fin de plage en hiver = 14:00 UTC ; spec absente = 9 h", () => {
    expect(finHeuresSilence(new Date("2026-01-15T03:00:00Z"), "21-09").toISOString()).toBe("2026-01-15T14:00:00.000Z");
    expect(finHeuresSilence(new Date("2026-01-15T03:00:00Z"), undefined).toISOString()).toBe("2026-01-15T14:00:00.000Z");
  });
  it("changement d'heure (nuit du 1er novembre 2026) : 9 h HNE", () => {
    // 31 oct. 22 h HAE = 1er nov. 02:00 UTC → fin le 1er nov. à 9 h HNE = 14:00 UTC
    expect(finHeuresSilence(new Date("2026-11-01T02:00:00Z"), "21-09").toISOString()).toBe("2026-11-01T14:00:00.000Z");
  });
  it("fin de mois : 31 janvier 23 h → 1er février 9 h", () => {
    expect(finHeuresSilence(new Date("2026-02-01T04:00:00Z"), "21-09").toISOString()).toBe("2026-02-01T14:00:00.000Z");
  });
});

import { jourQuebecA } from "@/lib/heures-silence";
describe("jourQuebecA — dans N jours à H h, heure de Québec", () => {
  it("été : +2 jours à 10 h = 14:00 UTC", () => {
    expect(jourQuebecA(new Date("2026-07-08T18:00:00Z"), 2, 10).toISOString()).toBe("2026-07-10T14:00:00.000Z");
  });
  it("23 h à Québec (03:00 UTC du lendemain) : la date de Québec fait foi", () => {
    expect(jourQuebecA(new Date("2026-07-09T03:00:00Z"), 1, 10).toISOString()).toBe("2026-07-09T14:00:00.000Z");
  });
  it("traverse le changement d'heure : 30 oct. + 7 j = 6 nov. 10 h HNE = 15:00 UTC", () => {
    expect(jourQuebecA(new Date("2026-10-30T22:34:00Z"), 7, 10).toISOString()).toBe("2026-11-06T15:00:00.000Z");
  });
});

import { prochainEnvoiPermis, textoPermisMaintenant } from "@/lib/heures-silence";
// L2A-39 — rien après 20 h, partout : la plage 20 h – 8 h (heure de Québec) s'applique toujours ; QUIET_HOURS l'élargit.
describe("textoPermisMaintenant / prochainEnvoiPermis — rien après 20 h", () => {
  it("20 h 05 n'est jamais permis, même avec « 21-09 » ou sans réglage", () => {
    const h2005 = new Date("2026-07-09T00:05:00Z"); // 20 h 05 HAE
    expect(textoPermisMaintenant(h2005, "21-09")).toBe(false);
    expect(textoPermisMaintenant(h2005, undefined)).toBe(false);
    expect(textoPermisMaintenant(h2005, "abc")).toBe(false);
  });
  it("hiver (HNE) : 19 h 59 permis, 20 h non ; 7 h 59 non, 8 h oui sans réglage", () => {
    expect(textoPermisMaintenant(new Date("2026-01-15T00:59:00Z"), undefined)).toBe(true); // 19 h 59
    expect(textoPermisMaintenant(new Date("2026-01-15T01:00:00Z"), undefined)).toBe(false); // 20 h
    expect(textoPermisMaintenant(new Date("2026-01-15T12:59:00Z"), undefined)).toBe(false); // 7 h 59
    expect(textoPermisMaintenant(new Date("2026-01-15T13:00:00Z"), undefined)).toBe(true); // 8 h
  });
  it("le réglage élargit le silence (« 21-09 » : 8 h 30 non permis)", () => {
    expect(textoPermisMaintenant(new Date("2026-07-09T12:30:00Z"), "21-09")).toBe(false);
    expect(textoPermisMaintenant(new Date("2026-07-09T13:00:00Z"), "21-09")).toBe(true);
  });
  it("prochain envoi : lendemain 9 h avec « 21-09 », 8 h sans réglage ; tout de suite si permis", () => {
    expect(prochainEnvoiPermis(new Date("2026-07-09T00:30:00Z"), "21-09").toISOString()).toBe("2026-07-09T13:00:00.000Z"); // 20 h 30 → 9 h
    expect(prochainEnvoiPermis(new Date("2026-07-09T00:30:00Z"), undefined).toISOString()).toBe("2026-07-09T12:00:00.000Z"); // 20 h 30 → 8 h
    const midi = new Date("2026-07-08T16:00:00Z");
    expect(prochainEnvoiPermis(midi, "21-09")).toBe(midi);
  });
});
