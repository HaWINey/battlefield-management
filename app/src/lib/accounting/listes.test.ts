import { describe, expect, it } from "vitest";
import { LISTES, bornesPeriode, lireParams, versRecherche } from "./listes";
import { CENTRES, centreActif, sousActif } from "@/app/(app)/comptabilite/centres";

describe("listes comptables", () => {
  it("chaque liste a un tri par défaut qui existe", () => {
    for (const d of Object.values(LISTES)) expect(d.colonnes.some((c) => c.tri === d.triDefaut), d.nom).toBe(true);
  });
  it("lireParams rejette les valeurs inconnues", () => {
    const d = LISTES.factures;
    const p = lireParams({ statut: "PIRATE", tri: "x", sens: "y", page: "-3", periode: "zz", du: "2026-13" }, d);
    expect(p).toMatchObject({ statut: "", tri: d.triDefaut, sens: d.sensDefaut, page: 1, periode: "tout", du: "" });
    expect(lireParams({ statut: "en_retard", page: "2" }, d)).toMatchObject({ statut: "en_retard", page: 2 });
  });
  it("versRecherche omet les valeurs par défaut", () => {
    const d = LISTES.depenses;
    const p = lireParams({}, d);
    expect(versRecherche(p, d)).toBe("");
    expect(versRecherche(p, d, { page: 3, q: "esso" })).toBe("?q=esso&page=3");
  });
  it("bornes de période", () => {
    const now = new Date(2026, 10, 23);
    expect(bornesPeriode("trimestre", "", "", now).de).toEqual(new Date(2026, 9, 1));
    expect(bornesPeriode("trimestre_passe", "", "", now).de).toEqual(new Date(2026, 6, 1));
    expect(bornesPeriode("mois_passe", "", "", now).de).toEqual(new Date(2026, 9, 1));
    expect(bornesPeriode("annee_passe", "", "", now).a).toEqual(new Date(new Date(2026, 0, 1).getTime() - 1));
    expect(bornesPeriode("tout", "", "", now)).toEqual({});
  });
});

describe("centres de la comptabilité", () => {
  it("chaque page connue tombe dans le bon centre", () => {
    const cas: [string, string][] = [
      ["/comptabilite", "tableau"],
      ["/comptabilite/factures/abc", "ventes"],
      ["/comptabilite/ventes/clients", "ventes"],
      ["/comptabilite/fournisseurs/nouvelle", "achats"],
      ["/comptabilite/depenses", "achats"],
      ["/comptabilite/vehicules/x", "achats"],
      ["/comptabilite/banque/classer", "banque"],
      ["/comptabilite/rapports/bilan", "rapports"],
      ["/comptabilite/journal/x", "taxes"],
      ["/comptabilite/cloture", "taxes"],
    ];
    for (const [chemin, cle] of cas) expect(centreActif(chemin)?.cle, chemin).toBe(cle);
  });
  it("sous-onglet le plus précis", () => {
    const banque = CENTRES.find((c) => c.cle === "banque")!;
    expect(sousActif("/comptabilite/banque", banque)?.label).toBe("Comptes");
    expect(sousActif("/comptabilite/banque/classer", banque)?.label).toBe("À classer");
    expect(sousActif("/comptabilite/banque/xyz", banque)).toBeNull();
  });
});
