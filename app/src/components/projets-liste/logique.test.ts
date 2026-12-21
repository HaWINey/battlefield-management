import { describe, expect, it } from "vitest";
import { ETAPES, LIBELLE_ETAPE } from "@/lib/projects/tableau";
import {
  ETAPES_LISTE, LIBELLE_ETAPE_LISTE, TRI_DEFAUT, barreFrise, cetteSemaine, chargeParJour, cibleDepot, colonnesKanban, debutFriseDefaut, ecartJours, lignesCsv,
  lirePrefs, lundiDe, projetsFrise, raccourciPour, trierProjets, triSuivant, versCsv, type LigneProjet,
} from "./logique";

const ligne = (o: Partial<LigneProjet> = {}): LigneProjet => ({
  id: "p", name: "Projet", clientName: "Client", status: "PLANIFIE", paye: false, updatedAt: "2026-11-01T00:00:00.000Z", dateDebut: null, dateFin: null, responsable: null,
  etape: "A_PLANIFIER", libelleEtape: "À planifier", avancee: 0, prochaine: null, alertes: [], revenuHT: null, coutPrevu: null, margePrevue: null, ...o,
});

describe("étapes de la liste", () => {
  it("copie exacte des étapes de lib/projects/tableau.ts", () => {
    expect([...ETAPES_LISTE]).toEqual([...ETAPES]);
    expect(LIBELLE_ETAPE_LISTE).toEqual(LIBELLE_ETAPE);
  });
});

describe("tri", () => {
  const a = ligne({ id: "a", name: "Béton", status: "TERMINE", etape: "PAYE", dateDebut: "2026-12-05T00:00:00.000Z", revenuHT: 5000 });
  const b = ligne({ id: "b", name: "allée", status: "EN_COURS", etape: "EN_CHANTIER", dateDebut: null, revenuHT: 0 });
  const c = ligne({ id: "c", name: "Cuisine", status: "PLANIFIE", etape: "DEPOT_ATTENDU", dateDebut: "2026-12-01T00:00:00.000Z", revenuHT: 12000, updatedAt: "2026-11-20T00:00:00.000Z" });
  const ids = (r: LigneProjet[]) => r.map((x) => x.id);

  it("par défaut : en cours, planifiés, puis terminés", () => expect(ids(trierProjets([a, b, c], TRI_DEFAUT))).toEqual(["b", "c", "a"]));
  it("nom sans tenir compte des majuscules ni des accents", () => {
    expect(ids(trierProjets([a, b, c], { cle: "nom", sens: "asc" }))).toEqual(["b", "a", "c"]);
    expect(ids(trierProjets([a, b, c], { cle: "nom", sens: "desc" }))).toEqual(["c", "a", "b"]);
  });
  it("étape dans l'ordre du chantier", () => expect(ids(trierProjets([a, b, c], { cle: "etape", sens: "asc" }))).toEqual(["c", "b", "a"]));
  it("dates et vente : valeurs absentes toujours en bas", () => {
    expect(ids(trierProjets([a, b, c], { cle: "debut", sens: "asc" }))).toEqual(["c", "a", "b"]);
    expect(ids(trierProjets([a, b, c], { cle: "debut", sens: "desc" }))).toEqual(["a", "c", "b"]);
    expect(ids(trierProjets([a, b, c], { cle: "vente", sens: "desc" }))).toEqual(["c", "a", "b"]);
  });
  it("n'altère pas l'entrée ; clics successifs sur un en-tête", () => {
    const entree = [a, b, c];
    trierProjets(entree, { cle: "nom", sens: "asc" });
    expect(ids(entree)).toEqual(["a", "b", "c"]);
    expect(triSuivant(TRI_DEFAUT, "nom")).toEqual({ cle: "nom", sens: "asc" });
    expect(triSuivant({ cle: "nom", sens: "asc" }, "nom")).toEqual({ cle: "nom", sens: "desc" });
    expect(triSuivant({ cle: "nom", sens: "desc" }, "nom")).toEqual(TRI_DEFAUT);
    expect(triSuivant({ cle: "nom", sens: "desc" }, "fin")).toEqual({ cle: "fin", sens: "asc" });
  });
});

