import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { appliquerOperations } from "./scene/operations";
import {
  aimanter, apercuOperations, champsDe, cibleDeCle, cleCible, cibleDePioche, contourCible, cotesScene, distancesSurMur, lirePiPo, listeCibles, murRegarde, operationsDe, piPo,
  poTexte, texteDistances, voisinsSurMur,
} from "./scene/mesures";
import type { ConfigScene } from "./scene/schema";
import { validerScene } from "./scene/valider";

const copie = (): ConfigScene => JSON.parse(JSON.stringify(demoCuisine));

describe("saisie en pieds-pouces", () => {
  it.each([
    ["36", 36], ["42.5", 42.5], ["42,5", 42.5], ["3'6\"", 42], ["3' 6\"", 42], ["3'6", 42], ["3 pi 6 po", 42], ["3 pi 6", 42],
    ["3 pieds", 36], ["3'", 36], ["42 1/2", 42.5], ["3' 6 1/2\"", 42.5], ["36 po", 36], ["36\"", 36], ["1/2", 0.5], ["3’ 6”", 42], ["0", 0],
  ])("« %s » = %s po", (t, v) => expect(lirePiPo(t)).toBe(v));
  it.each(["", "abc", "-4", "3/0", "3 pi pi"])("« %s » est refusé", (t) => expect(lirePiPo(t)).toBeNull());
  it("affiche en pieds-pouces et en pouces", () => {
    expect(piPo(42)).toBe(`3' 6"`);
    expect(piPo(42.5)).toBe(`3' 6 1/2"`);
    expect(piPo(8.25)).toBe(`8 1/4"`);
    expect(piPo(212)).toBe(`17' 8"`);
    expect(piPo(36)).toBe(`3' 0"`);
    expect(poTexte(30.5)).toBe("30 1/2 po");
    expect(lirePiPo(piPo(97.375))).toBe(97.375);
  });
});

describe("opération mur.longueur", () => {
  it("allonge le mur de l'évier : le mur du frigo suit avec ses modules, le fond de la salle à manger s'allonge", () => {
    const s = copie();
    const r = appliquerOperations(s, [{ op: "mur.longueur", id: "m-evier", longueur: 220 }]);
    const sc = r.scene as ConfigScene;
    const mur = (id: string) => sc.murs.find((m) => m.id === id)!;
    expect(mur("m-evier").a).toEqual([220, 0]);
    expect(mur("m-frigo").de).toEqual([220, 0]);
    expect(mur("m-frigo").a).toEqual([220, 294]);
    expect(mur("m-sam-fond").de).toEqual([220, 294]);
    expect(mur("m-sam-fond").a).toEqual([70, 294]);
    // les ouvertures du fond gardent leur place dans la pièce (le début du mur a reculé de 8 po)
    const avant = s.murs.find((m) => m.id === "m-sam-fond")!.ouvertures!.map((o) => o.debut);
    expect(mur("m-sam-fond").ouvertures!.map((o) => o.debut)).toEqual(avant.map((d) => d + 8));
    // les coins de la cuisine et de la salle à manger posés sur le mur du frigo suivent
    expect(sc.pieces.find((p) => p.id === "cuisine")!.polygone).toEqual([[0, 0], [220, 0], [220, 175], [0, 175]]);
    expect(sc.pieces.find((p) => p.id === "sam")!.polygone).toEqual([[70, 175], [220, 175], [220, 294], [70, 294]]);
    expect(r.resume[0]).toContain("212 → 220 po");
    expect(r.resume[0]).toContain("m-frigo");
    expect(validerScene(sc).ok).toBe(true);
  });
  it("suivants: false ne touche qu'au mur", () => {
    const r = appliquerOperations(copie(), [{ op: "mur.longueur", id: "m-evier", longueur: 200, suivants: false }]);
    const sc = r.scene as ConfigScene;
    expect(sc.murs.find((m) => m.id === "m-evier")!.a).toEqual([200, 0]);
    expect(sc.murs.find((m) => m.id === "m-frigo")!.de).toEqual([212, 0]);
  });
  it("mur introuvable : erreur claire", () => {
    expect(() => appliquerOperations(copie(), [{ op: "mur.longueur", id: "zzz", longueur: 100 }])).toThrow(/introuvable/);
  });
});

