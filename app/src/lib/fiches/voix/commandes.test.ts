import { describe, expect, it } from "vitest";
import { distance, interpreter, libelleCommande } from "./commandes";
import { jetons, lireEntier, lireMesure } from "./nombres";
import { cleCibleVoix, murDeCommande } from "./cibles";

const mm = (texte: string, u: "po" | "mm" = "po") => {
  const c = interpreter(texte, { uniteNue: u });
  return c.type === "mesure" ? c.mm : c;
};

describe("nombres en lettres", () => {
  const n = (s: string) => lireEntier(jetons(s), 0)?.valeur ?? null;
  it.each([
    ["zéro", 0], ["un", 1], ["sept", 7], ["dix-sept", 17], ["vingt et un", 21], ["vingt-deux", 22], ["quarante-deux", 42],
    ["soixante-dix", 70], ["soixante et onze", 71], ["soixante-dix-sept", 77], ["quatre-vingts", 80], ["quatre-vingt-dix-neuf", 99],
    ["cent", 100], ["cent vingt", 120], ["deux cents", 200], ["trois cent quarante-cinq", 345], ["mille", 1000],
    ["mille deux cent vingt", 1220], ["deux mille", 2000], ["neuf mille neuf cent quatre-vingt-dix-neuf", 9999],
    ["1220", 1220], ["1 220", 1220], ["42", 42], ["septante", 70], ["nonante", 90],
  ])("%s → %d", (s, v) => expect(n(s)).toBe(v));
  it("refuse au-delà de 9999 et ce qui n'est pas un nombre", () => {
    expect(n("12000")).toBeNull();
    expect(n("fenêtre")).toBeNull();
  });
  it("deux unités qui se suivent sont deux nombres (« huit deux »)", () => {
    const t = jetons("huit deux");
    expect(lireEntier(t, 0)).toEqual({ valeur: 8, fin: 1 });
  });
});

describe("mesures dictées → mm entiers", () => {
  it.each([
    ["quarante-deux pouces et trois huitièmes", 1076], // 42,375 po
    ["quarante deux pouces et trois huitiemes", 1076], // sans accents ni traits d'union (Whisper)
    ["42 pouces et 3/8", 1076],
    ["42 3/8", 1076],
    ["42 et 3/8", 1076],
    ["huit pieds deux", 2489], // 98 po
    ["8 pieds 2 pouces", 2489],
    ["8'2\"", 2489],
    ["huit pieds deux pouces et demi", 2502],
    ["huit pieds et demi", 2591],
    ["mille deux cent vingt millimètres", 1220],
    ["1 220 mm", 1220],
    ["1220 millimetres", 1220],
    ["deux mètres cinquante", 2500],
    ["un mètre cinq", 1050],
    ["1,5 mètre", 1500],
    ["un virgule cinq mètre", 1500],
    ["quatre-vingt-dix centimètres", 900],
    ["trente pouces et un quart", 768],
    ["trente pouces et trois seizièmes", 767],
    ["trente-six pouces", 914],
    ["dix pieds", 3048],
  ])("%s → %d mm", (s, v) => expect(mm(s)).toBe(v));

  it("nombre nu : lu dans l'unité choisie", () => {
    expect(mm("quarante-deux")).toBe(1067);
    expect(mm("1220", "mm")).toBe(1220);
  });
  it("garde l'unité dite", () => {
    expect(interpreter("8 pieds 2")).toEqual({ type: "mesure", mm: 2489, unite: "pi" });
    expect(interpreter("42")).toEqual({ type: "mesure", mm: 1067, unite: null });
  });
  it("accepte « ça fait » devant et « exactement » après", () => {
    expect(mm("ça fait 36 pouces exactement")).toBe(914);
  });
  it("refuse une phrase où la mesure n'est qu'une partie", () => {
    expect(interpreter("appelle-moi à 42 pouces de la porte").type).toBe("inconnu");
  });
  it("refuse zéro et l'absurde", () => {
    expect(lireMesure(jetons("zéro pouce"))).toBeNull();
  });
});

describe("navigation et annulation", () => {
  it.each(["suivant", "Suivant.", "mur suivant", "mur suivent", "Mur suivante", "prochain", "euh suivant"])("%s → suivant", (s) =>
    expect(interpreter(s)).toEqual({ type: "suivant" }));
  it.each(["précédent", "precedent", "mur précédent", "mur precedant", "retour"])("%s → précédent", (s) =>
    expect(interpreter(s)).toEqual({ type: "precedent" }));
  it.each(["annule", "Annule.", "annuler", "annule ça", "Annulez", "défais"])("%s → annuler", (s) =>
    expect(interpreter(s)).toEqual({ type: "annuler" }));
  it.each(["refais", "refaire", "Rétablis"])("%s → refaire", (s) => expect(interpreter(s)).toEqual({ type: "refaire" }));
  it("aucune annulation sans le mot exact", () => {
    for (const s of ["anule", "a nul", "en nul", "annulation", "annule la fenêtre du mur 3", "Anne-Julie", "refaites tout le mur"]) {
      const c = interpreter(s);
      expect(c.type, s).not.toBe("annuler");
      expect(c.type, s).not.toBe("refaire");
    }
  });
});