describe("cette semaine", () => {
  it("début ou fin dans les 7 jours, aujourd'hui compris", () => {
    expect(cetteSemaine({ dateDebut: "2026-12-01T00:00:00.000Z", dateFin: null }, "2026-11-30")).toBe(true);
    expect(cetteSemaine({ dateDebut: "2026-11-20", dateFin: "2026-11-30" }, "2026-11-30")).toBe(true);
    expect(cetteSemaine({ dateDebut: "2026-12-07", dateFin: "2026-12-20" }, "2026-11-30")).toBe(true);
    expect(cetteSemaine({ dateDebut: "2026-12-08", dateFin: "2026-12-20" }, "2026-11-30")).toBe(false);
    expect(cetteSemaine({ dateDebut: "2026-11-01", dateFin: "2026-11-29" }, "2026-11-30")).toBe(false);
    expect(cetteSemaine({ dateDebut: null, dateFin: null }, "2026-11-30")).toBe(false);
  });
});

describe("préférences gardées", () => {
  const F = ["tous", "miens", "semaine"];
  it("valeurs valides relues, le reste retombe sur le défaut", () => {
    expect(lirePrefs(JSON.stringify({ vue: "frise", filtre: "semaine", tri: { cle: "fin", sens: "desc" } }), F)).toEqual({ vue: "frise", filtre: "semaine", tri: { cle: "fin", sens: "desc" } });
    expect(lirePrefs(JSON.stringify({ vue: "carte", filtre: "inconnu", tri: { cle: "x" } }), F)).toEqual({ vue: "tableau", filtre: "tous", tri: TRI_DEFAUT });
    expect(lirePrefs("{pas du json", F).vue).toBe("tableau");
    expect(lirePrefs(null, F).filtre).toBe("tous");
  });
});

describe("vue par étape : dépôt d'une carte", () => {
  const p = ligne({ name: "Patio", status: "PLANIFIE", etape: "PRET" });
  it("colonnes qui ont un sens", () => {
    expect(cibleDepot(p, "EN_CHANTIER")).toMatchObject({ type: "statut", statut: "EN_COURS", confirmer: false });
    expect(cibleDepot(p, "A_FACTURER")).toMatchObject({ type: "statut", statut: "TERMINE" });
    expect(cibleDepot(p, "EN_PAUSE")).toMatchObject({ type: "statut", statut: "EN_PAUSE" });
    expect(cibleDepot(p, "ANNULE")).toMatchObject({ type: "statut", statut: "ANNULE", confirmer: true });
    expect(cibleDepot(p, "PAYE")).toMatchObject({ type: "paye", terminerAussi: true });
    expect(cibleDepot(ligne({ status: "TERMINE", etape: "A_ENCAISSER" }), "PAYE")).toMatchObject({ type: "paye", terminerAussi: false });
  });
  it("colonnes calculées et même colonne : rien", () => {
    for (const c of ["A_PLANIFIER", "DEPOT_ATTENDU", "DATE_A_CONFIRMER", "MATERIEL_A_COMMANDER", "PRET", "A_CLOTURER", "A_ENCAISSER"]) expect(cibleDepot(p, c)).toBeNull();
    expect(cibleDepot(p, "PRET")).toBeNull();
    // Déjà en cours mais affiché « à clôturer » : le remettre « en chantier » ne changerait rien.
    expect(cibleDepot(ligne({ status: "EN_COURS", etape: "A_CLOTURER" }), "EN_CHANTIER")).toBeNull();
  });
  it("colonnes dans l'ordre, vides repérées, déposables marquées", () => {
    const cols = colonnesKanban([p, ligne({ id: "x", etape: "EN_CHANTIER" })]);
    expect(cols.map((c) => c.etape)).toEqual([...ETAPES_LISTE]);
    expect(cols.find((c) => c.etape === "PRET")).toMatchObject({ vide: false, deposable: false });
    expect(cols.find((c) => c.etape === "EN_CHANTIER")).toMatchObject({ vide: false, deposable: true });
    expect(cols.find((c) => c.etape === "PAYE")).toMatchObject({ vide: true, deposable: true });
  });
});

