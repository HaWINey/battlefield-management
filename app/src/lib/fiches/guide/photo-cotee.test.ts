import { describe, expect, it } from "vitest";
import {
  ajouterCote, AUCUNE_COTE, coteEnAttente, deplacerPoint, lireCotes, MAX_COTES, modifierCote, placementCote, poserMesure, serialiserCotes, supprimerCote, validerCotes,
} from "./photo-cotee";

const une = ajouterCote(AUCUNE_COTE, { id: "c1", a: { x: 0.1, y: 0.2 }, b: { x: 0.9, y: 0.2 }, libelle: "Largeur du comptoir" });

describe("cotes sur une photo", () => {
  it("ajoute une cote en attente de mesure", () => {
    expect(une.cotes).toEqual([{ id: "c1", a: { x: 0.1, y: 0.2 }, b: { x: 0.9, y: 0.2 }, mm: null, libelle: "Largeur du comptoir" }]);
    expect(coteEnAttente(une)?.id).toBe("c1");
  });

  it("borne et arrondit les points ; nettoie le libellé", () => {
    const c = ajouterCote(AUCUNE_COTE, { id: "x", a: { x: -0.3, y: 0.123456789 }, b: { x: 1.7, y: 0.5 }, libelle: "  a\n  b  " + "z".repeat(100) });
    expect(c.cotes[0].a).toEqual({ x: 0, y: 0.1235 });
    expect(c.cotes[0].b).toEqual({ x: 1, y: 0.5 });
    expect(c.cotes[0].libelle.startsWith("a b z")).toBe(true);
    expect(c.cotes[0].libelle.length).toBe(60);
  });

  it("refuse points confondus, id en double ou invalide, photo pleine", () => {
    expect(ajouterCote(une, { id: "c2", a: { x: 0.5, y: 0.5 }, b: { x: 0.505, y: 0.5 } })).toBe(une);
    expect(ajouterCote(une, { id: "c1", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } })).toBe(une);
    expect(ajouterCote(une, { id: "a b", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } })).toBe(une);
    let plein = AUCUNE_COTE;
    for (let i = 0; i < MAX_COTES; i++) plein = ajouterCote(plein, { id: `c${i}`, a: { x: 0, y: 0 }, b: { x: 1, y: 1 } });
    expect(plein.cotes).toHaveLength(MAX_COTES);
    expect(ajouterCote(plein, { id: "trop", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } })).toBe(plein);
  });

  it("la prochaine mesure se pose sur la dernière cote en attente", () => {
    let c = ajouterCote(une, { id: "c2", a: { x: 0.1, y: 0.5 }, b: { x: 0.1, y: 0.9 } });
    c = poserMesure(c, 914.4);
    expect(c.cotes.find((x) => x.id === "c2")?.mm).toBe(914);
    expect(coteEnAttente(c)?.id).toBe("c1");
    c = poserMesure(c, 2438);
    expect(coteEnAttente(c)).toBeNull();
    expect(poserMesure(c, 5)).toBe(c);
  });

  it("modifier, déplacer, supprimer", () => {
    let c = modifierCote(une, "c1", { mm: 1200, libelle: "Comptoir" });
    expect(c.cotes[0]).toMatchObject({ mm: 1200, libelle: "Comptoir" });
    c = modifierCote(c, "c1", { mm: -3 });
    expect(c.cotes[0].mm).toBeNull();
    c = deplacerPoint(c, "c1", "b", { x: 0.5, y: 0.6 });
    expect(c.cotes[0].b).toEqual({ x: 0.5, y: 0.6 });
    // Sur l'autre bout : refusé.
    expect(deplacerPoint(c, "c1", "b", { x: 0.1, y: 0.2 }).cotes[0].b).toEqual({ x: 0.5, y: 0.6 });
    expect(supprimerCote(c, "c1").cotes).toEqual([]);
  });

  it("sérialisation JSON stable, aller-retour sans perte", () => {
    const c = modifierCote(une, "c1", { mm: 1200 });
    const s = serialiserCotes(c);
    expect(s).toBe('{"version":1,"cotes":[{"id":"c1","a":{"x":0.1,"y":0.2},"b":{"x":0.9,"y":0.2},"mm":1200,"libelle":"Largeur du comptoir"}]}');
    expect(serialiserCotes(lireCotes(s))).toBe(s);
    expect(serialiserCotes(lireCotes(JSON.parse(s)))).toBe(s);
    // L'ordre des clés reçues ne change rien.
    const melange = { cotes: [{ libelle: "Largeur du comptoir", mm: 1200, b: { y: 0.2, x: 0.9 }, a: { y: 0.2, x: 0.1 }, id: "c1" }], version: 1 };
    expect(serialiserCotes(lireCotes(melange))).toBe(s);
  });

  it("lecture tolérante : écarte ce qui est invalide, jamais d'erreur", () => {
    expect(lireCotes("pas du json")).toEqual(AUCUNE_COTE);
    expect(lireCotes(null)).toEqual(AUCUNE_COTE);
    expect(lireCotes({ cotes: [{ id: "a" }, 3, { id: "b", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }] }).cotes.map((x) => x.id)).toEqual(["b"]);
  });

  it("validation stricte : refuse tout dès qu'une cote est mauvaise", () => {
    expect(validerCotes(JSON.parse(serialiserCotes(une))).ok).toBe(true);
    expect(validerCotes({ cotes: [{ id: "a", a: { x: 0, y: 0 }, b: { x: 1.2, y: 1 }, mm: null, libelle: "" }] })).toEqual({ ok: false, error: "Cote 1 : point hors de la photo." });
    expect(validerCotes({ cotes: [{ id: "a", a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, mm: 12.5, libelle: "" }] }).ok).toBe(false);
    expect(validerCotes({ cotes: [{ id: "a", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }, { id: "a", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }] }).ok).toBe(false);
    expect(validerCotes("x").ok).toBe(false);
    expect(validerCotes({ cotes: Array.from({ length: MAX_COTES + 1 }, (_, i) => ({ id: `c${i}`, a: { x: 0, y: 0 }, b: { x: 1, y: 1 } })) }).ok).toBe(false);
  });

  it("placement du texte : milieu, jamais à l'envers", () => {
    const p = placementCote(une.cotes[0], 1000, 500);
    expect(p).toMatchObject({ mx: 500, my: 100, angleDeg: 0, longueurPx: 800 });
    const inverse = placementCote({ ...une.cotes[0], a: { x: 0.9, y: 0.2 }, b: { x: 0.1, y: 0.2 } }, 1000, 500);
    expect(Math.abs(inverse.angleDeg)).toBe(0);
    const verticale = placementCote({ ...une.cotes[0], a: { x: 0.5, y: 0.9 }, b: { x: 0.5, y: 0.1 } }, 1000, 500);
    expect(Math.abs(verticale.angleDeg)).toBe(90);
  });
});