describe("champs et opérations de l'onglet Mesures", () => {
  it("liste murs, ouvertures, armoires, îlot et plafond", () => {
    const l = listeCibles(copie(), null);
    expect(l.find((x) => x.cible.genre === "plafond")).toBeTruthy();
    expect(l.find((x) => x.cible.genre === "mur" && x.cible.id === "m-evier")!.libelle).toContain(`17' 8"`);
    expect(l.some((x) => x.cible.genre === "ouverture" && x.cible.mur === "m-evier")).toBe(true);
    expect(l.find((x) => x.cible.genre === "module" && x.cible.id === "ilot")!.groupe).toBe("Îlot et meubles");
    expect(l.some((x) => x.cible.genre === "module" && x.cible.id === "tabourets")).toBe(false);
    // chaque tabouret et chaque luminaire est un élément à part
    expect(l.filter((x) => x.cible.genre === "objet" && x.cible.id === "tabourets")).toHaveLength(3);
    expect(l.filter((x) => x.cible.genre === "objet" && x.cible.id === "luminaires")).toHaveLength(2);
  });
  it("un seul tabouret déplacé : seule sa position change, résumé lisible, scène valide", () => {
    const s = copie();
    const c = { genre: "objet", id: "tabourets", index: 1 } as const;
    expect(champsDe(s, null, c).map((x) => [x.cle, x.valeur])).toEqual([["x", 98], ["y", 96], ["z", 24]]);
    const r = operationsDe(s, null, c, { x: 104 });
    expect(r.operations).toEqual([{ op: "element.modifier", id: "tabourets", changements: { positions: [[72, 96], [104, 96], [124, 96]] } }]);
    expect(r.resume[0]).toContain("Tabouret 2");
    const a = apercuOperations(s, r.operations);
    expect(a.erreurs).toEqual([]);
    expect(contourCible(a.scene!, null, c)).toHaveLength(12);
  });
  it("luminaire : hauteur du bas pour toute la rangée", () => {
    const r = operationsDe(copie(), null, { genre: "objet", id: "luminaires", index: 0 }, { z: 60 });
    expect(r.operations).toEqual([{ op: "element.modifier", id: "luminaires", changements: { hauteurBas: 60 } }]);
  });
  it("clés d'éléments : aller-retour", () => {
    for (const c of [{ genre: "plafond" }, { genre: "mur", id: "m-evier" }, { genre: "ouverture", mur: "m-evier", index: 1 }, { genre: "module", id: "bas:1" }, { genre: "objet", id: "tab-1", index: 2 }] as const) {
      expect(cibleDeCle(cleCible(c))).toEqual(c);
    }
    expect(cibleDeCle("n'importe")).toBeNull();
  });
  it("armoire élargie : largeur 15 → 18 po, résumé lisible, scène valide si la place est libre", () => {
    const s = copie();
    const champs = champsDe(s, null, { genre: "module", id: "bas-104" });
    expect(champs.find((c) => c.cle === "largeur")!.valeur).toBe(15);
    expect(champs.find((c) => c.cle === "position")!.valeur).toBe(104);
    expect(champs.find((c) => c.cle === "hauteur")!.valeur).toBe(34.5);
    const r = operationsDe(s, null, { genre: "module", id: "bas-104" }, { largeur: 14 });
    expect(r.operations).toEqual([{ op: "element.modifier", id: "bas-104", changements: { de: 104, a: 118 } }]);
    expect(r.resume[0]).toBe("Armoire du bas « bas-104 » : largeur 15 → 14 po");
    expect(apercuOperations(s, r.operations).erreurs).toEqual([]);
  });
  it("chevauchement refusé avec un message clair", () => {
    const s = copie();
    const r = operationsDe(s, null, { genre: "module", id: "bas-104" }, { largeur: 30 });
    const a = apercuOperations(s, r.operations);
    expect(a.erreurs.join(" ")).toMatch(/chevauch/i);
  });
  it("rien de changé = aucune opération", () => {
    expect(operationsDe(copie(), null, { genre: "module", id: "bas-104" }, { largeur: 15 }).operations).toEqual([]);
  });
  it("îlot : longueur, porte-à-faux, position", () => {
    const s = copie();
    const c = { genre: "module" as const, id: "ilot" };
    const champs = champsDe(s, null, c);
    expect(champs.map((x) => x.cle)).toEqual(["largeur", "profondeur", "x", "y", "hauteur", "debord", "debordLateral"]);
    const r = operationsDe(s, null, c, { largeur: 84, debord: 12, x: 60 });
    expect(r.operations[0]).toEqual({ op: "element.modifier", id: "ilot", changements: { w: 84, x: 60, debord: 12 } });
    expect(r.resume[0]).toContain("porte-à-faux 17 → 12 po");
  });
  it("ouverture hors du mur refusée", () => {
    const s = copie();
    const r = operationsDe(s, null, { genre: "ouverture", mur: "m-evier", index: 0 }, { position: 190 });
    expect(r.operations[0]).toEqual({ op: "ouverture.modifier", mur: "m-evier", index: 0, changements: { debut: 190 } });
    expect(apercuOperations(s, r.operations).erreurs.join(" ")).toMatch(/déborde|hors/i);
  });
  it("hauteur des hauts jusqu'au plafond et hauteur du bas", () => {
    const s = copie();
    const r = operationsDe(s, { variantes: { "dessus-comptoir": "armoires" }, finis: {} }, { genre: "module", id: "haut-gauche" }, { hauteur: "plafond", z: 50 });
    expect(r.operations[0]).toEqual({ op: "element.modifier", id: "haut-gauche", changements: { hauteur: "plafond", z: 50 } });
  });
  it("mur et plafond passent par mur.longueur et plafond", () => {
    const s = copie();
    expect(operationsDe(s, null, { genre: "mur", id: "m-evier" }, { longueur: 220 }).operations).toEqual([{ op: "mur.longueur", id: "m-evier", longueur: 220 }]);
    expect(operationsDe(s, null, { genre: "plafond" }, { plafond: 100 }).operations).toEqual([{ op: "plafond", valeur: 100 }]);
  });
  it("un clic sur un mur dans une fenêtre choisit la fenêtre", () => {
    const s = copie();
    expect(cibleDePioche(s, { module: "mur:m-evier", point: [140, 0, 60] })).toEqual({ genre: "ouverture", mur: "m-evier", index: 0 });
    expect(cibleDePioche(s, { module: "mur:m-evier", point: [20, 0, 60] })).toEqual({ genre: "mur", id: "m-evier" });
    expect(cibleDePioche(s, { module: "bas-104", point: [110, 10, 20] })).toEqual({ genre: "module", id: "bas-104" });
    // tabouret : le plus proche du point touché (centre = coin + 7 po)
    expect(cibleDePioche(s, { module: "tabourets", point: [131, 103, 24] })).toEqual({ genre: "objet", id: "tabourets", index: 2 });
  });
});

