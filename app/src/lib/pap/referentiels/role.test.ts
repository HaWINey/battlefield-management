// Plan 18 (porte-à-porte), chantier A, T1.4 : tests de la lecture du rôle d'évaluation (extrait réel de RL23072_2026.xml).
import { describe, expect, it } from "vitest";
import { DecoupeurUnites, codeMunicipaliteEntete, lireLigneIndex, lireUniteRole, matriculeRole, numeroCivique, numeroCouvert, valeursCommunes, voieCorrespond } from "./role";

const UNITE = `<RLUEx>
    <RL0101><RL0101x><RL0101Ax>1650</RL0101Ax><RL0101Ex>CH</RL0101Ex><RL0101Gx>Haut-Fossambault</RL0101Gx></RL0101x></RL0101>
    <RL0104><RL0104A>2782</RL0104A><RL0104B>03</RL0104B><RL0104C>4261</RL0104C><RL0104D>1</RL0104D></RL0104>
    <RL0105A>1000</RL0105A>
    <RL0201>
      <RL0201x><RL0201Ax>NOM FICTIF</RL0201Ax><RL0201Gx>2019-05-01</RL0201Gx><RL0201Hx>1</RL0201Hx></RL0201x>
      <RL0201x><RL0201Gx>2023-12-15</RL0201Gx><RL0201Hx>1</RL0201Hx></RL0201x>
    </RL0201>
    <RL0302A>1862.60</RL0302A><RL0306A>2</RL0306A><RL0307A>2021</RL0307A><RL0307B>R</RL0307B><RL0308A>289.2</RL0308A>
    <RL0311A>3</RL0311A>
    <RL0402A>113000</RL0402A><RL0403A>502000</RL0403A><RL0404A>615000</RL0404A><RL0405A>497000</RL0405A>
  </RLUEx>`;

describe("lireUniteRole", () => {
  it("lit les champs prévus, sans aucun nom", () => {
    const u = lireUniteRole(UNITE);
    expect(u).toEqual({
      matricule: "278203426110000000", utilisation: "1000", anneeConstruction: 2021, nbLogements: 3, etages: 2,
      aireEtagesM2: 289.2, aireTerrainM2: 1862.6, valeur: 615000, valeurTerrain: 113000, valeurBatiment: 502000, dateInscription: "2023-12-15",
      adresses: [{ de: 1650, a: 1650, suffixe: null, voie: "Haut-Fossambault" }],
    });
    expect(JSON.stringify(u)).not.toContain("NOM");
  });
  it("condo : bâtiment et local dans le matricule", () => {
    const b = UNITE.replace("<RL0104D>1</RL0104D>", "<RL0104D>1</RL0104D><RL0104E>5</RL0104E><RL0104F>12</RL0104F>");
    expect(matriculeRole(b)).toBe("278203426110050012");
  });
  it("chiffre autovérificateur absent (Lévis, MRC) → 0, comme dans le RQA", () => {
    expect(matriculeRole("<RL0104A>3904</RL0104A><RL0104B>29</RL0104B><RL0104C>7582</RL0104C>")).toBe("390429758200000000");
  });
  it("matricule illisible → null ; valeurs absentes → null", () => {
    expect(lireUniteRole("<RLUEx><RL0105A>1000</RL0105A></RLUEx>")).toBeNull();
    const u = lireUniteRole(UNITE.replace(/<RL0307A>2021<\/RL0307A>/, "").replace(/<RL0201>[\s\S]*<\/RL0201>/, ""));
    expect(u?.anneeConstruction).toBeNull();
    expect(u?.dateInscription).toBeNull();
  });
});

describe("DecoupeurUnites", () => {
  it("retrouve les blocs coupés n'importe où entre deux morceaux", () => {
    const xml = `<?xml version="1.0"?><RL><RLM01A>23072</RLM01A>${UNITE}${UNITE.replace("2782", "2783")}</RL>`;
    for (const taille of [1, 7, 64, 500, xml.length]) {
      const d = new DecoupeurUnites();
      const blocs: string[] = [];
      for (let i = 0; i < xml.length; i += taille) blocs.push(...d.pousser(xml.slice(i, i + taille)));
      expect(blocs.map((b) => lireUniteRole(b)?.matricule)).toEqual(["278203426110000000", "278303426110000000"]);
    }
  });
  it("en-tête et index", () => {
    expect(codeMunicipaliteEntete("<RL><VERSION>2.6</VERSION><RLM01A>1023</RLM01A>")).toBe("01023");
    expect(lireLigneIndex("23072,Saint-Augustin-de-Desmaures,https://donneesouvertes.affmunqc.net/role/RL23072_2026.xml")).toEqual({
      code: "23072", nom: "Saint-Augustin-de-Desmaures", lien: "https://donneesouvertes.affmunqc.net/role/RL23072_2026.xml",
    });
    expect(lireLigneIndex("﻿01023,Les Îles-de-la-Madeleine,https://mamh.gouv.qc.ca/role/RM01023.xml,2026-06-08 11:14:21")?.code).toBe("01023");
    expect(lireLigneIndex("code géographique,nom du territoire,lien")).toBeNull();
  });
});

describe("correspondance par adresse (logements sans matricule)", () => {
  it("voie du rôle dans la rue du RQA", () => {
    expect(voieCorrespond("Rue Lionel-Groulx", "Lionel-Groulx")).toBe(true);
    expect(voieCorrespond("Chemin du Haut-Fossambault", "Haut-Fossambault")).toBe(true);
    expect(voieCorrespond("Route 138", "Route 138")).toBe(true);
    expect(voieCorrespond("Rue de l'Église", "EGLISE")).toBe(true);
    expect(voieCorrespond("Rue Groulx", "Lionel-Groulx")).toBe(false);
    expect(voieCorrespond("Rue Lionel-Groulx", "")).toBe(false);
  });
  it("numéro civique, plage et suffixe", () => {
    expect(numeroCivique("4922D")).toEqual({ n: 4922, suffixe: "D" });
    expect(numeroCivique("688 1/2")).toEqual({ n: 688, suffixe: "1/2" });
    expect(numeroCouvert({ n: 12, suffixe: null }, { de: 10, a: 14, suffixe: null })).toBe(true);
    expect(numeroCouvert({ n: 4922, suffixe: "D" }, { de: 4922, a: 4922, suffixe: null })).toBe(false);
    expect(numeroCouvert({ n: 4922, suffixe: "D" }, { de: 4922, a: 4922, suffixe: "D" })).toBe(true);
  });
});

describe("valeursCommunes", () => {
  it("garde ce qui est commun à deux condos du même immeuble", () => {
    const a = lireUniteRole(UNITE)!;
    const b = { ...a, matricule: "278203426110010001", valeur: 400000, dateInscription: "2020-01-01" };
    expect(valeursCommunes(a, b)).toMatchObject({ matricule: "AMBIGU", anneeConstruction: 2021, etages: 2, valeur: null, dateInscription: null });
    expect(valeursCommunes(a, a).matricule).toBe(a.matricule);
  });
});
