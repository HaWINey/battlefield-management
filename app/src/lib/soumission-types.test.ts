import { describe, expect, it } from "vitest";
import { GABARITS, ligneInclusions, lignesDepuisTexte, typeEffectif, verifierListeClient } from "./soumission-types";

describe("typeEffectif", () => {
  it("NULL, absent ou inconnu = EXTERIEUR", () => {
    expect(typeEffectif(null)).toBe("EXTERIEUR");
    expect(typeEffectif(undefined)).toBe("EXTERIEUR");
    expect(typeEffectif("PAVE")).toBe("EXTERIEUR");
    expect(typeEffectif("RENOVATION_INTERIEURE")).toBe("RENOVATION_INTERIEURE");
  });
});

describe("gabarit extérieur", () => {
  it("garde les textes d'origine et aucun défaut (document identique)", () => {
    const g = GABARITS.EXTERIEUR;
    expect(g.titre).toBe("Soumission de travaux extérieurs");
    expect(g.sousTitreMarque).toBe("Pavé · Aménagement · Drainage");
    expect(g.sousTitrePublic).toBe("Aménagement · Excavation · Pavage");
    expect(g.hypothesesParDefaut).toEqual([]);
    expect(g.exclusionsParDefaut).toEqual([]);
    expect(g.optionsSecables).toBe(false);
    expect(g.sectionsHypothesesExclusions).toBe(false);
  });
});

describe("verifierListeClient", () => {
  it("refuse coût / marge / markup / multiplicateur (accents et casse ignorés)", () => {
    for (const l of ["Coût de la céramique", "cout interne", "Marge de 25 %", "MARKUP", "multiplicateur 1,25", "Coûts imprévus"]) {
      expect(verifierListeClient("Exclusions", [l]).erreur).toMatch(/refusé/);
    }
  });
  it("le message cite le mot avec son accent", () => {
    expect(verifierListeClient("Exclusions", ["Coût de main-d'œuvre"]).erreur).toBe(
      "Exclusions, ligne 1 : le mot « coût » est refusé — ce texte est lu par le client et ne doit jamais révéler un coût interne.",
    );
    expect(verifierListeClient("Exclusions", ["Marge"]).erreur).toMatch(/le mot « marge »/);
  });
  it("« $ » avertit sans bloquer", () => {
    const v = verifierListeClient("Exclusions", ["Raccordements au-delà de 500 $"]);
    expect(v.erreur).toBeNull();
    expect(v.avertissements).toHaveLength(1);
  });
  it("accepte les textes par défaut de la rénovation", () => {
    const g = GABARITS.RENOVATION_INTERIEURE;
    for (const liste of [g.hypothesesParDefaut, g.exclusionsParDefaut, [g.introExclusions ?? ""]]) {
      const v = verifierListeClient("x", liste);
      expect(v.erreur).toBeNull();
      expect(v.avertissements).toEqual([]);
    }
  });
  it("ne confond pas un mot qui contient « marge » ou « cout »", () => {
    expect(verifierListeClient("x", ["Écoute du client", "Margelle de la piscine"]).erreur).toBeNull();
  });
  it("limite les lignes trop longues et trop nombreuses", () => {
    expect(verifierListeClient("x", ["a".repeat(501)]).erreur).toMatch(/500/);
    expect(verifierListeClient("x", Array(21).fill("a")).erreur).toMatch(/20/);
  });
});

describe("lignesDepuisTexte", () => {
  it("une ligne par élément, vides retirées", () => {
    expect(lignesDepuisTexte("  a \n\n b\n")).toEqual(["a", "b"]);
  });
});

describe("ligneInclusions (gabarit rénovation)", () => {
  it("une phrase, minuscules, virgules", () => {
    expect(ligneInclusions(["Main-d'œuvre", "Équipement et machinerie", "Matériaux", "Transport et livraison", "Nettoyage complet du site"])).toBe(
      "Inclus dans chaque option : main-d'œuvre, équipement et machinerie, matériaux, transport et livraison, nettoyage complet du site.",
    );
  });
  it("sigle conservé, un seul élément, liste vide", () => {
    expect(ligneInclusions(["RBQ à jour"])).toBe("Inclus dans chaque option : RBQ à jour.");
    expect(ligneInclusions([])).toBeNull();
  });
});

describe("gabarit extérieur inchangé (étapes et inclusions)", () => {
  it("étapes affichées, inclusions en section", () => {
    expect(GABARITS.EXTERIEUR.etapesDansDocument).toBe(true);
    expect(GABARITS.EXTERIEUR.inclusionsEnLigne).toBe(false);
    expect(GABARITS.RENOVATION_INTERIEURE.etapesDansDocument).toBe(false);
  });
});
