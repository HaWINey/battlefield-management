import { describe, expect, it } from "vitest";
import { lireCadencesTexte, valides } from "./cadences";
import { titreFilet } from "./filet-suivi";
import { estTacheSuivi } from "./tache-suivi";

describe("phase 4 des relances : délais réglables", () => {
  it("valeurs de départ 2/4/7 et 2/5/10, filet actif", () => {
    const c = lireCadencesTexte(null);
    expect(c.lead).toEqual([2, 4, 7]);
    expect(c.soumission).toEqual([2, 5, 10]);
    expect(c.filet).toBe(true);
  });
  it("trois entiers croissants de 1 à 60 seulement", () => {
    expect(valides([1, 3, 6])).toBe(true);
    expect(valides([3, 3, 6])).toBe(false);
    expect(valides([0, 3, 6])).toBe(false);
    expect(valides([1, 3, 61])).toBe(false);
    expect(valides([1.5, 3, 6])).toBe(false);
    expect(valides([1, 3])).toBe(false);
  });
  it("réglage invalide = valeurs de départ ; filet coupé seulement si false", () => {
    const c = lireCadencesTexte(JSON.stringify({ lead: [5, 4, 3], soumission: [3, 6, 12], filet: false }));
    expect(c.lead).toEqual([2, 4, 7]);
    expect(c.soumission).toEqual([3, 6, 12]);
    expect(c.filet).toBe(false);
    expect(lireCadencesTexte("pas du json").filet).toBe(true);
  });
});

describe("filet de suivi : titres", () => {
  it("chaque titre compte comme tâche de suivi (une seule par lead, phase 3)", () => {
    for (const s of ["NOUVEAU", "CONTACTE", "APPEL_SANS_REPONSE", "A_RELANCER", "RDV_BOOKE", "SOUMISSION_A_FAIRE", "PROPOSITION_3D",
      "CORRECTION_SOUMISSION", "SOUMISSION", "EN_ATTENTE", "PAS_SUR", "PLUS_TARD"] as const) {
      const t = titreFilet(s, "Julie Tremblay");
      expect(t).toContain("Julie Tremblay");
      expect(estTacheSuivi({ titre: t })).toBe(true);
    }
  });
});
