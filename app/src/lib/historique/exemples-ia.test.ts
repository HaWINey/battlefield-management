import { describe, expect, it } from "vitest";
import { MAX_CARACTERES_BLOC, blocExemples, choisirSemblables, estimerJetons, exempleDepuis, type PieceSemblable } from "./exemples-ia";

const piece = (cat: string, libelles: string[], type: PieceSemblable["typeSoumission"] = "EXTERIEUR"): PieceSemblable => ({
  typeSoumission: type, categorie: cat,
  lignes: libelles.map((d, i) => ({ description: d, unite: i ? "pi_lin" : "pi2", groupe: "Option 1 : entrée de pavé", nature: "INCONNUE" })),
});

describe("H6 — exemples de l'historique pour l'IA", () => {
  it("un exemple ne garde que titres d'options, postes et unités ; une ligne avec nom, adresse ou montant est écartée", () => {
    const e = exempleDepuis(piece("PAVAGE", ["Pavé uni posé", "Bordure de béton", "Travaux chez M. Tremblay", "Livraison au 123 rue des Érables", "Escompte de 150,00 $"]));
    expect(e).toEqual({ type: "EXTERIEUR", categorie: "PAVAGE", options: [{ titre: "Entrée de pavé", postes: [{ libelle: "Pavé uni posé", unite: "pi2" }, { libelle: "Bordure de béton", unite: "pi_lin" }] }] });
  });

  it("choisit les soumissions les plus semblables à la demande, sans doublon", () => {
    const ps = [piece("PEINTURE", ["Peinture des murs"], "RENOVATION_INTERIEURE"), piece("PAVAGE", ["Pavé uni posé"]), piece("PAVAGE", ["Pavé uni posé"]), piece("GAZON", ["Pose de tourbe"])];
    const ex = choisirSemblables(ps, "entrée en pavé uni de 400 pi²", "EXTERIEUR", 2);
    expect(ex.map((e) => e.categorie)).toEqual(["PAVAGE", "GAZON"]);
  });

  it("sans fourchettes (création par l'IA) : AUCUN nombre de prix dans le bloc ; avec : fourchettes agrégées seulement", () => {
    const ex = { exemples: [exempleDepuis(piece("PAVAGE", ["Pavé uni posé"]))!], sections: ["Entrée de pavé"], fourchettes: [{ libelle: "Pavé uni posé", unite: "pi2", p25: 12.5, p75: 14.75, documents: 5 }] };
    const sans = blocExemples(ex, { fourchettes: false });
    expect(sans).toContain("Entrée de pavé");
    expect(sans).not.toMatch(/\$|\d+,\d{2}/);
    const avec = blocExemples(ex, { fourchettes: true });
    expect(avec).toContain("12,5 $ à 14,75 $ / pi² (5 soumissions)");
    expect(blocExemples({ exemples: [], sections: [], fourchettes: [] }, { fourchettes: true })).toBe("");
  });

  it("surcoût en jetons borné : bloc plafonné, ~1 000 jetons au plus", () => {
    const beaucoup = Array.from({ length: 50 }, (_, i) => ({ type: "EXTERIEUR" as const, categorie: "PAVAGE", options: [{ titre: `Option type ${i}`, postes: Array.from({ length: 8 }, (_, j) => ({ libelle: `Poste numéro ${j} de la soumission ${i}`, unite: "pi2" })) }] }));
    const b = blocExemples({ exemples: beaucoup, sections: [], fourchettes: [] }, { fourchettes: false });
    expect(b.length).toBeLessThanOrEqual(MAX_CARACTERES_BLOC + 4);
    expect(estimerJetons(b)).toBeLessThanOrEqual(1001);
    // Ordre de grandeur réel : 3 exemples de 4 postes ≈ 120 jetons.
    const typique = blocExemples({ exemples: beaucoup.slice(0, 3).map((e) => ({ ...e, options: [{ ...e.options[0], postes: e.options[0].postes.slice(0, 4) }] })), sections: ["Entrée de pavé"], fourchettes: [] }, { fourchettes: false });
    expect(estimerJetons(typique)).toBeLessThan(250);
  });
});
