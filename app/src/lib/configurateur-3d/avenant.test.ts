import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { choixParDefaut, configSceneSchema } from "./scene/schema";
import { texteChoix } from "./scene/client";
import { comparerScenes } from "./scene/diff";
import { changementsSignature, comparerRecaps, descriptionAvenant, ecartsMetre, texteEcart } from "./avenant";

const scene = configSceneSchema.parse(demoCuisine);

describe("changements après signature → avenant (I6)", () => {
  it("récapitulatifs : modifié, ajouté, retiré", () => {
    expect(comparerRecaps(["Comptoir : Quartz blanc", "Plancher : Chêne pâle"], ["Comptoir : Granit noir", "Dosseret : Zellige"])).toEqual([
      "Comptoir : Quartz blanc → Granit noir", "Dosseret : Zellige (nouveau)", "Plancher : Chêne pâle (retiré)",
    ]);
  });

  it("même version, mêmes choix : rien à signaler", () => {
    const c = choixParDefaut(scene);
    const m = calculerMetre(scene, c, CATALOGUE_PILOTE);
    const r = changementsSignature({ scene: comparerScenes(scene, scene), recapAvant: texteChoix(scene, CATALOGUE_PILOTE, c), recapApres: texteChoix(scene, CATALOGUE_PILOTE, c), metreAvant: m, metreApres: m });
    expect(r.aucun).toBe(true);
  });

  it("nouveau dosseret + mur allongé : choix, plan et écarts du métré, sans prix", () => {
    const avant = choixParDefaut(scene);
    const autreDosseret = CATALOGUE_PILOTE.find((f) => f.famille === "dosserets" && f.cle !== avant.finis.dosseret)!;
    const apres = { ...avant, finis: { ...avant.finis, dosseret: autreDosseret.cle } };
    // la scène modifiée : plafond plus haut (plus de peinture, dosseret au plafond inchangé ici)
    const scene2 = configSceneSchema.parse({ ...demoCuisine, plafond: (demoCuisine as { plafond: number }).plafond + 12 });
    const mA = calculerMetre(scene, avant, CATALOGUE_PILOTE), mB = calculerMetre(scene2, apres, CATALOGUE_PILOTE);
    const r = changementsSignature({
      scene: comparerScenes(scene, scene2), recapAvant: texteChoix(scene, CATALOGUE_PILOTE, avant), recapApres: texteChoix(scene2, CATALOGUE_PILOTE, apres), metreAvant: mA, metreApres: mB,
    });
    expect(r.aucun).toBe(false);
    expect(r.scene[0]).toMatch(/^Plafond : /);
    expect(r.choix.some((l) => l.includes(autreDosseret.nom))).toBe(true);
    const dos = r.metre.find((e) => e.cle.startsWith("dosseret"));
    expect(dos?.finiApres).toBe(autreDosseret.nom);
    expect(r.metre.some((e) => e.cle.startsWith("peinture") && e.ecart > 0)).toBe(true);
    const d = descriptionAvenant(r, { titre: "Cuisine Démo", versionSignee: 4, versionNouvelle: 6 });
    expect(d).toMatch(/version signée 4 → version 6/);
    expect(d).toMatch(/Matériaux \(quantités à commander, à chiffrer\)/);
    expect(d).not.toMatch(/\$/);
    expect(d.length).toBeLessThanOrEqual(2000);
    expect(texteEcart(dos!)).toContain("→");
  });

  it("écarts : lignes inchangées omises", () => {
    const c = choixParDefaut(scene);
    const m = calculerMetre(scene, c, CATALOGUE_PILOTE);
    expect(ecartsMetre(m, m)).toEqual([]);
  });
});
