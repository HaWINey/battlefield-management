import { describe, expect, it } from "vitest";
import { apresEchec, apresReussite, estCoupureVoulue, lireEtatSynchro, retardSynchro } from "./etat-synchro";

const T0 = new Date("2026-12-16T12:00:00.000Z");
const plus = (h: number) => new Date(T0.getTime() + h * 3600_000);

describe("état de la synchro des pubs (L2A-40)", () => {
  it("un échec ajoute 1 au compteur, une réussite le remet à zéro", () => {
    const e0 = lireEtatSynchro(null);
    const e1 = apresEchec(e0, "API 500", T0);
    expect(e1).toMatchObject({ echecs: 1, premierEchec: T0.toISOString(), dernierMessage: "API 500" });
    const e2 = apresEchec(e1, "fetch failed", plus(3));
    expect(e2).toMatchObject({ echecs: 2, premierEchec: T0.toISOString(), dernierMessage: "fetch failed" });
    expect(apresReussite(e2, plus(6))).toEqual({ echecs: 0, derniereReussite: plus(6).toISOString(), premierEchec: null, dernierMessage: null });
  });
  it("en retard : 2 échecs de suite, ou un échec et plus de 12 h sans réussite", () => {
    const ok = apresReussite(lireEtatSynchro(null), T0);
    expect(retardSynchro(ok, plus(20))).toBeNull(); // aucun échec : pas de retard signalé
    const un = apresEchec(ok, "x", plus(3));
    expect(retardSynchro(un, plus(3))).toBeNull();
    expect(retardSynchro(un, plus(13))).toEqual({ depuis: T0.toISOString() });
    expect(retardSynchro(apresEchec(un, "y", plus(6)), plus(6))).toEqual({ depuis: T0.toISOString() });
  });
  it("valeur illisible → état vide ; coupure voulue reconnue", () => {
    expect(lireEtatSynchro("{pas du json")).toEqual({ echecs: 0, derniereReussite: null, premierEchec: null, dernierMessage: null });
    expect(estCoupureVoulue("Synchro Meta Ads coupée (META_INSIGHTS_ENABLED=false).")).toBe(true);
    expect(estCoupureVoulue("Meta non connecté")).toBe(false);
  });
});
