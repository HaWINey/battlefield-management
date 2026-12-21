import { describe, expect, it } from "vitest";
import { duree, heures, montant, periodeQuebec, pourcent, prenomVille, sansAccents, tronquer } from "./aides";

/** Espaces insécables (fr-CA) → espace ordinaire, pour comparer. */
const n = (s: string) => s.replace(/[  ]/g, " ");

describe("aides des widgets", () => {
  it("montant : entier, cents, court", () => {
    expect(n(montant(1234))).toBe("1 234 $");
    expect(n(montant("12.5", { cents: true }))).toBe("12,50 $");
    expect(n(montant(12_345, { court: true }))).toBe("12,3 k$");
    expect(n(montant(2_500_000, { court: true }))).toBe("2,5 M$");
    expect(n(montant(null))).toBe("0 $");
    expect(n(montant(Number.NaN))).toBe("0 $");
  });

  it("durée et heures", () => {
    expect(n(duree(45))).toBe("45 min");
    expect(n(duree(120))).toBe("2 h");
    expect(n(duree(125))).toBe("2 h 05");
    expect(n(duree(-3))).toBe("0 min");
    expect(n(heures(7.5))).toBe("7,5 h");
  });

  it("période en heure de Québec : jour, semaine (lundi), mois", () => {
    // 2026-12-18 03:00 UTC = 2026-12-17 22:00 à Québec (jeudi).
    const m = new Date("2026-12-18T03:00:00Z");
    const j = periodeQuebec("jour", m);
    expect(j.jour).toBe("2026-12-17");
    expect(j.debut.toISOString()).toBe("2026-12-17T05:00:00.000Z");
    expect(j.fin.toISOString()).toBe("2026-12-18T05:00:00.000Z");
    const s = periodeQuebec("semaine", m);
    expect(s.debut.toISOString()).toBe("2026-12-14T05:00:00.000Z");
    expect(s.fin.toISOString()).toBe("2026-12-21T05:00:00.000Z");
    const mo = periodeQuebec("mois", m);
    expect(mo.debut.toISOString()).toBe("2026-12-01T05:00:00.000Z");
    expect(mo.fin.toISOString()).toBe("2027-01-01T05:00:00.000Z");
    expect(periodeQuebec("n'importe", m).libelle).toBe("Aujourd'hui");
  });

  it("tronquer, prénom + ville, sans accents, pourcent", () => {
    expect(tronquer("  abc   def  ", 40)).toBe("abc def");
    expect(tronquer("abcdefghij", 5)).toBe("abcd…");
    expect(prenomVille("Marie Tremblay", "Lévis")).toBe("Marie · Lévis");
    expect(prenomVille(null, null)).toBe("Client");
    expect(prenomVille("", "Québec")).toBe("Québec");
    expect(sansAccents("Été À Québec")).toBe("ete a quebec");
    expect(pourcent(1, 3)).toBe(33);
    expect(pourcent(1, 0)).toBe(0);
  });
});
