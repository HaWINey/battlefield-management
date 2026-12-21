import { describe, expect, it } from "vitest";
import { ONGLETS_ENTREPRISE, ongletActif } from "./onglets";
import { filtreAnnoncesActives } from "./annonces";

describe("console — registre des onglets de la fiche entreprise", () => {
  it("clés uniques, Général d'abord, emplacements à venir pour les autres chantiers", () => {
    const cles = ONGLETS_ENTREPRISE.map((o) => o.cle);
    expect(new Set(cles).size).toBe(cles.length);
    expect(cles[0]).toBe("general");
    for (const c of ["utilisateurs", "journal", "modules", "quotas", "marque"]) expect(cles).toContain(c);
  });
  it("onglet inconnu → Général", () => {
    expect(ongletActif("xyz").cle).toBe("general");
    expect(ongletActif("journal").cle).toBe("journal");
  });
});

describe("annonces — filtre", () => {
  it("toutes les entreprises OU l'organisation active, actives et dans leur période", () => {
    const m = new Date("2026-11-17T12:00:00Z");
    expect(filtreAnnoncesActives("org_b", m)).toEqual({
      active: true,
      debutLe: { lte: m },
      AND: [{ OR: [{ finLe: null }, { finLe: { gt: m } }] }, { OR: [{ orgCibleId: null }, { orgCibleId: "org_b" }] }],
    });
  });
});
