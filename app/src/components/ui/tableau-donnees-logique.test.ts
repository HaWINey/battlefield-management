import { describe, expect, it } from "vitest";
import {
  appliquerFiltres, basculerLigne, basculerTout, comparer, compterFiltres, ecrireEtatUrl, etatCaseTout, filtrerLignes, hrefAvecIds,
  lireEtatUrl, selectionVisible, totalColonne, versCsv, type ColonneTableau, type FiltreTableau, type LigneTableau,
} from "./tableau-donnees-logique";

const COLS: ColonneTableau[] = [
  { cle: "nom", titre: "Client" },
  { cle: "total", titre: "Total", type: "montant", total: "somme" },
  { cle: "date", titre: "Date", type: "date" },
  { cle: "actions", titre: "", csv: false, cherchable: false },
];
const L: LigneTableau[] = [
  { id: "1", cellules: { nom: "Éric Côté", total: 1200.5, date: "2026-11-02", actions: null } },
  { id: "2", cellules: { nom: { v: "Anne Roy", aff: "Anne" }, total: 300, date: null } },
  { id: "3", cellules: { nom: "Zoé; \"la\" grande", total: null, date: "2026-12-01" } },
];

describe("tableau commun : logique", () => {
  it("tri : nombres, texte sans tenir compte des accents, vides toujours en bas", () => {
    expect([3, null, 1].sort((a, b) => comparer(a, b, "asc"))).toEqual([1, 3, null]);
    expect([3, null, 1].sort((a, b) => comparer(a, b, "desc"))).toEqual([3, 1, null]);
    expect(["Éric", "anne", "Zoé"].sort((a, b) => comparer(a, b, "asc"))).toEqual(["anne", "Éric", "Zoé"]);
    expect(["lot 10", "lot 9"].sort((a, b) => comparer(a, b, "asc"))).toEqual(["lot 9", "lot 10"]);
  });
  it("recherche : plusieurs mots, sans accents, sur la valeur brute ET l'affichage formaté", () => {
    expect(filtrerLignes(L, COLS, "eric cote").map((l) => l.id)).toEqual(["1"]);
    expect(filtrerLignes(L, COLS, "roy").map((l) => l.id)).toEqual(["2"]);
    expect(filtrerLignes(L, COLS, "nov.").map((l) => l.id)).toEqual(["1"]);
    expect(filtrerLignes(L, COLS, "  ").length).toBe(3);
  });
  it("total de la vue (cellules vides ignorées)", () => {
    expect(totalColonne(COLS[1], L)).toMatch(/1\s?500,50\s?\$/);
  });
  it("CSV pour Excel en français : « ; », virgule décimale, guillemets échappés, colonne d'actions exclue", () => {
    const csv = versCsv(COLS, L).split("\r\n");
    expect(csv[0]).toBe("Client;Total;Date");
    expect(csv[1]).toBe("Éric Côté;1200,5;2026-11-02");
    expect(csv[2]).toBe("Anne Roy;300;");
    expect(csv[3]).toBe('"Zoé; ""la"" grande";;2026-12-01');
  });
});

