import { describe, expect, it } from "vitest";
import { validerDepense } from "./depenses";

const AUJ = "2026-12-17";

describe("L7-08 — validation d'une dépense saisie à la main", () => {
  it("source connue, montant à la française, mois seul → 1er du mois", () => {
    const r = validerDepense({ source: "Porte-à-porte", montant: "100,50 $", date: "2026-12", note: "  Pancartes " }, AUJ);
    expect(r).toEqual({ ok: true, depense: { source: "Porte-à-porte", montant: 100.5, date: "2026-12-01", note: "Pancartes" } });
  });
  it("« Autre : … » exige une précision", () => {
    expect(validerDepense({ source: "Autre : Salon de l'habitation", montant: 250, date: AUJ }, AUJ).ok).toBe(true);
    expect(validerDepense({ source: "Autre :", montant: 250, date: AUJ }, AUJ).ok).toBe(false);
  });
  it("refus : source inconnue ou vide, montant nul, date future ou invalide", () => {
    expect(validerDepense({ source: "Inventée", montant: 10, date: AUJ }, AUJ).ok).toBe(false);
    expect(validerDepense({ source: "", montant: 10, date: AUJ }, AUJ).ok).toBe(false);
    expect(validerDepense({ source: "Référence", montant: 0, date: AUJ }, AUJ).ok).toBe(false);
    expect(validerDepense({ source: "Référence", montant: 10, date: "2026-12-18" }, AUJ).ok).toBe(false);
    expect(validerDepense({ source: "Référence", montant: 10, date: "2026-02-30" }, AUJ).ok).toBe(false);
  });
});
