import { describe, expect, it } from "vitest";
import { decouper, lireOptions, periodeComparee, ymd } from "./rapports-detail";

const maintenant = new Date(2026, 10, 23, 10, 0);

describe("rapports détaillés : options", () => {
  it("cette année s'arrête à aujourd'hui", () => {
    const o = lireOptions({}, {}, maintenant);
    expect(o.periode).toBe("annee");
    expect(ymd(o.de)).toBe("2026-01-01");
    expect(ymd(o.a)).toBe("2026-11-23");
  });
  it("accepte les anciens paramètres from / to", () => {
    const o = lireOptions({ from: "2026-04-01", to: "2026-06-30" }, {}, maintenant);
    expect(o.periode).toBe("perso");
    expect(ymd(o.de)).toBe("2026-04-01");
    expect(ymd(o.a)).toBe("2026-06-30");
  });
  it("ignore une comparaison inconnue", () => {
    expect(lireOptions({ comparer: "x" }, {}, maintenant).comparer).toBe("aucune");
  });
});

describe("rapports détaillés : comparaison", () => {
  it("année précédente = mêmes dates un an plus tôt", () => {
    const c = periodeComparee(new Date(2026, 0, 1), new Date(2026, 10, 23, 23, 59), "annee")!;
    expect(ymd(c.de)).toBe("2025-01-01");
    expect(ymd(c.a)).toBe("2025-11-23");
  });
  it("période précédente d'un trimestre complet", () => {
    const c = periodeComparee(new Date(2026, 6, 1), new Date(2026, 8, 30, 23, 59), "precedente")!;
    expect(ymd(c.de)).toBe("2026-04-01");
    expect(ymd(c.a)).toBe("2026-06-30");
  });
  it("période précédente d'un mois (février → janvier, jour borné)", () => {
    const c = periodeComparee(new Date(2026, 2, 1), new Date(2026, 2, 31, 23, 59), "precedente")!;
    expect(ymd(c.de)).toBe("2026-02-01");
    expect(ymd(c.a)).toBe("2026-02-28");
  });
});

describe("rapports détaillés : colonnes", () => {
  it("par mois, bornées à la période", () => {
    const t = decouper(new Date(2026, 0, 15), new Date(2026, 2, 10, 23, 59), "mois");
    expect(t.map((x) => x.label)).toEqual(["janv. 26", "févr. 26", "mars 26"]);
    expect(ymd(t[0].de)).toBe("2026-01-15");
    expect(ymd(t[2].a)).toBe("2026-03-10");
  });
  it("par trimestre", () => {
    expect(decouper(new Date(2026, 0, 1), new Date(2026, 10, 23), "trimestre").map((x) => x.label)).toEqual(["T1 2026", "T2 2026", "T3 2026", "T4 2026"]);
  });
});
