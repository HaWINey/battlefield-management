import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { affichagePrixEffectif, lireAffichagePrix, prixOptionAffiche } from "./soumission-affichage-prix";
import { PrixOption } from "@/components/soumission/prix-option";

/** Espaces insécables d'Intl ramenées à une espace simple pour comparer. */
const plat = (s: string) => s.replace(/[  ]/g, " ");
const rendu = (mode: Parameters<typeof prixOptionAffiche>[1]) =>
  plat(renderToStaticMarkup(createElement(PrixOption, { ht: 7900, mode })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

describe("prix d'une option sur la page de signature (7 900 $ avant taxes = 9 083,03 $ taxes incluses)", () => {
  it("AVANT_TAXES", () => {
    const p = prixOptionAffiche(7900, "AVANT_TAXES");
    expect([plat(p.principal), p.mention, p.secondaire]).toEqual(["7 900,00 $", "avant taxes", null]);
    expect(rendu("AVANT_TAXES")).toBe("7 900,00 $ avant taxes");
  });
  it("TAXES_INCLUSES (comportement d'avant)", () => {
    const p = prixOptionAffiche(7900, "TAXES_INCLUSES");
    expect([plat(p.principal), p.mention, p.secondaire]).toEqual(["9 083,03 $", "taxes incl.", null]);
    expect(rendu("TAXES_INCLUSES")).toBe("9 083,03 $ taxes incl.");
  });
  it("LES_DEUX : avant taxes en gros, taxes incluses en petit dessous", () => {
    const p = prixOptionAffiche(7900, "LES_DEUX");
    expect(plat(p.principal)).toBe("7 900,00 $");
    expect(plat(p.secondaire ?? "")).toBe("9 083,03 $ taxes incluses");
    expect(rendu("LES_DEUX")).toBe("7 900,00 $ avant taxes 9 083,03 $ taxes incluses");
  });
  it("taxes arrondies au cent chacune (TPS 5 %, TVQ 9,975 %)", () => {
    // 7 900 × 5 % = 395,00 ; × 9,975 % = 788,025 → 788,03.
    expect(plat(prixOptionAffiche(7900, "TAXES_INCLUSES").principal)).toBe("9 083,03 $");
    expect(plat(prixOptionAffiche(1234.56, "TAXES_INCLUSES").principal)).toBe("1 419,44 $");
  });
  it("mode en vigueur : la soumission d'abord, puis l'entreprise, puis LES_DEUX", () => {
    expect(affichagePrixEffectif("AVANT_TAXES", "TAXES_INCLUSES")).toBe("AVANT_TAXES");
    expect(affichagePrixEffectif(null, "TAXES_INCLUSES")).toBe("TAXES_INCLUSES");
    expect(affichagePrixEffectif(null, null)).toBe("LES_DEUX");
    expect(affichagePrixEffectif("n'importe quoi", undefined)).toBe("LES_DEUX");
  });
  it("valeur saisie : les trois modes, vide = réglage de l'entreprise, le reste est refusé", () => {
    expect(lireAffichagePrix("les_deux")).toEqual({ valeur: "LES_DEUX" });
    expect(lireAffichagePrix("")).toEqual({ valeur: null });
    expect(lireAffichagePrix(null)).toEqual({ valeur: null });
    expect("erreur" in lireAffichagePrix("HT")).toBe(true);
  });
});
