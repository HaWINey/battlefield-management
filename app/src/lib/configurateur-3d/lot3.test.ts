import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { appliquerOperations } from "./scene/operations";
import { stylesClient, texteChoix, verifierChoixClient } from "./scene/client";
import { choixParDefaut, completerChoix, configSceneSchema, type ConfigScene } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { rugositePeinture } from "./scene/styles";
import { GABARITS_INTEGRES } from "./gabarits";

const demoAvecStyles = (): ConfigScene => configSceneSchema.parse(
  appliquerOperations(demoCuisine, [
    { op: "style.offrir", style: "finitionPeinture", defaut: "velours" },
    { op: "style.offrir", style: "formePoignees", defaut: "barre" },
  ]).scene,
);

describe("styles (finition de peinture, forme des poignées)", () => {
  it("une scène sans styles garde l'aspect d'origine et n'offre rien au client", () => {
    const s = configSceneSchema.parse(demoCuisine);
    expect(stylesClient(s)).toEqual([]);
    expect(choixParDefaut(s).styles).toBeUndefined();
  });
  it("style.offrir : défaut, choix du client vérifié, texte du récapitulatif", () => {
    const s = demoAvecStyles();
    expect(validerScene(s).ok).toBe(true);
    expect(choixParDefaut(s).styles).toEqual({ finitionPeinture: "velours", formePoignees: "barre" });
    const c = verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { formePoignees: "bouton" } });
    expect(c?.styles?.formePoignees).toBe("bouton");
    expect(verifierChoixClient(s, CATALOGUE_PILOTE, { styles: { formePoignees: "licorne" } })).toBeNull();
    expect(texteChoix(s, CATALOGUE_PILOTE, c!)).toContain("Forme des poignées : Bouton");
  });
  it("completerChoix ignore un style non offert", () => {
    const s = configSceneSchema.parse(demoCuisine);
    expect(completerChoix(s, { styles: { formePoignees: "bouton" } }).styles).toBeUndefined();
  });
  it("valeur inconnue refusée par l'opération", () => {
    expect(() => appliquerOperations(demoCuisine, [{ op: "style.offrir", style: "formePoignees", defaut: "triangle" }])).toThrow(/valeur inconnue/);
  });
  it("rugosité : mat = celle d'avant (0,92)", () => {
    expect(rugositePeinture("mat")).toBe(0.92);
    expect(rugositePeinture(undefined)).toBeNull();
  });
  it("les gabarits intégrés offrent les styles", () => {
    // 5 styles + 7 réglages de céramique + 9 luminaires et assises + 6 éclairage des armoires + 10 moulures + 8 finis et
    // équipements (fini du carreau, évier, robinet, électros) (+ type d'armoire de coin pour les cuisines en L et en U)
    // salles de bain (C7) : leurs propres options (douche, vanité…) ; voir salle-de-bain.test.ts
    for (const g of GABARITS_INTEGRES.filter((x) => x.piece !== "salle de bain")) expect(stylesClient(g.scene()).length).toBe(g.id === "cuisine-l-ilot" || g.id === "cuisine-u" ? 46 : 45);
  });
});

describe("comparer deux versions", () => {
  it("liste les changements lisibles et rien quand c'est identique", async () => {
    const { comparerScenes } = await import("./scene/diff");
    const a = configSceneSchema.parse(demoCuisine);
    expect(comparerScenes(a, a)).toEqual([]);
    const b = configSceneSchema.parse(appliquerOperations(demoCuisine, [
      { op: "ouverture.retirer", mur: "m-evier", index: 0 },
      { op: "zone.defaut", zone: "cuisson", variante: "cuisiniere" },
      { op: "element.retirer", id: "table" },
      { op: "plafond", valeur: 100 },
    ]).scene);
    const d = comparerScenes(a, b);
    expect(d).toContain("Plafond : 96 → 100 po");
    expect(d.some((x) => x.startsWith("Mur « m-evier » modifié : ouvertures"))).toBe(true);
    expect(d).toContain("Zone « cuisson » : defaut plaque → cuisiniere");
    expect(d).toContain("Élément « table » retiré");
  });
});

describe("suivi du client", () => {
  it("fusionne les incréments, ignore ce qui est inattendu, borne les valeurs", async () => {
    const { fusionnerSuivi, resumeSuivi } = await import("./suivi");
    let s = fusionnerSuivi({}, { secondes: 30, nouvelleSession: true, essais: { "zone:cuisson:cuisiniere": 2, "fini:comptoir:quartz-noir": 1, "<script>": 5, "vue:cuisine": 3, plan: 1, "zone:x:y": -4 } });
    s = fusionnerSuivi(s, { secondes: 99999, essais: { "zone:cuisson:cuisiniere": 1 } });
    expect(s.essais).toEqual({ "zone:cuisson:cuisiniere": 3, "fini:comptoir:quartz-noir": 1, "vue:cuisine": 3, plan: 1 });
    expect(s.secondes).toBe(1830);
    expect(s.sessions).toBe(1);
    const r = resumeSuivi(configSceneSchema.parse(demoCuisine), CATALOGUE_PILOTE, s);
    expect(r.lignes).toContain("Cuisson (hotte cheminée en inox) : Cuisinière (four non intégré) (3)");
    expect(r.lignes).toContain("Comptoirs : Quartz noir (1)");
    expect(r.minutes).toBe(30.5);
  });
});
