import { describe, expect, it } from "vitest";
import {
  brouillonPublic, brouillonVide, brouillonVideDeContenu, fusionnerBrouillons, lireBrouillon, MAX_FAVORIS, MAX_NOTES_BROUILLON, memeBrouillon, resumeBrouillon, type BrouillonClient,
} from "./brouillon-client";
import type { Choix } from "./scene/schema";

const c = (finis: Record<string, string>): Choix => ({ variantes: {}, finis, murs: {}, styles: {} }) as Choix;
const b = (x: Partial<BrouillonClient>): BrouillonClient => ({ ...brouillonVide(), ...x });

describe("fusionnerBrouillons (le plus récent par élément)", () => {
  it("garde le choix le plus récent", () => {
    const tel = b({ choix: { valeur: c({ comptoir: "quartz" }), le: 100 } });
    const tab = b({ choix: { valeur: c({ comptoir: "granit" }), le: 200 } });
    expect(fusionnerBrouillons(tel, tab).choix?.valeur.finis).toEqual({ comptoir: "granit" });
    expect(fusionnerBrouillons(tab, tel).choix?.valeur.finis).toEqual({ comptoir: "granit" });
  });

  it("réunit les notes des deux appareils et garde la version la plus récente d'une même note", () => {
    const a = b({ notes: { n1: { point: [1, 2, 3], texte: "Plus de tiroirs", le: 10 }, n2: { point: [0, 0, 0], texte: "Ancien", le: 10 } } });
    const z = b({ notes: { n2: { point: [0, 0, 0], texte: "Corrigé", le: 20 }, n3: { point: [4, 5, 6], texte: "Hotte", le: 15 } } });
    const f = fusionnerBrouillons(a, z);
    expect(Object.keys(f.notes).sort()).toEqual(["n1", "n2", "n3"]);
    expect(f.notes.n2.texte).toBe("Corrigé");
  });

  it("une suppression plus récente gagne (l'autre appareil ne fait pas revenir l'élément)", () => {
    const a = b({ favoris: { "Option A": { libelle: "Option A", choix: c({}), vignette: "", le: 10 } } });
    const z = b({ favoris: { "Option A": { libelle: "Option A", le: 30, supprime: true } } });
    expect(fusionnerBrouillons(a, z).favoris["Option A"].supprime).toBe(true);
    // mais une combinaison regardée de nouveau APRÈS la suppression revient
    const a2 = b({ favoris: { "Option A": { libelle: "Option A", choix: c({}), vignette: "", le: 40 } } });
    expect(fusionnerBrouillons(a2, z).favoris["Option A"].supprime).toBeUndefined();
  });

  it("à égalité de date, la suppression gagne", () => {
    const a = b({ notes: { n1: { point: [1, 1, 1], texte: "x", le: 50 } } });
    const z = b({ notes: { n1: { le: 50, supprime: true } } });
    expect(fusionnerBrouillons(a, z).notes.n1.supprime).toBe(true);
    expect(fusionnerBrouillons(z, a).notes.n1.supprime).toBe(true);
  });

  it("garde la clé de stockage d'une image même si l'appareil a une version plus récente (envoyée)", () => {
    const serveur = b({ images: { i1: { source: "vue", le: 10, cle: "org/abc.jpg" } } });
    const page = b({ images: { i1: { source: "vue", le: 20, envoyee: true } } });
    const f = fusionnerBrouillons(serveur, page);
    expect(f.images.i1).toMatchObject({ envoyee: true, cle: "org/abc.jpg", le: 20 });
    // supprimée : plus de clé
    const sup = fusionnerBrouillons(serveur, b({ images: { i1: { le: 30, supprime: true } } }));
    expect(sup.images.i1).toEqual({ le: 30, supprime: true });
  });

  it("limite les éléments actifs (les plus récents gardés)", () => {
    const notes: BrouillonClient["notes"] = {};
    for (let i = 0; i < MAX_NOTES_BROUILLON + 5; i++) notes[`n${i}`] = { point: [0, 0, 0], texte: `note ${i}`, le: i + 1 };
    const f = fusionnerBrouillons(b({ notes }), brouillonVide());
    expect(Object.keys(f.notes)).toHaveLength(MAX_NOTES_BROUILLON);
    expect(f.notes.n0).toBeUndefined();
  });
});

