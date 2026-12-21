import { describe, expect, it } from "vitest";
import { NUMEROS_INTERNES_DEFAUT, aiguillerTexte, choisirExpediteurInterne, lireNumerosInternes, type ExpediteurInterne } from "./sms-internes";

const employe: ExpediteurInterne = { type: "EMPLOYE", id: "r1", nom: "Jean" };
const st: ExpediteurInterne = { type: "SOUS_TRAITANT", id: "s1", nom: "Céramique Inc." };
const fournisseur: ExpediteurInterne = { type: "FOURNISSEUR", id: "v1", nom: "BMR" };

describe("lireNumerosInternes (réglage sms:numeros_internes)", () => {
  it("absent ou vide → les 4 numéros de Exemple", () => {
    expect(lireNumerosInternes(null)).toEqual([...NUMEROS_INTERNES_DEFAUT]);
    expect(lireNumerosInternes("  ")).toEqual([...NUMEROS_INTERNES_DEFAUT]);
  });
  it("tableau JSON ou liste à virgules → numéros normalisés, sans doublon", () => {
    expect(lireNumerosInternes('["418 555-1234", "+14185551234", "1-418-555-0000"]')).toEqual(["+14185551234", "+14185550000"]);
    expect(lireNumerosInternes("4185551234, 418-555-0000")).toEqual(["+14185551234", "+14185550000"]);
  });
  it("[] = aucun numéro interne ; valeurs toutes illisibles → défaut", () => {
    expect(lireNumerosInternes("[]")).toEqual([]);
    expect(lireNumerosInternes('["abc"]')).toEqual([...NUMEROS_INTERNES_DEFAUT]);
    expect(lireNumerosInternes('{"x":1}')).toEqual([...NUMEROS_INTERNES_DEFAUT]);
  });
});

describe("aiguillerTexte (L2A-34)", () => {
  it("numéro d'un employé → INTERNE, même si un faux lead « SMS entrant » existe : pas de lead, pas de Alex", () => {
    expect(aiguillerTexte({ interne: employe, partenaire: false, lead: null })).toBe("INTERNE");
    expect(aiguillerTexte({ interne: employe, partenaire: false, lead: { stage: "NOUVEAU" } })).toBe("INTERNE");
  });
  it("sous-traitant ou fournisseur sans lead → INTERNE ; avec un lead ouvert → LEAD (devenu client)", () => {
    expect(aiguillerTexte({ interne: st, partenaire: false, lead: null })).toBe("INTERNE");
    expect(aiguillerTexte({ interne: fournisseur, partenaire: false, lead: null })).toBe("INTERNE");
    expect(aiguillerTexte({ interne: st, partenaire: false, lead: { stage: "EN_COURS" } })).toBe("LEAD");
  });
  it("partenaire avec un lead ouvert → LEAD ; sans lead ou lead perdu → PARTENAIRE", () => {
    expect(aiguillerTexte({ interne: null, partenaire: true, lead: { stage: "SOUMISSION" } })).toBe("LEAD");
    expect(aiguillerTexte({ interne: null, partenaire: true, lead: null })).toBe("PARTENAIRE");
    expect(aiguillerTexte({ interne: null, partenaire: true, lead: { stage: "PERDU" } })).toBe("PARTENAIRE");
  });
  it("inconnu → NOUVEAU_LEAD ; lead connu (même perdu) → LEAD", () => {
    expect(aiguillerTexte({ interne: null, partenaire: false, lead: null })).toBe("NOUVEAU_LEAD");
    expect(aiguillerTexte({ interne: null, partenaire: false, lead: { stage: "PERDU" } })).toBe("LEAD");
  });
  it("numéro sur plusieurs fiches : l'employé passe d'abord", () => {
    expect(choisirExpediteurInterne([fournisseur, employe, st])).toEqual(employe);
    expect(choisirExpediteurInterne([])).toBeNull();
  });
});
