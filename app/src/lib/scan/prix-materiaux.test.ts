/** Scanner de factures — prix des matériaux depuis les lignes d'une facture : correspondance sûre, écart, note (code PUR). */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/estimate/charger", () => ({ RANG_SOURCE: { FACTURE: 1, MANUEL: 5 } }));

import { cleNom, cocheeParDefaut, contientCode, correspondre, ecartPct, lireNoteFacture, noteFacture, type LienProduit, type LigneConnue, type MateriauNom } from "./prix-materiaux";
import type { LigneRecu } from "./types";

const ligne = (description: string, prixUnitaire = 10, quantite = 2): LigneRecu => ({ description, quantite, prixUnitaire, montant: quantite * prixUnitaire, categorie: null });

const liens: LienProduit[] = [
  { materialId: "m-gypse", materialNom: "Gypse 1/2 po", unite: "feuille", sku: "123456", nomProduit: "Panneau de gypse 1/2 po 4x8", facteur: 1 },
  { materialId: "m-peinture", materialNom: "Peinture intérieure", unite: "gallon", sku: "PX-778", nomProduit: "Peinture latex 18,9 L", facteur: 5 },
];
const connues: LigneConnue[] = [{ cle: cleNom("Vis à gypse 1 5/8 boîte"), materialId: "m-vis", materialNom: "Vis à gypse", unite: "boîte", facteur: null }];
const materiaux: MateriauNom[] = [
  { id: "m-pierre", nom: "Pierre concassée 0-3/4", unite: "tonne" },
  { id: "m-sable-a", nom: "Sable tamisé", unite: "tonne" },
  { id: "m-sable-b", nom: "Sable  TAMISÉ", unite: "vg³" },
];

describe("cleNom / contientCode", () => {
  it("mots significatifs triés, sans accents ni mots vides", () => {
    expect(cleNom("Pierre concassée 0-3/4")).toBe(cleNom("concassee pierre 0-3/4"));
    expect(cleNom("")).toBe("");
  });
  it("code produit comme mot entier, zéros de tête ignorés, 4 caractères minimum", () => {
    expect(contientCode("0123456 GYPSE 1/2 4X8", "123456")).toBe(true);
    expect(contientCode("GYPSE 1234567", "123456")).toBe(false);
    expect(contientCode("PX-778 latex", "px-778")).toBe(true);
    expect(contientCode("abc 12", "12")).toBe(false);
    expect(contientCode("abc", null)).toBe(false);
  });
});

describe("correspondre", () => {
  const c = { liens, connues, materiaux };
  it("code produit du même fournisseur : sûre, avec le facteur du produit", () => {
    const r = correspondre(ligne("PX-778 PEINTURE LATEX BLANC"), c);
    expect(r).toMatchObject({ materialId: "m-peinture", confiance: "sure", facteur: 5 });
  });
  it("ligne déjà associée par le passé : sûre", () => {
    expect(correspondre(ligne("Boîte vis à gypse 1 5/8"), c)).toMatchObject({ materialId: "m-vis", confiance: "sure" });
  });
  it("nom identique au produit relié : sûre", () => {
    expect(correspondre(ligne("Panneau gypse 1/2 po 4x8"), c)).toMatchObject({ materialId: "m-gypse", confiance: "sure" });
  });
  it("nom identique au matériau : probable (unité non vérifiée)", () => {
    expect(correspondre(ligne("PIERRE CONCASSEE 0-3/4"), c)).toMatchObject({ materialId: "m-pierre", confiance: "probable", facteur: 1 });
  });
  it("ambigu ou ressemblant seulement : rien", () => {
    expect(correspondre(ligne("Sable tamisé"), c)).toBeNull();
    expect(correspondre(ligne("Pierre concassée 0-3/4 lavée"), c)).toBeNull();
    expect(correspondre(ligne(""), c)).toBeNull();
  });
});

describe("écart et case cochée", () => {
  it("écart en % arrondi à 0,1 ; null sans prix actuel", () => {
    expect(ecartPct(11, 10)).toBe(10);
    expect(ecartPct(6.5, 10)).toBe(-35);
    expect(ecartPct(5, null)).toBeNull();
    expect(ecartPct(5, 0)).toBeNull();
  });
  it("cochée : sûre, pas déjà enregistrée, écart ≤ 30 %", () => {
    expect(cocheeParDefaut({ confiance: "sure", ecartPct: 12, dejaEnregistre: false })).toBe(true);
    expect(cocheeParDefaut({ confiance: "sure", ecartPct: null, dejaEnregistre: false })).toBe(true);
    expect(cocheeParDefaut({ confiance: "sure", ecartPct: -31, dejaEnregistre: false })).toBe(false);
    expect(cocheeParDefaut({ confiance: "probable", ecartPct: 0, dejaEnregistre: false })).toBe(false);
    expect(cocheeParDefaut({ confiance: "sure", ecartPct: 0, dejaEnregistre: true })).toBe(false);
  });
});

describe("note de la facture", () => {
  it("aller-retour : libellé et prix facturé", () => {
    const n = noteFacture("F-123", "2026-12-10", ligne("Vis à gypse 1 5/8 boîte", 12.5));
    expect(n).toContain("F-123");
    expect(lireNoteFacture(n)).toEqual({ libelle: "Vis à gypse 1 5/8 boîte", prixFacture: 12.5 });
  });
  it("sans ligne ni numéro : note simple, illisible comme ligne", () => {
    const n = noteFacture(null, "2026-12-10", null);
    expect(n).toContain("sans numéro");
    expect(lireNoteFacture(n)).toBeNull();
    expect(lireNoteFacture("Demande de prix x")).toBeNull();
  });
});
