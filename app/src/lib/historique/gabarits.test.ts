import { describe, expect, it } from "vitest";
import { cleLigne, ligneProposable, lireSections, proposerGabarits, titreOption, type SoumissionGabarit } from "./gabarits";
import { brouillonDepuisEstimation } from "@/lib/estimate/soumission-client";
import type { ResultatEstimation } from "@/lib/estimate/types";

/** Texte inventé d'une soumission (aucune donnée réelle). */
const texte = (i: number) => `SOUMISSION S-${i}
Client : Jean Exemple
Téléphone : 418 555-0${100 + i}
Option 1 : entrée de pavé — 6 200,00 $

Inclus dans chaque option : main-d'œuvre, matériaux, nettoyage du site.

Exclusions :
• Déplacement des services publics (Hydro, Bell)
• Réparation de la pelouse au-delà de 1 m
• Permis municipal, si requis
• Appeler M. Tremblay au 418 555-0199 avant de creuser
• Frais de 250,00 $ par visite supplémentaire

À noter :
- Les mesures seront confirmées sur place.
${i % 2 ? "- Le coût des matériaux peut varier." : ""}

Cette soumission est valide pour 30 jours.
Garantie de 2 ans sur la main-d'œuvre.
Sous-total : 6 200,00 $`;

describe("gabarits de soumission d'après l'historique", () => {
  it("lit les sections Inclusions, Exclusions et À noter ; validité et garantie", () => {
    const l = lireSections(texte(1));
    expect(l.inclusionsParDefaut).toEqual(["Main-d'œuvre", "Matériaux", "Nettoyage du site."]);
    expect(l.exclusionsParDefaut).toEqual(["Déplacement des services publics (Hydro, Bell)", "Réparation de la pelouse au-delà de 1 m", "Permis municipal, si requis"]);
    expect(l.hypothesesParDefaut).toEqual(["Les mesures seront confirmées sur place."]);
    expect(l.validiteJours).toBe(30);
    expect(l.garantie2ans).toBe(true);
  });

  it("écarte toute ligne avec une donnée personnelle, un montant ou un mot de coût interne", () => {
    expect(ligneProposable("Appeler M. Tremblay avant de creuser")).toBeNull();
    expect(ligneProposable("Écrire à jean@exemple.test")).toBeNull();
    expect(ligneProposable("Frais de 250,00 $ par visite")).toBeNull();
    expect(ligneProposable("Le coût des matériaux peut varier.")).toBeNull();
    expect(ligneProposable("• permis municipal, si requis")).toBe("Permis municipal, si requis");
    expect(cleLigne("Permis  municipal, si requis !")).toBe("permis municipal si requis");
  });

  it("titre d'option sans numéro", () => {
    expect(titreOption("Option 1 : entrée de pavé")).toBe("Entrée de pavé");
    expect(titreOption("2) Patio")).toBe("Patio");
  });

  it("propose seulement les lignes qui reviennent (2 soumissions et 30 % au moins), sans aucune donnée de client", () => {
    const ss: SoumissionGabarit[] = [1, 2, 3, 4].map((i) => ({ documentId: `d${i}`, typeSoumission: "EXTERIEUR", texte: texte(i), options: ["Option 1 : entrée de pavé"] }));
    ss.push({ documentId: "d5", typeSoumission: "EXTERIEUR", texte: "Exclusions :\n• Ligne unique de cette soumission", options: [] });
    const v = proposerGabarits(ss);
    const par = Object.fromEntries(v.map((x) => [x.champ, x]));
    expect(Object.keys(par).sort()).toEqual(["exclusionsParDefaut", "garantie2ans", "hypothesesParDefaut", "inclusionsParDefaut", "sectionsTypes", "validite"]);
    expect((par.exclusionsParDefaut.valeurProposee as { lignes: string[] }).lignes).toEqual(["Déplacement des services publics (Hydro, Bell)", "Réparation de la pelouse au-delà de 1 m", "Permis municipal, si requis"]);
    expect(par.exclusionsParDefaut).toMatchObject({ section: "GABARIT", cibleType: "GabaritSoumission", nbSources: 4, indicative: false, cle: "gabarit:EXTERIEUR:exclusionsParDefaut" });
    expect(par.validite.valeurProposee).toMatchObject({ valeur: "30 jours" });
    expect(par.sectionsTypes.valeurProposee).toMatchObject({ lignes: ["Entrée de pavé"] });
    const tout = JSON.stringify(v);
    for (const interdit of ["Jean", "Tremblay", "418", "555", "250", "$", "coût"]) expect(tout).not.toContain(interdit);
  });

  it("une valeur identique au gabarit actuel n'est pas reproposée ; moins de 3 sources = indicative", () => {
    const ss: SoumissionGabarit[] = [1, 2].map((i) => ({ documentId: `d${i}`, typeSoumission: "EXTERIEUR", texte: texte(i), options: [] }));
    const v = proposerGabarits(ss, { EXTERIEUR: { id: "g", hypothesesParDefaut: [], exclusionsParDefaut: ["Permis municipal, si requis", "Déplacement des services publics (Hydro, Bell)", "Réparation de la pelouse au-delà de 1 m"], inclusionsParDefaut: [], sectionsTypes: [], validite: "30 jours", garantie2ans: null } });
    expect(v.find((x) => x.champ === "exclusionsParDefaut")).toBeUndefined();
    expect(v.find((x) => x.champ === "validite")).toBeUndefined();
    expect(v.every((x) => x.indicative && x.cibleId === "g")).toBe(true);
  });
});

describe("brouillon de soumission : habitudes de l'organisation", () => {
  const r = { options: [], forfait: null } as unknown as ResultatEstimation;
  const c = { projet: "P", client: { nom: "", adresse: null, telephone: null, courriel: null }, acomptePct: 20, options: [], assemblages: {}, nomsMateriaux: {} };
  it("sans habitudes : valeurs d'origine", () => {
    const d = brouillonDepuisEstimation(r, c);
    expect(d).toMatchObject({ validite: "30 jours", garantie2ans: false, exclusions: [] });
    expect(d.inclusions[0]).toBe("Main-d'œuvre");
    expect(d.hypotheses).toBeUndefined();
  });
  it("avec habitudes : textes, validité et garantie de l'organisation", () => {
    const d = brouillonDepuisEstimation(r, { ...c, habitudes: { hypotheses: ["H"], exclusions: ["E"], inclusions: ["I"], sections: [], validite: "45 jours", garantie2ans: true } });
    expect(d).toMatchObject({ validite: "45 jours", garantie2ans: true, exclusions: ["E"], inclusions: ["I"], hypotheses: ["H"] });
  });
});
