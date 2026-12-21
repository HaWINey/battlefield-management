import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { calculerMetre } from "./metre";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { configSceneSchema } from "./scene/schema";
import { convertir, ecartsEstimation, lignesPrevues, mesuresDe, normaliserUnite, operationsDe, refusMiseAJour, CODE_RECETTE_3D, RECETTE_3D, type MateriauLie } from "./estimation-3d";
import { verifierFormule } from "@/lib/estimate/formule";

const scene = configSceneSchema.parse(demoCuisine);
const metre = calculerMetre(scene, null, CATALOGUE_PILOTE);
const ZELLIGE: MateriauLie = { code: "ZELLIGE_BLANC", nom: "Zellige blanc cassé 2,5 x 8", unite: "pi²" };
const PEINTURE: MateriauLie = { code: "PEINTURE_MUR", nom: "Peinture murs", unite: "gallon" };
const liens = new Map<string, MateriauLie | null>([["dosserets/zellige-blanc-casse", ZELLIGE], ["peinture/blanc", PEINTURE], ["planchers/chene-pale", null]]);

describe("choix → estimation (G2)", () => {
  it("recette de fourniture : une ligne de matériau dont la formule s'évalue", () => {
    expect(RECETTE_3D.code).toBe(CODE_RECETTE_3D);
    expect(verifierFormule(RECETTE_3D.lignes[0].quantiteFormule, { quantite: 10 })).toBeNull();
  });

  it("finis liés → lignes avec la quantité à commander ; finis sans produit → « à préciser » + à relier", () => {
    const { lignes, aRelier } = lignesPrevues(metre, scene, liens);
    const dos = lignes.find((l) => l.cle3d === "dosseret")!;
    expect(dos).toMatchObject({ poste: "Dosseret", materiau: ZELLIGE, quantite: 49, unite: "pi²", aPreciser: false });
    expect(mesuresDe(dos)).toEqual({ poste: "Dosseret", materiau: "ZELLIGE_BLANC", quantite: 49, cle3d: "dosseret", fini: "Zellige blanc cassé" });
    // peinture (fixture sans mur d'accent) : 323 pi² + 10 % = 356 pi² × 2 couches ÷ 350 = 2,03 → 3 gallons
    const pei = lignes.find((l) => l.cle3d === "peinture:murs:blanc")!;
    expect(pei).toMatchObject({ quantite: 3, unite: "gallon", aPreciser: false });
    expect(pei.avertissement).toMatch(/converti/);
    const pl = lignes.find((l) => l.cle3d === "plancher")!;
    expect(pl).toMatchObject({ materiau: null, aPreciser: true, quantite: 325, unite: "pi²" });
    expect(mesuresDe(pl).materiau).toBe("");
    expect(aRelier.some((t) => t.startsWith("Plancher : Chêne pâle"))).toBe(true);
    expect(aRelier.some((t) => t.startsWith("Comptoirs : Quartz blanc pur"))).toBe(true);
    // les longueurs de comptoir (pi lin.) ne sont pas des lignes d'estimation
    expect(lignes.some((l) => l.cle3d.endsWith("-lin"))).toBe(false);
  });

  it("unités : normalisation, conversion inconnue signalée", () => {
    expect(normaliserUnite("pi2")).toBe("pi²");
    expect(normaliserUnite("Pi carré")).toBe("pi²");
    expect(normaliserUnite("gal")).toBe("gallon");
    const l = metre.lignes.find((x) => x.cle === "dosseret")!;
    expect(convertir(l, { code: "X", nom: "X", unite: "boîte" })).toMatchObject({ quantite: 49, avertissement: expect.stringMatching(/convertir à la main/) });
  });

  it("écarts : ajout, changement de quantité ou de matériau, retrait, inchangé ; opérations de modifier_estimation", () => {
    const { lignes } = lignesPrevues(metre, scene, liens);
    const dos = lignes.find((l) => l.cle3d === "dosseret")!;
    const existantes = [
      { id: "l1", mesures: { ...mesuresDe(dos), quantite: 40 } },
      { id: "l2", mesures: mesuresDe(lignes.find((l) => l.cle3d === "poignees")!) },
      { id: "l3", mesures: { poste: "Moulures", materiau: "VIEUX", quantite: 3, cle3d: "ancienne" } },
    ];
    const ecarts = ecartsEstimation(lignes, existantes);
    expect(ecarts.find((e) => e.cle3d === "dosseret")).toMatchObject({ genre: "modif", ligneId: "l1", texte: expect.stringContaining("40 → 49 pi²") });
    expect(ecarts.find((e) => e.cle3d === "poignees")).toMatchObject({ genre: "inchange", ligneId: "l2" });
    expect(ecarts.find((e) => e.ligneId === "l3")).toMatchObject({ genre: "retrait" });
    expect(ecarts.find((e) => e.cle3d === "plancher")).toMatchObject({ genre: "ajout", texte: expect.stringContaining("à préciser") });
    const ops = operationsDe(ecarts, "opt");
    expect(ops).toContainEqual({ op: "modifier_ligne", ligne_id: "l1", mesures: mesuresDe(dos) });
    expect(ops).toContainEqual({ op: "supprimer_ligne", ligne_id: "l3" });
    expect(ops.filter((o) => o.op === "ajouter_ligne").every((o) => o.option_id === "opt" && o.recette === CODE_RECETTE_3D)).toBe(true);
    expect(ops.some((o) => o.ligne_id === "l2")).toBe(false);
    // deuxième passage avec les mêmes lignes : rien à changer
    const memes = lignes.map((l, i) => ({ id: `x${i}`, mesures: mesuresDe(l) as Record<string, unknown> }));
    expect(ecartsEstimation(lignes, memes).every((e) => e.genre === "inchange")).toBe(true);
  });

  it("refus : seulement un brouillon (jamais une soumission envoyée, acceptée ou signée)", () => {
    expect(refusMiseAJour({ statut: "CALCULE", statutSoumission: null })).toBeNull();
    expect(refusMiseAJour({ statut: "BROUILLON", statutSoumission: "BROUILLON" })).toBeNull();
    expect(refusMiseAJour({ statut: "VERROUILLE" })).toMatch(/verrouillée/);
    expect(refusMiseAJour({ statut: "CALCULE", statutSoumission: "ENVOYE" })).toMatch(/brouillon/);
    expect(refusMiseAJour({ statut: "CALCULE", statutSoumission: "ACCEPTE" })).toMatch(/accepte/);
  });
});
