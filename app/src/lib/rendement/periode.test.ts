import { describe, expect, it } from "vitest";
import { debutPeriode } from "@/lib/marketing/performance-pubs";
import { dans, lirePeriodeRendement, periodeDesInstants, periodeGlissante, periodePrecedente, semaine } from "./periode";

describe("périodes de Rendement (L7-01)", () => {
  it("jours de Québec : début à 0 h, fin exclue à minuit du lendemain", () => {
    // 21 nov. 2026, 2 h UTC = 20 nov., 21 h à Québec : « aujourd'hui » est le 20.
    const p = periodeGlissante(7, new Date("2026-11-21T02:00:00Z"));
    expect(p.jourDebut).toBe("2026-11-14");
    expect(p.jourFin).toBe("2026-11-20");
    expect(p.debut.toISOString()).toBe("2026-11-14T05:00:00.000Z");
    expect(p.fin.toISOString()).toBe("2026-11-21T05:00:00.000Z");
  });

  it("même début que le calcul unique du coût par lead", () => {
    const m = new Date("2026-11-21T15:00:00Z");
    for (const j of [7, 30, 90, 365]) expect(periodeGlissante(j, m).debut).toEqual(debutPeriode(j, m));
  });

  it("à cheval sur le changement d'heure (retour à l'heure normale le 1er nov.)", () => {
    const p = periodeGlissante(7, new Date("2026-11-03T15:00:00Z"));
    expect(p.debut.toISOString()).toBe("2026-10-28T04:00:00.000Z"); // 0 h HAE
    expect(p.fin.toISOString()).toBe("2026-11-04T05:00:00.000Z"); // 0 h HNE
  });

  it("période précédente : même longueur, juste avant", () => {
    const p = periodeGlissante(30, new Date("2026-12-16T15:00:00Z"));
    const prec = periodePrecedente(p);
    expect(prec.fin).toEqual(p.debut);
    expect(prec.jours).toBe(30);
    expect(prec.jourFin).toBe("2026-11-16");
  });

  it("semaine : lundi 0 h → lundi suivant 0 h, la précédente complète par défaut", () => {
    const s = semaine(new Date("2026-12-16T15:00:00Z")); // mercredi
    expect(s.jourDebut).toBe("2026-12-07");
    expect(s.debut.toISOString()).toBe("2026-12-07T05:00:00.000Z");
    expect(s.fin.toISOString()).toBe("2026-12-14T05:00:00.000Z");
    expect(semaine(new Date("2026-12-16T15:00:00Z"), 0).jourDebut).toBe("2026-12-14");
  });

  it("choix de l'URL", () => {
    expect(lirePeriodeRendement("12m")).toBe(365);
    expect(lirePeriodeRendement("90")).toBe(90);
    expect(lirePeriodeRendement("abc")).toBe(30);
    expect(lirePeriodeRendement(undefined)).toBe(30);
  });

  it("dans : fin exclue", () => {
    const p = periodeGlissante(1, new Date("2026-12-16T15:00:00Z"));
    expect(dans(p.debut, p)).toBe(true);
    expect(dans(p.fin, p)).toBe(false);
    expect(dans(null, p)).toBe(false);
  });
});

describe("periodeDesInstants (coutParEtape, passe 15)", () => {
  it("garde les bornes et donne les jours de Québec inclus", () => {
    const debut = new Date("2026-11-14T05:00:00Z"); // 14 nov., 0 h à Québec
    const fin = new Date("2026-11-21T02:00:00Z"); // 20 nov., 21 h à Québec
    const p = periodeDesInstants(debut, fin);
    expect(p).toMatchObject({ jourDebut: "2026-11-14", jourFin: "2026-11-20", jours: 7 });
    expect(p.debut).toBe(debut);
    expect(p.fin).toBe(fin);
  });
  it("même résultat que periodeGlissante quand on lui donne ses bornes", () => {
    const g = periodeGlissante(30, new Date("2026-12-18T15:00:00Z"));
    expect(periodeDesInstants(g.debut, g.fin)).toEqual(g);
  });
});
