import { describe, expect, it } from "vitest";
import {
  aujourdhuiQuebec, debutJourQuebec, decalerJour, finJourQuebec, instantQuebec, jourComptable, lundiDe, partiesQuebec,
} from "./fuseau-quebec";

const iso = (d: Date) => d.toISOString();

describe("aujourdhuiQuebec", () => {
  it("20 h 30 le 30 nov. à Québec (déjà le 1er déc. en UTC) → 2026-11-30", () => {
    expect(aujourdhuiQuebec(new Date("2026-12-01T01:30:00Z"))).toBe("2026-11-30");
  });
  it("23 h 30 un 31 du mois : hiver (HNE) et été (HAE)", () => {
    expect(aujourdhuiQuebec(new Date("2026-02-01T04:30:00Z"))).toBe("2026-01-31");
    expect(aujourdhuiQuebec(new Date("2026-08-01T03:30:00Z"))).toBe("2026-07-31");
  });
});

describe("jourComptable : midi UTC du jour de Québec", () => {
  it("rien → aujourd'hui à Québec, à midi UTC", () => {
    expect(iso(jourComptable())).toBe(`${aujourdhuiQuebec()}T12:00:00.000Z`);
  });
  it("« AAAA-MM-JJ » et minuit UTC = une date sans heure, gardée telle quelle", () => {
    expect(iso(jourComptable("2026-12-01"))).toBe("2026-12-01T12:00:00.000Z");
    expect(iso(jourComptable(new Date("2026-12-01T00:00:00Z")))).toBe("2026-12-01T12:00:00.000Z");
  });
  it("23 h 30 à Québec un 31 du mois reste du 31, hiver et été", () => {
    expect(iso(jourComptable(new Date("2026-02-01T04:30:00Z")))).toBe("2026-01-31T12:00:00.000Z");
    expect(iso(jourComptable(new Date("2026-08-01T03:30:00Z")))).toBe("2026-07-31T12:00:00.000Z");
    expect(iso(jourComptable(instantQuebec(2026, 12, 31, 23, 30)))).toBe("2026-12-31T12:00:00.000Z");
  });
  it("le 31 mars à 21 h reste en mars (donc au T1)", () => {
    expect(iso(jourComptable(new Date("2026-04-01T01:00:00Z")))).toBe("2026-03-31T12:00:00.000Z");
  });
  it("idempotent : une date déjà à midi UTC ne bouge pas", () => {
    const d = jourComptable(new Date("2026-11-30T12:00:00Z"));
    expect(iso(jourComptable(d))).toBe("2026-11-30T12:00:00.000Z");
  });
  it("changement d'heure : nuits du 8 mars et du 1er nov. 2026", () => {
    expect(iso(jourComptable(new Date("2026-03-09T03:30:00Z")))).toBe("2026-03-08T12:00:00.000Z"); // 23 h 30 HAE
    expect(iso(jourComptable(new Date("2026-11-02T04:30:00Z")))).toBe("2026-11-01T12:00:00.000Z"); // 23 h 30 HNE
    expect(iso(jourComptable(new Date("2026-11-01T03:30:00Z")))).toBe("2026-10-31T12:00:00.000Z"); // 23 h 30 HAE
  });
  it("une date invalide reste invalide (l'appelant la refuse)", () => {
    expect(Number.isNaN(jourComptable("2026-02-30").getTime())).toBe(true);
    expect(Number.isNaN(jourComptable("pas une date").getTime())).toBe(true);
  });
});

describe("bornes d'un jour de Québec (instants : pointage)", () => {
  it("hiver : minuit = 05 h UTC", () => {
    expect(iso(debutJourQuebec("2026-12-15"))).toBe("2026-12-15T05:00:00.000Z");
    expect(iso(finJourQuebec("2026-12-15"))).toBe("2026-12-16T05:00:00.000Z");
  });
  it("jour du passage à l'heure avancée (23 h) et du retour à l'heure normale (25 h)", () => {
    expect(iso(debutJourQuebec("2026-03-08"))).toBe("2026-03-08T05:00:00.000Z");
    expect(iso(finJourQuebec("2026-03-08"))).toBe("2026-03-09T04:00:00.000Z");
    expect(iso(debutJourQuebec("2026-11-01"))).toBe("2026-11-01T04:00:00.000Z");
    expect(iso(finJourQuebec("2026-11-01"))).toBe("2026-11-02T05:00:00.000Z");
  });
  it("décalage de jours et lundi de la semaine", () => {
    expect(decalerJour("2026-12-31", 1)).toBe("2027-01-01");
    expect(decalerJour("2026-03-01", -1)).toBe("2026-02-28");
    expect(lundiDe("2026-11-29")).toBe("2026-11-23"); // dimanche → lundi précédent
    expect(lundiDe("2026-11-30")).toBe("2026-11-30");
  });
  it("partiesQuebec reste cohérent avec les bornes", () => {
    expect(partiesQuebec(debutJourQuebec("2026-07-01"))).toMatchObject({ annee: 2026, mois: 7, jour: 1, heure: 0, minute: 0 });
  });
});
