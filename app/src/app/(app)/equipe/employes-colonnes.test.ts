import { describe, expect, it } from "vitest";
import { comparer, versCsv, type LigneTableau } from "@/components/ui/tableau-donnees-logique";
import { COLONNES_EMPLOYES, valeursEmploye } from "./employes-colonnes";

const lignes: LigneTableau[] = [
  { id: "1", cellules: valeursEmploye({ nom: "Alex", coutHoraire: 32.5, nipDefini: true, compte: "Alex B.", actif: true }) },
  { id: "2", cellules: valeursEmploye({ nom: "Sam", coutHoraire: null, nipDefini: false, compte: null, actif: false }) },
];

describe("L11-04 : employés sur le tableau commun", () => {
  it("mêmes colonnes qu'avant", () => {
    expect(COLONNES_EMPLOYES.map((c) => c.titre)).toEqual(["Nom", "Coût horaire", "NIP", "Compte mobile", "Statut", "Action"]);
  });
  it("l'export CSV n'a ni le NIP ni la colonne Action", () => {
    const csv = versCsv(COLONNES_EMPLOYES, lignes);
    expect(csv.split("\r\n")[0]).toBe("Nom;Coût horaire;Compte mobile;Statut");
    expect(csv).not.toMatch(/NIP|Défini/);
    expect(csv.split("\r\n")[1]).toBe("Alex;32,5;Alex B.;Actif");
    expect(csv.split("\r\n")[2]).toBe("Sam;;;Inactif");
  });
  it("coût horaire numérique (tri) ; vide en bas", () => {
    expect(comparer(lignes[0].cellules.cout as number, lignes[1].cellules.cout as null, "asc")).toBeLessThan(0);
  });
});
