import { describe, expect, it } from "vitest";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";
import { cleCroquis, evaluerListe, listeControle, metierDePiece, pointCochable, type ResultatListe } from "./listes-controle";

const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number | null, extra: Partial<MurSaisie> = {}): MurSaisie => ({ ref, direction, longueur: mm === null ? NON_MESUREE : c(mm), ...extra });
const el = (ref: string, type: ElementSaisie["type"], murRef: string | null, x: Partial<ElementSaisie> = {}): ElementSaisie => ({
  ref, type, murRef, position: NON_MESUREE, largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, ...x,
});
const quatreMurs = (l: number | null = 3600) => [mur("m1", "E", l), mur("m2", "S", 3000), mur("m3", "O", 3600), mur("m4", "N", 3000)];
const vide = (type: FicheSaisie["type"], x: Partial<FicheSaisie> = {}): FicheSaisie => ({ type, nom: "P", hauteurPlafond: NON_MESUREE, murs: quatreMurs(null), elements: [], ...x });
const point = (r: ResultatListe, id: string) => r.points.find((p) => p.id === id)!;

describe("métier de la pièce", () => {
  it("cuisine, salle de bain (et lavage), sous-sol, sinon générique", () => {
    expect(metierDePiece("CUISINE")).toBe("CUISINE");
    expect(metierDePiece("SALLE_DE_BAIN")).toBe("SALLE_DE_BAIN");
    expect(metierDePiece("SALLE_DE_LAVAGE")).toBe("SALLE_DE_BAIN");
    expect(metierDePiece("SOUS_SOL")).toBe("SOUS_SOL");
    expect(metierDePiece("CHAMBRE")).toBe("GENERIQUE");
    expect(metierDePiece("INCONNU")).toBe("GENERIQUE");
  });
  it("identifiants uniques dans chaque liste", () => {
    for (const m of ["CUISINE", "SALLE_DE_BAIN", "SOUS_SOL", "GENERIQUE"] as const) {
      const ids = listeControle(m).map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(pointCochable("CUISINE", "panneau")).toBe(true);
    expect(pointCochable("CUISINE", "inexistant")).toBe(false);
  });
});

describe("liste de la cuisine", () => {
  it("fiche vide : tout manque, la prochaine chose = le plafond", () => {
    const r = evaluerListe(vide("CUISINE"));
    expect(point(r, "plafond").statut).toBe("manquant");
    expect(point(r, "murs")).toMatchObject({ statut: "manquant", cible: { sorte: "mur", murRef: "m1" } });
    expect(point(r, "eau")).toMatchObject({ statut: "manquant", cible: { sorte: "nouvelElement", type: "PLOMBERIE" } });
    expect(point(r, "panneau").statut).toBe("a_cocher");
    expect(point(r, "retombee").statut).toBe("a_cocher"); // pas de retombée : la fiche ne peut pas le savoir
    expect(point(r, "fenetres").statut).toBe("fait"); // aucune fenêtre relevée
    expect(r.prochaine?.id).toBe("plafond");
    expect(r.total).toBe(r.faits + r.manquants + r.aCocher);
  });

  it("plafond en pente : la hauteur basse est demandée", () => {
    const r = evaluerListe(vide("CUISINE", { hauteurPlafond: c(2438), plafond: { forme: "PENTE", bas: NON_MESUREE } }));
    expect(point(r, "plafond")).toMatchObject({ statut: "manquant", cible: { sorte: "plafondbas" } });
  });

  it("un élément commencé : vise le champ qui manque", () => {
    const r = evaluerListe(vide("CUISINE", { elements: [el("d", "DRAIN", "m1", { position: c(1000) })] }));
    expect(point(r, "drain")).toMatchObject({ statut: "manquant", cible: { sorte: "element", ref: "d", champ: "hauteurSol" } });
  });

  it("fenêtre sans allège : manquante", () => {
    const r = evaluerListe(vide("CUISINE", { elements: [el("f", "FENETRE", "m1", { position: c(100), largeur: c(900), hauteur: c(1200) })] }));
    expect(point(r, "fenetres")).toMatchObject({ statut: "manquant", cible: { sorte: "element", ref: "f", champ: "hauteurSol" } });
  });

  it("hotte : la sortie de ventilation OU la hotte en place suffit", () => {
    const r = evaluerListe(vide("CUISINE", { elements: [el("h", "HOTTE", "m2", { position: c(500) })] }));
    expect(point(r, "hotte").statut).toBe("fait");
  });

  it("porte d'accès étroite : faite, avec un avertissement", () => {
    const r = evaluerListe(vide("CUISINE", { elements: [el("p", "PORTE", "m3", { largeur: c(700) })] }));
    expect(point(r, "porte-acces")).toMatchObject({ statut: "fait" });
    expect(point(r, "porte-acces").detail).toMatch(/étroit/);
  });

  it("fiche complète + cases cochées : 100 %, rien de prochain", () => {
    const f = vide("CUISINE", {
      hauteurPlafond: c(2438), murs: quatreMurs(3600), plancherEcartMm: 6,
      controles: [{ ref: "d1", deMurRef: "m1", aMurRef: "m3", longueur: c(4686) }, { ref: "d2", deMurRef: "m2", aMurRef: "m4", longueur: c(4686) }],
      elements: [
        el("e", "PLOMBERIE", "m1", { position: c(1500), hauteurSol: c(500) }),
        el("d", "DRAIN", "m1", { position: c(1600), hauteurSol: c(450) }),
        el("v", "VENTILATION", "m2", { position: c(800), hauteurSol: c(2200) }),
        el("p240", "PRISE_240", "m2", { position: c(900), hauteurSol: c(150) }),
        el("r", "RETOMBEE", "m2", { position: c(0), largeur: c(3000), hauteurSol: c(2134), profondeur: c(350) }),
        el("p", "PORTE", "m3", { position: c(100), largeur: c(810), hauteur: c(2032) }),
      ],
    });
    const coches = listeControle("CUISINE").filter((p) => !p.regle || p.id === "gaz").map((p) => p.id);
    const r = evaluerListe(f, coches);
    expect(r.points.filter((p) => p.statut !== "fait" && p.statut !== "coche")).toEqual([]);
    expect(r.pourcentage).toBe(100);
    expect(r.prochaine).toBeNull();
  });

  it("une case cochée ne cache jamais un manque que la fiche voit", () => {
    const r = evaluerListe(vide("CUISINE"), ["plafond"]);
    expect(point(r, "plafond").statut).toBe("manquant");
  });

  it("pourcentage = faits et cochés sur le total", () => {
    const r = evaluerListe(vide("AUTRE"), ["prises", "photos"]);
    // ouvertures (aucune) et fenêtres (aucune) sont faites ; plafond, murs, diagonales, plancher manquent.
    expect(r.faits).toBe(4);
    expect(r.pourcentage).toBe(Math.round((4 / r.total) * 100));
  });

  it("prochaine : un manquant essentiel avec cible passe avant un utile", () => {
    const f = vide("CUISINE", { hauteurPlafond: c(2438), murs: quatreMurs(3600) });
    expect(evaluerListe(f).prochaine?.id).toBe("diagonales");
  });
});

describe("liste de la salle de bain", () => {
  it("drain de la toilette : la note chiffrée de la toilette ou un drain nommé « toilette »", () => {
    const sans = evaluerListe(vide("SALLE_DE_BAIN", { elements: [el("t", "TOILETTE", "m1", { position: c(400) })] }));
    expect(point(sans, "toilette").statut).toBe("fait");
    expect(point(sans, "toilette-drain-mur").statut).toBe("a_cocher");
    const note = evaluerListe(vide("SALLE_DE_BAIN", { elements: [el("t", "TOILETTE", "m1", { position: c(400), note: "drain à 12 po du mur" })] }));
    expect(point(note, "toilette-drain-mur").statut).toBe("fait");
    const drain = evaluerListe(vide("SALLE_DE_BAIN", { elements: [el("dt", "DRAIN", "m1", { position: c(400), nom: "Drain de la toilette" })] }));
    expect(point(drain, "toilette-drain-mur").statut).toBe("fait");
    // Ce drain-là n'est PAS celui de la douche.
    expect(point(drain, "drain-douche")).toMatchObject({ statut: "manquant", cible: { sorte: "nouvelElement", type: "DRAIN", nom: "Drain de douche" } });
  });

  it("fenêtre dans la douche : hauteur exigée ; ailleurs sur le mur : rien", () => {
    const douche = el("d", "DOUCHE", "m1", { position: c(0), largeur: c(1220) });
    const dedans = evaluerListe(vide("SALLE_DE_BAIN", { elements: [douche, el("f", "FENETRE", "m1", { position: c(300), largeur: c(600) })] }));
    expect(point(dedans, "fenetre-douche")).toMatchObject({ statut: "manquant", cible: { ref: "f", champ: "hauteurSol" } });
    const ailleurs = evaluerListe(vide("SALLE_DE_BAIN", { elements: [douche, el("f", "FENETRE", "m1", { position: c(2000), largeur: c(600) })] }));
    expect(point(ailleurs, "fenetre-douche")).toMatchObject({ statut: "fait", detail: "Pas de fenêtre dans la douche" });
    const autreMur = evaluerListe(vide("SALLE_DE_BAIN", { elements: [douche, el("f", "FENETRE", "m2", { position: c(300), largeur: c(600) })] }));
    expect(point(autreMur, "fenetre-douche").statut).toBe("fait");
  });

  it("ventilateur manquant : à ajouter", () => {
    expect(point(evaluerListe(vide("SALLE_DE_BAIN")), "ventilateur")).toMatchObject({ statut: "manquant", cible: { sorte: "nouvelElement", type: "VENTILATION" } });
  });
});

describe("liste du sous-sol", () => {
  it("poutre relevée sans hauteur libre : manquante ; aucune : à cocher", () => {
    expect(point(evaluerListe(vide("SOUS_SOL")), "poutres").statut).toBe("a_cocher");
    const r = evaluerListe(vide("SOUS_SOL", { elements: [el("p", "POUTRE", "m1", { position: c(0), largeur: c(3600) })] }));
    expect(point(r, "poutres")).toMatchObject({ statut: "manquant", cible: { ref: "p", champ: "hauteurSol" } });
  });
  it("mur de fondation identifié = fait", () => {
    const r = evaluerListe(vide("SOUS_SOL", { murs: [mur("m1", "E", null, { nature: "FONDATION" }), ...quatreMurs(null).slice(1)] }));
    expect(point(r, "fondation").statut).toBe("fait");
  });
  it("demi-mur sans hauteur : vise la hauteur du mur", () => {
    const r = evaluerListe(vide("SOUS_SOL", { murs: [mur("m1", "E", 1000, { genre: "DEMI" }), mur("m2", "S", 3000), mur("m3", "O", 1000), mur("m4", "N", 3000)] }));
    expect(point(r, "murs")).toMatchObject({ statut: "manquant", cible: { sorte: "hauteurMur", murRef: "m1" } });
  });
});

describe("clé de cible du croquis", () => {
  it("donne la clé connue du tableau blanc, sinon null", () => {
    expect(cleCroquis({ sorte: "plafond" })).toBe("plafond");
    expect(cleCroquis({ sorte: "plafondbas" })).toBe("plafondbas");
    expect(cleCroquis({ sorte: "plancher" })).toBe("sol:ecart");
    expect(cleCroquis({ sorte: "mur", murRef: "m1" })).toBe("m1");
    expect(cleCroquis({ sorte: "hauteurMur", murRef: "m1" })).toBe("hmur:m1");
    expect(cleCroquis({ sorte: "diagonale" })).toBeNull();
    expect(cleCroquis({ sorte: "nouvelElement", type: "DRAIN" })).toBeNull();
  });
});
