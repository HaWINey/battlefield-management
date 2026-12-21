import { describe, expect, it } from "vitest";
import { garantieChoisie, garantieDuBrouillon, garantieValide, libelleDureeGarantie, mentionGarantie } from "./soumission-garantie";

describe("garantie de soumission", () => {
  it("libellés de durée", () => {
    expect(libelleDureeGarantie(12)).toBe("1 an");
    expect(libelleDureeGarantie(24)).toBe("2 ans");
    expect(libelleDureeGarantie(18)).toBe("18 mois");
  });
  it("mention courte", () => expect(mentionGarantie({ active: true, dureeMois: 12 })).toBe("Garantie de 1 an sur la main-d'œuvre"));
  it("validation", () => {
    expect(garantieValide({ active: true, dureeMois: 0 })).toBeNull();
    expect(garantieValide({ active: true, dureeMois: 241 })).toBeNull();
    expect(garantieValide({ dureeMois: 12 })).toBeNull();
    expect(garantieValide({ active: false })).toEqual({ active: false, dureeMois: 24, texte: null });
  });
  it("brouillon : garantie prioritaire, sinon garantie2ans = 24 mois", () => {
    expect(garantieDuBrouillon({ garantie2ans: true })).toEqual({ active: true, dureeMois: 24, texte: null });
    expect(garantieDuBrouillon({ garantie2ans: true, garantie: { active: true, dureeMois: 12 } })?.dureeMois).toBe(12);
    expect(garantieDuBrouillon({ garantie2ans: false })).toBeNull();
  });
  it("choix : explicite > booléen > défaut de l'entreprise > rien", () => {
    expect(garantieChoisie({ garantie: { active: true, dureeMois: 12 }, garantie2ans: true, defautMois: 36 })?.dureeMois).toBe(12);
    expect(garantieChoisie({ garantie2ans: true, defautMois: 36 })?.dureeMois).toBe(24);
    expect(garantieChoisie({ defautMois: 36, defautTexte: "Trois ans." })).toEqual({ active: true, dureeMois: 36, texte: "Trois ans." });
    expect(garantieChoisie({ defautMois: 0 })?.active).toBe(false);
    expect(garantieChoisie({})).toBeNull();
  });
});