describe("glisser-déposer : aimantation et distances", () => {
  it("colle au voisin, au coin, sinon au pouce", () => {
    const v = [{ id: "g", de: 0, a: 30 }, { id: "d", de: 60, a: 90 }];
    expect(aimanter(31.4, 15, 120, v)).toEqual({ de: 30, aimant: "voisin" });
    expect(aimanter(44, 15, 120, v)).toEqual({ de: 45, aimant: "voisin" });
    expect(aimanter(104.2, 15, 120, v)).toEqual({ de: 105, aimant: "coin" });
    expect(aimanter(38.6, 15, 120, v)).toEqual({ de: 39, aimant: "pouce" });
  });
  it("distances et chevauchement", () => {
    const v = [{ id: "g", de: 0, a: 30 }, { id: "d", de: 60, a: 90 }];
    const d = distancesSurMur(32, 15, 120, v);
    expect(d).toMatchObject({ voisinGauche: 2, voisinDroit: 13, chevauche: null });
    expect(texteDistances(d)).toBe(`← 2" du voisin · 1' 1" du voisin →`);
    expect(distancesSurMur(50, 15, 120, v).chevauche).toBe("d");
  });
  it("voisins sur le mur de l'évier : les bas seulement pour une armoire du bas", () => {
    const v = voisinsSurMur(copie(), { variantes: { "dessus-comptoir": "armoires" }, finis: {} }, "m-evier", "bas-104");
    expect(v.some((x) => x.id === "haut-gauche")).toBe(false);
    expect(v.some((x) => x.id === "bas-119")).toBe(true);
  });
});