describe("lireBrouillon (ce qui vient de la page)", () => {
  const maintenant = 1_000_000;
  it("ignore tout ce qui est inattendu sans lever d'exception", () => {
    expect(lireBrouillon(null)).toEqual(brouillonVide());
    expect(lireBrouillon("n'importe quoi")).toEqual(brouillonVide());
    const r = lireBrouillon({
      favoris: { "Option Z": { choix: c({}), le: 1 }, "Option A": { choix: c({}), le: 2, vignette: "javascript:alert(1)" } },
      notes: { "id avec espaces": { point: [0, 0, 0], texte: "x", le: 1 }, ok: { point: [0, 0, Infinity], texte: "x", le: 1 }, vide: { point: [0, 0, 0], texte: "  ", le: 1 }, bon: { point: [1, 2, 3], texte: "  Hotte  ", le: 5, zoneId: "<script>" } },
      images: { i1: { source: "autre", le: 3, cle: "org/vol.jpg", enLigne: true } },
    }, { maintenant });
    expect(Object.keys(r.favoris)).toEqual(["Option A"]);
    expect(r.favoris["Option A"].vignette).toBe("");
    expect(Object.keys(r.notes)).toEqual(["bon"]);
    expect(r.notes.bon).toMatchObject({ texte: "Hotte", zoneId: null });
    // la page ne pose jamais de clé de stockage
    expect(r.images.i1.cle).toBeUndefined();
    expect(r.images.i1.source).toBe("vue");
  });

  it("ramène une date dans le futur à maintenant (un appareil à l'heure avancée ne gagne pas toujours)", () => {
    const r = lireBrouillon({ choix: { valeur: c({}), le: maintenant * 10 } }, { maintenant });
    expect(r.choix?.le).toBe(maintenant);
  });

  it("écarte un choix qui ne colle pas à la scène", () => {
    const r = lireBrouillon({ choix: { valeur: { variantes: { x: "y" } }, le: 5 }, favoris: { "Option A": { choix: { bad: 1 }, le: 5 } } }, { maintenant, verifierChoix: () => null });
    expect(r.choix).toBeNull();
    expect(r.favoris).toEqual({});
  });

  it("coupe une note trop longue et garde 3 combinaisons au plus", () => {
    const r = lireBrouillon({ notes: { n: { point: [0, 0, 0], texte: "a".repeat(900), le: 1 } } }, { maintenant });
    expect(r.notes.n.texte).toHaveLength(500);
    expect(MAX_FAVORIS).toBe(3);
  });

  it("lecture de la base : garde les clés de stockage", () => {
    const r = lireBrouillon({ images: { i1: { source: "realiste", le: 3, cle: "org/x.jpg" } } }, { maintenant, garderCles: true });
    expect(r.images.i1).toEqual({ source: "realiste", le: 3, cle: "org/x.jpg" });
  });
});

describe("version page, comparaison et résumé", () => {
  it("brouillonPublic remplace la clé par enLigne", () => {
    const p = brouillonPublic(b({ images: { i1: { source: "vue", le: 1, cle: "org/x.jpg" }, i2: { source: "vue", le: 2 } } }));
    expect(p.images.i1).toEqual({ source: "vue", le: 1, enLigne: true });
    expect(p.images.i2).toEqual({ source: "vue", le: 2 });
  });

  it("memeBrouillon ignore l'ordre des clés", () => {
    const x = b({ notes: { a: { point: [0, 0, 0], texte: "a", le: 1 }, z: { point: [0, 0, 0], texte: "z", le: 2 } } });
    const y = b({ notes: { z: { le: 2, texte: "z", point: [0, 0, 0] }, a: { texte: "a", point: [0, 0, 0], le: 1 } } });
    expect(memeBrouillon(x, y)).toBe(true);
    expect(memeBrouillon(x, brouillonVide())).toBe(false);
  });

  it("résumé pour l'équipe : nombres seulement", () => {
    const x = b({
      choix: { valeur: c({}), le: 1 },
      favoris: { "Option A": { libelle: "Option A", choix: c({}), le: 1 }, "Option B": { libelle: "Option B", le: 2, supprime: true } },
      notes: { a: { point: [0, 0, 0], texte: "a", le: 1 }, b: { point: [0, 0, 0], texte: "b", le: 1, envoyee: true } },
      images: { i: { source: "vue", le: 1 } },
    });
    expect(resumeBrouillon(x)).toEqual({ favoris: 1, notesNonEnvoyees: 1, imagesNonEnvoyees: 1, choixEnCours: true });
    expect(brouillonVideDeContenu(x)).toBe(false);
    expect(brouillonVideDeContenu(b({ notes: { a: { le: 1, supprime: true } } }))).toBe(true);
  });
});