describe("cibles", () => {
  it.each([
    ["mur trois", { genre: "mur", numero: 3 }],
    ["Mur 3.", { genre: "mur", numero: 3 }],
    ["mur numéro douze", { genre: "mur", numero: 12 }],
    ["le mur deux", { genre: "mur", numero: 2 }],
    ["plafond", { genre: "plafond" }],
    ["plafond bas", { genre: "plafondBas" }],
    ["le plafond le plus bas", { genre: "plafondBas" }],
    ["diagonale", { genre: "diagonale", numero: null }],
    ["diagonale deux", { genre: "diagonale", numero: 2 }],
    ["hauteur du mur 4", { genre: "hauteurMur", numero: 4 }],
    ["épaisseur du mur un", { genre: "epaisseurMur", numero: 1 }],
    ["plancher", { genre: "plancher" }],
  ])("%s", (s, cible) => expect(interpreter(s)).toEqual({ type: "cible", cible }));
});

describe("éléments", () => {
  it.each([
    ["fenêtre", "FENETRE"], ["fenetre", "FENETRE"], ["Fenêtres.", "FENETRE"], ["une porte", "PORTE"], ["prise", "PRISE"],
    ["prise deux quarante", "PRISE_240"], ["prise 240", "PRISE_240"], ["prise de 240 volts", "PRISE_240"], ["prise deux cent quarante", "PRISE_240"],
    ["drain", "DRAIN"], ["eau", "PLOMBERIE"], ["entrée d'eau", "PLOMBERIE"], ["interrupteur", "INTERRUPTEUR"], ["poutre", "POUTRE"],
    ["calorifère", "RADIATEUR"], ["fenaitre", "FENETRE"],
  ])("%s → %s", (s, genre) => expect(interpreter(s)).toMatchObject({ type: "element", genre }));
  it("avec le mur", () => {
    expect(interpreter("porte sur le mur trois")).toEqual({ type: "element", genre: "PORTE", murNumero: 3 });
    expect(interpreter("fenêtre mur 2")).toEqual({ type: "element", genre: "FENETRE", murNumero: 2 });
  });
});

describe("notes dictées", () => {
  it("garde le texte d'origine, accents compris", () => {
    expect(interpreter("Note : le mur est croche près de la fenêtre.")).toEqual({ type: "note", texte: "le mur est croche près de la fenêtre" });
    expect(interpreter("note, prise à déplacer")).toEqual({ type: "note", texte: "prise à déplacer" });
    expect(interpreter("Euh, note : céramique fissurée")).toEqual({ type: "note", texte: "céramique fissurée" });
  });
  it("note vide : inconnu", () => expect(interpreter("note").type).toBe("inconnu"));
  it("« noter » n'avale pas un mot qui commence pareil", () => expect(interpreter("notaire").type).toBe("inconnu"));
});

describe("divers", () => {
  it("vide et charabia", () => {
    expect(interpreter("")).toEqual({ type: "inconnu", texte: "" });
    expect(interpreter("Merci d'avoir regardé cette vidéo")).toEqual({ type: "inconnu", texte: "Merci d'avoir regardé cette vidéo" });
  });
  it("distance d'édition", () => {
    expect(distance("suivent", "suivant")).toBe(1);
    expect(distance("", "abc")).toBe(3);
    expect(distance("porte", "poutre")).toBe(2);
  });
  it("libellés", () => {
    expect(libelleCommande({ type: "element", genre: "PRISE_240", murNumero: 2 })).toBe("Prise 240 V sur le mur 2");
    expect(libelleCommande({ type: "cible", cible: { genre: "mur", numero: 3 } })).toBe("Mur 3");
  });
});

describe("cibles dites → clés du croquis", () => {
  const M = (mm: number | null) => ({ mm, etat: mm === null ? ("NON_MESUREE" as const) : ("CONFIRMEE" as const) });
  const fiche = {
    murs: [{ ref: "a", direction: "E" as const, longueur: M(1) }, { ref: "b", direction: "S" as const, longueur: M(null) }],
    controles: [{ ref: "d1", deMurRef: "a", aMurRef: "b", longueur: M(5) }, { ref: "d2", deMurRef: "a", aMurRef: "b", longueur: M(null) }],
  };
  it("murs, hauteurs, plafond, diagonales", () => {
    expect(cleCibleVoix(fiche, { genre: "mur", numero: 2 })).toBe("b");
    expect(cleCibleVoix(fiche, { genre: "mur", numero: 7 })).toBeNull();
    expect(cleCibleVoix(fiche, { genre: "hauteurMur", numero: 1 })).toBe("hmur:a");
    expect(cleCibleVoix(fiche, { genre: "plafondBas" })).toBeNull();
    expect(cleCibleVoix({ ...fiche, plafond: { forme: "PENTE", bas: M(null) } }, { genre: "plafondBas" })).toBe("plafondbas");
    expect(cleCibleVoix(fiche, { genre: "diagonale", numero: null })).toBe("diag:d2"); // la première pas encore mesurée
    expect(cleCibleVoix(fiche, { genre: "diagonale", numero: 1 })).toBe("diag:d1");
    expect(cleCibleVoix(fiche, { genre: "plancher" })).toBe("sol:ecart");
  });
  it("mur d'un élément dit", () => {
    expect(murDeCommande(fiche, 1, null)).toBe("a");
    expect(murDeCommande(fiche, null, "b")).toBe("b");
    expect(murDeCommande(fiche, null, "hmur:a")).toBe("a");
    expect(murDeCommande(fiche, null, "plafond")).toBeNull();
  });
});
