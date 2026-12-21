import { describe, expect, it } from "vitest";
import {
  annuler,
  champsModifies,
  compterModifications,
  inscrire,
  libelleChangements,
  lireGardees,
  marquerEnregistree,
  modifier,
  rebaser,
  restaurer,
  sectionsModifiees,
  type EtatModifications,
} from "./modifications";

const ENT = { nomCommercial: "Exemple", ville: "Québec", telephone: "" };
const MARQUE = { couleurPrimaire: "#e11d48", rayonBordure: "" };

describe("magasin des réglages : comptage", () => {
  it("aucune modification à l'inscription", () => {
    const e = inscrire(inscrire({}, "entreprise", ENT), "marque", MARQUE);
    expect(compterModifications(e)).toEqual({ total: 0, parSection: {} });
  });

  it("compte les champs modifiés par section", () => {
    let e = inscrire(inscrire({}, "entreprise", ENT), "marque", MARQUE);
    e = modifier(e, "entreprise", { ville: "Lévis", telephone: "418" });
    e = modifier(e, "marque", { rayonBordure: "0.5rem" });
    expect(compterModifications(e)).toEqual({ total: 3, parSection: { entreprise: 2, marque: 1 } });
  });

  it("revenir à la valeur du serveur n'est plus un changement", () => {
    let e = modifier(inscrire({}, "entreprise", ENT), "entreprise", { ville: "Lévis" });
    e = modifier(e, "entreprise", { ville: "Québec" });
    expect(compterModifications(e).total).toBe(0);
  });

  it("libellé au singulier et au pluriel", () => {
    expect(libelleChangements(1)).toBe("1 changement non enregistré");
    expect(libelleChangements(3)).toBe("3 changements non enregistrés");
  });
});

describe("magasin des réglages : annuler", () => {
  it("une section ou toutes", () => {
    let e = inscrire(inscrire({}, "entreprise", ENT), "marque", MARQUE);
    e = modifier(modifier(e, "entreprise", { ville: "Lévis" }), "marque", { rayonBordure: "1rem" });
    expect(compterModifications(annuler(e, "marque")).parSection).toEqual({ entreprise: 1 });
    const tout = annuler(e);
    expect(compterModifications(tout).total).toBe(0);
    expect(tout.entreprise.courant).toEqual(ENT);
  });
});

describe("magasin des réglages : fusion avec le serveur", () => {
  it("réinscription (retour sur l'onglet) : la saisie est gardée", () => {
    let e = modifier(inscrire({}, "entreprise", ENT), "entreprise", { ville: "Lévis" });
    e = inscrire(e, "entreprise", ENT);
    expect(e.entreprise.courant.ville).toBe("Lévis");
  });

  it("nouvelles valeurs du serveur : champs modifiés gardés, les autres suivent", () => {
    const e = modifier(inscrire({}, "marque", { ...MARQUE, policeTitres: "" }), "marque", { rayonBordure: "1rem" });
    const r = rebaser(e.marque, { ...MARQUE, policeTitres: "fichier:abc" });
    expect(r.courant).toEqual({ couleurPrimaire: "#e11d48", rayonBordure: "1rem", policeTitres: "fichier:abc" });
    expect(champsModifies(r)).toEqual(["rayonBordure"]);
  });

  it("inscription identique : même objet (pas de rendu inutile)", () => {
    const e = inscrire({}, "entreprise", ENT);
    expect(inscrire(e, "entreprise", { ...ENT })).toBe(e);
  });

  it("enregistrement réussi : propre, sauf ce qui a été saisi pendant l'envoi", () => {
    let e = modifier(inscrire({}, "entreprise", ENT), "entreprise", { ville: "Lévis" });
    const envoyees = { ...e.entreprise.courant };
    e = modifier(e, "entreprise", { telephone: "418" });
    e = marquerEnregistree(e, "entreprise", envoyees);
    expect(compterModifications(e).parSection).toEqual({ entreprise: 1 });
    expect(e.entreprise.initial.ville).toBe("Lévis");
  });
});

describe("magasin des réglages : gardé dans l'onglet du navigateur", () => {
  it("seules les sections modifiées sont gardées, relues telles quelles", () => {
    let e = inscrire(inscrire({}, "entreprise", ENT), "marque", MARQUE);
    e = modifier(e, "entreprise", { ville: "Lévis" });
    const gardees = sectionsModifiees(e);
    expect(Object.keys(gardees)).toEqual(["entreprise"]);
    expect(lireGardees(JSON.stringify(gardees))).toEqual(gardees);
  });

  it("restaurer : rebasé sur le serveur ; la saisie de la page passe avant", () => {
    const gardees: EtatModifications = { entreprise: { initial: ENT, courant: { ...ENT, ville: "Lévis" } } };
    const serveur = inscrire({}, "entreprise", { ...ENT, nomCommercial: "Exemple inc." });
    const r = restaurer(serveur, gardees);
    expect(r.entreprise.courant).toEqual({ nomCommercial: "Exemple inc.", ville: "Lévis", telephone: "" });
    const saisie = modifier(serveur, "entreprise", { telephone: "581" });
    expect(restaurer(saisie, gardees).entreprise.courant.telephone).toBe("581");
  });

  it("JSON abîmé ou inattendu → rien", () => {
    expect(lireGardees(null)).toEqual({});
    expect(lireGardees("{")).toEqual({});
    expect(lireGardees("[1]")).toEqual({});
    expect(lireGardees(JSON.stringify({ x: { initial: { a: 1 }, courant: {} } }))).toEqual({});
  });
});