describe("frise", () => {
  it("jours sans décalage de fuseau, lundi de la semaine", () => {
    expect(ecartJours("2026-11-30", "2026-12-07")).toBe(7);
    expect(ecartJours("2026-03-01", "2026-03-15")).toBe(14); // passage à l'heure d'été
    expect(lundiDe("2026-12-03")).toBe("2026-11-30");
    expect(lundiDe("2026-11-30")).toBe("2026-11-30");
    expect(lundiDe("2026-12-06")).toBe("2026-11-30");
    expect(debutFriseDefaut("2026-12-03")).toBe("2026-11-23");
  });
  it("barre : position, coupures aux bords, hors fenêtre", () => {
    const F = "2026-11-30";
    expect(barreFrise({ dateDebut: "2026-12-02T00:00:00.000Z", dateFin: "2026-12-04T00:00:00.000Z" }, F, 56)).toEqual({ debut: 2, jours: 3, coupeAvant: false, coupeApres: false });
    expect(barreFrise({ dateDebut: "2026-11-20", dateFin: "2026-12-01" }, F, 56)).toEqual({ debut: 0, jours: 2, coupeAvant: true, coupeApres: false });
    expect(barreFrise({ dateDebut: "2027-01-20", dateFin: "2027-03-01" }, F, 56)).toEqual({ debut: 51, jours: 5, coupeAvant: false, coupeApres: true });
    expect(barreFrise({ dateDebut: "2026-12-10", dateFin: null }, F, 56)).toEqual({ debut: 10, jours: 1, coupeAvant: false, coupeApres: false });
    expect(barreFrise({ dateDebut: "2026-12-10", dateFin: "2026-12-01" }, F, 56)).toMatchObject({ jours: 1 });
    expect(barreFrise({ dateDebut: "2026-10-01", dateFin: "2026-11-29" }, F, 56)).toBeNull();
    expect(barreFrise({ dateDebut: "2027-02-01", dateFin: null }, F, 56)).toBeNull();
    expect(barreFrise({ dateDebut: null, dateFin: "2026-12-01" }, F, 56)).toBeNull();
  });
  it("chevauchements comptés par jour ; actifs seulement, sans date à part", () => {
    const rows = [ligne({ id: "1", dateDebut: "2026-11-30", dateFin: "2026-12-02" }), ligne({ id: "2", dateDebut: "2026-12-02", dateFin: "2026-12-03" })];
    expect(chargeParJour(rows, "2026-11-30", 5)).toEqual([1, 1, 2, 1, 0]);
    const f = projetsFrise([...rows, ligne({ id: "3", status: "TERMINE", dateDebut: "2026-11-01" }), ligne({ id: "4" })]);
    expect(f.dates.map((r) => r.id)).toEqual(["1", "2"]);
    expect(f.sansDate.map((r) => r.id)).toEqual(["4"]);
  });
});

describe("export CSV", () => {
  const p = ligne({
    name: 'Cuisine "Tremblay"; phase 1', clientName: "=HYPERLINK(1)", status: "EN_COURS", libelleEtape: "En chantier", avancee: 40, dateDebut: "2026-12-01T00:00:00.000Z",
    responsable: "Jean Exemple", prochaine: { texte: "Commander le matériel", echeance: "2026-12-03", urgent: false }, alertes: ["Dépôt non reçu", "1 achat en retard"], revenuHT: 12345.5, coutPrevu: 9000, margePrevue: 3345.5,
  });
  it("colonnes des finances seulement pour les finances", () => {
    expect(lignesCsv([p], false)[0]).not.toContain("Vente HT");
    const l = lignesCsv([p], true);
    expect(l[0].slice(-3)).toEqual(["Vente HT", "Coût prévu", "Marge prévue"]);
    expect(l[1]).toEqual(['Cuisine "Tremblay"; phase 1', "=HYPERLINK(1)", "En cours", "En chantier", "40", "2026-12-01", "", "Jean Exemple", "Commander le matériel", "2026-12-03", "Dépôt non reçu | 1 achat en retard", "12345,50", "9000,00", "3345,50"]);
  });
  it("BOM, « ; », guillemets doublés, formules neutralisées", () => {
    const t = versCsv(lignesCsv([p], false));
    expect(t.startsWith("﻿Projet;Client;Statut")).toBe(true);
    expect(t).toContain('"Cuisine ""Tremblay""; phase 1";\'=HYPERLINK(1);En cours');
    expect(t.endsWith("\r\n")).toBe(true);
    expect(versCsv([["-12,50", "-x"]])).toBe("﻿-12,50;'-x\r\n");
  });
});

describe("raccourcis", () => {
  it("touches reconnues hors des champs, jamais avec Ctrl / ⌘ / Alt", () => {
    expect(raccourciPour({ key: "/" }, false)).toBe("recherche");
    expect(raccourciPour({ key: "n" }, false)).toBe("nouveau");
    expect(raccourciPour({ key: "Escape" }, false)).toBe("echap");
    expect(raccourciPour({ key: "Delete" }, false)).toBe("supprimer");
    expect(raccourciPour({ key: "?" }, false)).toBe("aide");
    expect(raccourciPour({ key: "n" }, true)).toBeNull();
    expect(raccourciPour({ key: "Delete" }, true)).toBeNull();
    expect(raccourciPour({ key: "n", ctrlKey: true }, false)).toBeNull();
    expect(raccourciPour({ key: "x" }, false)).toBeNull();
  });
});
