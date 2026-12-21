import { describe, expect, it } from "vitest";
import type { FicheSaisie, Mesure } from "../types";
import { NON_MESUREE } from "../types";
import { calculerPlan } from "../geometrie";
import { ficheSansClient, fuitesClient, textesDe, type InfosClient } from "./plan-sans-client";
import { exporterDxf } from "../sorties/dxf";
import { csvMurs, csvOuvertures, csvElements } from "../sorties/tableur";

const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });

const CLIENT: InfosClient = {
  noms: ["Johanne Bergeron-Lapointe"],
  telephones: ["418 555-7788"],
  courriels: ["johanne.b@exemple.test"],
  adresses: ["1234, rue des Érables, Québec G1A 1A1"],
};

/** Une fiche où quelqu'un a écrit des infos du client PARTOUT où il y a du texte libre. */
const FICHE: FicheSaisie = {
  type: "CUISINE",
  nom: "Cuisine chez Johanne Bergeron-Lapointe",
  notes: "Appeler au 418 555-7788 avant de venir ; courriel johanne.b@exemple.test ; 1234 rue des Érables",
  hauteurPlafond: C(2438),
  murs: [
    { ref: "cmA1", direction: "E", longueur: C(4000), nom: "Mur Bergeron", note: "voisin du 1234 rue des Érables" },
    { ref: "cmA2", direction: "S", longueur: C(3000), nom: null, note: "tél. 4185557788" },
    { ref: "cmA3", direction: "O", longueur: C(4000), genre: "DEMI", hauteur: C(1067), statut: "A_DEMOLIR", nature: "CLOISON", aplombMm: 4 },
    { ref: "cmA4", direction: "N", longueur: C(3000), flecheMm: null },
  ],
  elements: [
    { ref: "cmE1", type: "FENETRE", nom: "Fenêtre de Johanne", murRef: "cmA1", position: C(1500), largeur: C(1000), profondeur: NON_MESUREE, hauteur: C(1200), hauteurSol: C(1000), note: "johanne.b@exemple.test" },
    { ref: "cmE2", type: "EVIER", nom: null, murRef: "cmA1", position: NON_MESUREE, relation: "CENTRE_SUR", referenceRef: "cmE1", largeur: C(760), profondeur: C(610), hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, note: "Mme Bergeron-Lapointe veut un évier double" },
  ],
  controles: [{ ref: "cmC1", deMurRef: "cmA1", aMurRef: "cmA3", longueur: C(5000), note: "prise par Johanne Bergeron-Lapointe" }],
  plafond: { forme: "PLAT", bas: NON_MESUREE },
  plancherEcartMm: 5,
};

describe("ficheSansClient", () => {
  const neutre = ficheSansClient(FICHE);

  it("aucune info du client ne passe, nulle part (texte libre, notes, noms)", () => {
    expect(fuitesClient(FICHE, CLIENT).length).toBeGreaterThan(0); // le garde-fou voit bien la fiche d'origine
    expect(fuitesClient(neutre, CLIENT)).toEqual([]);
    // Liste blanche : les seules chaînes restantes sont des énumérations ou des refs neutres.
    for (const t of textesDe(neutre)) expect(t).toMatch(/^([A-Z_]+|m\d+|e\d+|c\d+|Cuisine)$/);
  });

  it("garde toutes les mesures, les propriétés des murs et les liens, avec des refs neutres", () => {
    expect(neutre.nom).toBe("Cuisine");
    expect(neutre.notes).toBeNull();
    expect(neutre.murs.map((m) => m.ref)).toEqual(["m1", "m2", "m3", "m4"]);
    expect(neutre.murs[2]).toMatchObject({ genre: "DEMI", hauteur: { mm: 1067 }, statut: "A_DEMOLIR", nature: "CLOISON", aplombMm: 4, nom: null, note: null });
    expect(neutre.elements[1]).toMatchObject({ murRef: "m1", referenceRef: "e1", relation: "CENTRE_SUR", nom: null, note: null });
    expect(neutre.controles).toEqual([{ ref: "c1", deMurRef: "m1", aMurRef: "m3", longueur: { mm: 5000, etat: "CONFIRMEE" }, note: null }]);
    expect(neutre.plancherEcartMm).toBe(5);
    // Même plan, au millimètre.
    const a = calculerPlan(FICHE), b = calculerPlan(neutre);
    expect(b.murs.map((m) => m.longueurMm)).toEqual(a.murs.map((m) => m.longueurMm));
    expect(b.elements.map((e) => e.positionMm)).toEqual(a.elements.map((e) => e.positionMm));
  });

  it("un titre fourni qui contient le client est attrapé par le garde-fou", () => {
    expect(fuitesClient(ficheSansClient(FICHE, { titre: "Cuisine Bergeron-Lapointe" }), CLIENT)).toContain("nom du client");
  });

  it("les sorties faites depuis la copie neutre (DXF, CSV) ne contiennent rien du client", () => {
    const sorties = [exporterDxf(neutre), csvMurs(neutre), csvOuvertures(neutre), csvElements(neutre)];
    for (const s of sorties) expect(fuitesClient(s, CLIENT)).toEqual([]);
    // Et la même chose depuis la fiche d'origine en fuit bien (le test sait voir une fuite).
    expect(fuitesClient(csvMurs(FICHE), CLIENT).length).toBeGreaterThan(0);
  });
});
