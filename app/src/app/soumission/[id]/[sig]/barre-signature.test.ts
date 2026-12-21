import { describe, expect, it } from "vitest";
import { barreVisible, raisonBoutonGrise, texteTotalBarre } from "./barre-signature";
import { formatCAD } from "@/lib/utils";

const base = { monte: true, signee: false, formulaireVisible: false, saisieActive: false, fenetreOuverte: false };

describe("barre « Signer » collante (L4-11)", () => {
  it("visible pendant la lecture, masquée quand le formulaire est à l'écran", () => {
    expect(barreVisible(base)).toBe(true);
    expect(barreVisible({ ...base, formulaireVisible: true })).toBe(false);
  });

  it("masquée au rendu serveur, après la signature, clavier ouvert ou fenêtre de changements ouverte", () => {
    expect(barreVisible({ ...base, monte: false })).toBe(false);
    expect(barreVisible({ ...base, signee: true })).toBe(false);
    expect(barreVisible({ ...base, saisieActive: true })).toBe(false);
    expect(barreVisible({ ...base, fenetreOuverte: true })).toBe(false);
  });

  it("total de la barre = total du formulaire", () => {
    expect(texteTotalBarre({ exclusif: false, choixFait: false, calculOk: true, total: 31200 })).toBe(formatCAD(31200));
    expect(texteTotalBarre({ exclusif: true, choixFait: true, calculOk: true, total: 1234.56 })).toBe(formatCAD(1234.56));
  });

  it("dit ce qui manque au lieu d'un montant trompeur", () => {
    expect(texteTotalBarre({ exclusif: true, choixFait: false, calculOk: true, total: 0 })).toBe("Choisissez votre option");
    expect(texteTotalBarre({ exclusif: false, choixFait: false, calculOk: false, total: 0 })).toBe("Choix à compléter");
  });
});

describe("raison du bouton grisé (L4-11)", () => {
  const r = { busy: false, erreurCalcul: null, avecContrat: true, contratLu: true, consent: true };
  it("aucune raison quand le bouton est actif ou pendant l'envoi", () => {
    expect(raisonBoutonGrise(r)).toBeNull();
    expect(raisonBoutonGrise({ ...r, busy: true, contratLu: false })).toBeNull();
    expect(raisonBoutonGrise({ ...r, avecContrat: false, contratLu: false, consent: false })).toBeNull();
  });
  it("contrat pas lu jusqu'en bas, puis case pas cochée, puis erreur de choix", () => {
    expect(raisonBoutonGrise({ ...r, contratLu: false, consent: false })).toMatch(/jusqu'en bas/);
    expect(raisonBoutonGrise({ ...r, consent: false })).toMatch(/Cochez la case/);
    expect(raisonBoutonGrise({ ...r, erreurCalcul: "Choisissez une option du groupe A." })).toBe("Choisissez une option du groupe A.");
  });
});
