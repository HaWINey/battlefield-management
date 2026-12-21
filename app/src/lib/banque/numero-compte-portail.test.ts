import { describe, expect, it } from "vitest";
import {
  NUMERO_COMPTE_PORTAIL_OPERATRICE, descriptionPayer, erreurNumeroPortailRequis, indiceNumeroPortail, numeroComptePortailDepuis,
} from "./numero-compte-portail";

// Audit 2e organisation (restes, vague 22) : le numéro du compte de l'opératrice ne s'affiche plus à une autre organisation.
describe("numéro du compte dans le portail (réglage de l'organisation)", () => {
  it("opératrice sans réglage : la valeur d'avant, inchangée", () => {
    expect(numeroComptePortailDepuis(null, true)).toBe(NUMERO_COMPTE_PORTAIL_OPERATRICE);
    expect(numeroComptePortailDepuis("  ", true)).toBe(NUMERO_COMPTE_PORTAIL_OPERATRICE);
  });

  it("autre organisation sans réglage : rien (jamais le numéro de l'opératrice)", () => {
    expect(numeroComptePortailDepuis(null, false)).toBeNull();
    expect(numeroComptePortailDepuis(undefined, false)).toBeNull();
  });

  it("réglage posé : sa valeur, pour toute organisation", () => {
    expect(numeroComptePortailDepuis(" 000111-ABC ", false)).toBe("000111-ABC");
    expect(numeroComptePortailDepuis("000111-ABC", true)).toBe("000111-ABC");
  });

  it("textes de l'opératrice identiques à ceux d'avant", () => {
    const n = NUMERO_COMPTE_PORTAIL_OPERATRICE;
    expect(indiceNumeroPortail(n)).toBe(`Ex. : ${n}`);
    expect(erreurNumeroPortailRequis(n)).toBe(`Numéro du compte dans le portail requis (ex. ${n}).`);
    expect(descriptionPayer(n)).toBe(`Depuis le compte ${n}, vers un bénéficiaire déjà inscrit dans AccèsD. Chaque opération attend votre approbation ; elle ne s'exécute qu'une fois.`);
  });

  it("sans numéro : la mention n'est pas affichée", () => {
    expect(indiceNumeroPortail(null)).toBeUndefined();
    expect(erreurNumeroPortailRequis(null)).toBe("Numéro du compte dans le portail requis.");
    expect(descriptionPayer(null)).toBe("Vers un bénéficiaire déjà inscrit dans AccèsD. Chaque opération attend votre approbation ; elle ne s'exécute qu'une fois.");
    expect(descriptionPayer(null)).not.toContain(NUMERO_COMPTE_PORTAIL_OPERATRICE);
  });
});