describe("cotes dans la 3D", () => {
  it("longueur des murs partout et modules du mur regardé", () => {
    const s = copie();
    // caméra dans la cuisine qui regarde le mur de l'évier (vers -y)
    const regard = { pos: [106, 150, 60] as [number, number, number], dir: [0, -1] as [number, number] };
    expect(murRegarde(s, null, regard)).toBe("m-evier");
    const c = cotesScene(s, null, regard);
    expect(c.find((x) => x.genre === "mur" && x.texte === `17' 8"`)).toBeTruthy();
    expect(c.filter((x) => x.genre === "module").map((x) => x.texte)).toContain(`1' 3"`);
    expect(c.some((x) => x.genre === "ouverture")).toBe(true);
  });
  it("contour de l'élément choisi (12 arêtes)", () => {
    expect(contourCible(copie(), null, { genre: "module", id: "ilot" })).toHaveLength(12);
    expect(contourCible(copie(), null, { genre: "ouverture", mur: "m-evier", index: 0 })).toHaveLength(12);
  });
});

describe("demande à Claude (app MCP)", () => {
  it("message structuré : configurateur, élément, dimensions, demande, opérations proposées", async () => {
    const { demandeClaude, operationsDe } = await import("./scene/mesures");
    const s = copie();
    const c = { genre: "module" as const, id: "bas-104" };
    const proposition = operationsDe(s, null, c, { position: 100 });
    const t = demandeClaude({ id: "cfg1", titre: "Cuisine", version: 7, scene: s, choix: null, cible: c, texte: "plus large de 6 po", proposition });
    expect(t).toContain("id cfg1, version 7");
    expect(t).toContain("module id « bas-104 »");
    expect(t).toContain("sur le mur « m-evier »");
    expect(t).toContain("largeur 15 po");
    expect(t).toContain("Demande : plus large de 6 po");
    expect(t).toContain('"op":"element.modifier"');
    expect(t).toContain("configurateur_modifier");
  });
});

describe("erreurs de l'aperçu", () => {
  it("armoire qui dépasse du bout du mur : refusée avec un message clair", () => {
    const s = copie();
    const r = operationsDe(s, null, { genre: "module", id: "bas-coin" }, { largeur: 30 });
    const a = apercuOperations(s, r.operations);
    expect(a.erreurs[0]).toMatch(/« bas-coin » dépasse du mur « m-evier »/);
  });
  it("les chevauchements répétés par combinaison de choix sont résumés", async () => {
    const { resumerErreurs } = await import("./scene/mesures");
    const e = ["Les modules « a » et « b » se chevauchent (choix : x=1).", "Les modules « a » et « b » se chevauchent (choix : x=2).", "Autre."];
    expect(resumerErreurs(e)).toEqual(["Les modules « a » et « b » se chevauchent.", "Autre."]);
    expect(resumerErreurs(["1", "2", "3"], 2)).toEqual(["1", "2", "… et 1 autre problème."]);
  });
  it("saisie qui casse la scène : pas de scène à montrer, erreur lisible", () => {
    const s = copie();
    const a = apercuOperations(s, [{ op: "element.modifier", id: "bas-104", changements: { de: 120, a: 110 } }]);
    expect(a.scene).toBeNull();
    expect(a.erreurs.length).toBeGreaterThan(0);
  });
});