describe("tableau commun : filtres en pastilles, sélection, adresse (L11-01)", () => {
  const FILTRES: FiltreTableau[] = [
    { cle: "brouillon", libelle: "Brouillon", groupe: "statut" },
    { cle: "envoyee", libelle: "Envoyée", groupe: "statut" },
    { cle: "retard", libelle: "En retard" },
  ];
  const LF: LigneTableau[] = [
    { id: "a", cellules: { nom: "Alpha" }, filtres: ["brouillon"] },
    { id: "b", cellules: { nom: "Bravo" }, filtres: ["envoyee", "retard"] },
    { id: "c", cellules: { nom: "Charlie" }, filtres: ["envoyee"] },
    { id: "d", cellules: { nom: "Delta" } },
  ];
  const ids = (l: LigneTableau[]) => l.map((x) => x.id);

  it("aucun filtre actif : toutes les lignes ; même groupe = « ou », groupes différents = « et »", () => {
    expect(ids(appliquerFiltres(LF, FILTRES, []))).toEqual(["a", "b", "c", "d"]);
    expect(ids(appliquerFiltres(LF, FILTRES, ["brouillon", "envoyee"]))).toEqual(["a", "b", "c"]);
    expect(ids(appliquerFiltres(LF, FILTRES, ["envoyee", "retard"]))).toEqual(["b"]);
    expect(ids(appliquerFiltres(LF, FILTRES, ["retard"]))).toEqual(["b"]);
    expect(ids(appliquerFiltres(LF, FILTRES, ["inconnu"]))).toEqual(["a", "b", "c", "d"]);
  });
  it("compte par pastille sur toute la liste", () => {
    expect(compterFiltres(LF, FILTRES)).toEqual({ brouillon: 1, envoyee: 2, retard: 1 });
  });
  it("filtres et recherche se combinent", () => {
    const cols: ColonneTableau[] = [{ cle: "nom", titre: "Nom" }];
    expect(ids(filtrerLignes(appliquerFiltres(LF, FILTRES, ["envoyee"]), cols, "char"))).toEqual(["c"]);
  });
  it("sélection après filtre : une ligne cachée n'est jamais visée ; « tout » ne coche que les lignes visibles", () => {
    let sel = basculerLigne(new Set(), "a");
    sel = basculerLigne(sel, "b");
    const visibles = appliquerFiltres(LF, FILTRES, ["envoyee"]);
    expect(selectionVisible(sel, visibles)).toEqual(["b"]);
    expect(etatCaseTout(sel, visibles)).toBe("partielle");
    sel = basculerTout(sel, visibles);
    expect(selectionVisible(sel, visibles)).toEqual(["b", "c"]);
    expect(etatCaseTout(sel, visibles)).toBe("toutes");
    expect(sel.has("a")).toBe(true); // cochée avant le filtre : gardée, mais hors de portée tant qu'elle est cachée
    sel = basculerTout(sel, visibles);
    expect(etatCaseTout(sel, visibles)).toBe("aucune");
    expect([...sel]).toEqual(["a"]);
    expect(basculerLigne(new Set(["a"]), "a").size).toBe(0);
  });
  it("action groupée vers une page : ?ids= ou &ids=", () => {
    expect(hrefAvecIds("/clients/fusion", ["a", "b"])).toBe("/clients/fusion?ids=a,b");
    expect(hrefAvecIds("/x?vue=1", ["a b"])).toBe("/x?vue=1&ids=a%20b");
  });
  it("adresse : lue (clés inconnues ignorées) et écrite sans toucher aux autres paramètres", () => {
    const cols: ColonneTableau[] = [{ cle: "nom", titre: "Nom" }, { cle: "actions", titre: "", triable: false }];
    expect(lireEtatUrl("?tri=nom.desc&q=c%C3%B4t%C3%A9&f=retard,inconnu,retard", cols, FILTRES)).toEqual({ tri: { cle: "nom", sens: "desc" }, q: "côté", filtres: ["retard"] });
    expect(lireEtatUrl("?tri=nom", cols).tri).toEqual({ cle: "nom", sens: "asc" });
    expect(lireEtatUrl("?tri=actions", cols).tri).toBeNull();
    expect(lireEtatUrl("?tri=zzz", cols).tri).toBeNull();
    expect(lireEtatUrl("")).toEqual({ tri: null, q: "", filtres: [] });
    expect(ecrireEtatUrl("?vue=tableau", { tri: { cle: "nom", sens: "desc" }, q: "côté", filtres: ["a", "b"] })).toBe("?vue=tableau&tri=nom.desc&q=c%C3%B4t%C3%A9&f=a%2Cb");
    expect(ecrireEtatUrl("?vue=tableau&tri=nom&q=x&f=a", { tri: null, q: " ", filtres: [] })).toBe("?vue=tableau");
    expect(ecrireEtatUrl("?tri=nom", { tri: null, q: "", filtres: [] })).toBe("");
    // aller-retour
    const s = ecrireEtatUrl("", { tri: { cle: "nom", sens: "asc" }, q: "éric côté", filtres: ["retard"] });
    expect(lireEtatUrl(s, cols, FILTRES)).toEqual({ tri: { cle: "nom", sens: "asc" }, q: "éric côté", filtres: ["retard"] });
  });
});
