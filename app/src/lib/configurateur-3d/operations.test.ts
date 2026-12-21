import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { appliquerOperations, ErreurOperation } from "./scene/operations";
import { configSceneSchema, type ConfigScene } from "./scene/schema";
import { validerScene } from "./scene/valider";
import { vueLaPlusTouchee, vuesParDefaut } from "./scene/vues";

const copie = (): ConfigScene => JSON.parse(JSON.stringify(demoCuisine));

/** Coquille avec les erreurs du pilote (annexe A), corrigée seulement par des opérations. */
function coquilleFautive(): ConfigScene {
  const s = copie();
  const mur = (id: string) => s.murs.find((m) => m.id === id)!;
  mur("m-evier").ouvertures!.push({ type: "passage", debut: 20, largeur: 30, hauteur: 80 }); // note 1
  mur("m-gauche").ouvertures![2].debut = 100; // note 2 : ouverture de l'escalier au mauvais endroit
  const esc = s.elementsFixes.find((e) => e.id === "esc-descend") as { direction: string };
  esc.direction = "y+"; // note 4 : escalier qui descend dans le mauvais sens
  mur("m-sdb").ouvertures![0].type = "passage"; // note 6 : porte de la salle de bain ouverte
  mur("m-sam-fond").z1 = 48; // note 9 : murs coupés à mi-hauteur
  (s.elementsFixes.find((e) => e.id === "hotte") as { de: number; a: number }).de = 89; // note 10
  (s.elementsFixes.find((e) => e.id === "hotte") as { de: number; a: number }).a = 119;
  return s;
}

describe("opérations (configurateur_modifier)", () => {
  it("rejoue les notes du pilote Démo et retombe exactement sur la scène validée", () => {
    const r = appliquerOperations(coquilleFautive(), [
      { op: "ouverture.retirer", mur: "m-evier", index: 1 },
      { op: "ouverture.modifier", mur: "m-gauche", index: 2, changements: { debut: 135 } },
      { op: "element.modifier", id: "esc-descend", changements: { direction: "y-" } },
      { op: "ouverture.modifier", mur: "m-sdb", index: 0, changements: { type: "porte" } },
      { op: "mur.modifier", id: "m-sam-fond", changements: { z1: null } },
      { op: "element.modifier", id: "hotte", changements: { de: 74, a: 104 } },
    ]);
    expect(r.scene).toEqual(copie());
    expect(r.resume).toHaveLength(6);
    expect(validerScene(r.scene).ok).toBe(true);
  });

  it("la coquille fautive est refusée ou signalée par la validation", () => {
    const s = coquilleFautive();
    (s.murs.find((m) => m.id === "m-frigo")!.ouvertures![0]).allege = 40; // ouverture qui flotte au-dessus du plafond
    expect(validerScene(s).ok).toBe(false);
  });

  it("tout ou rien : une opération fautive n'applique rien et dit laquelle", () => {
    const avant = copie();
    expect(() => appliquerOperations(avant, [
      { op: "zone.defaut", zone: "cuisson", variante: "cuisiniere" },
      { op: "variante.retirer", zone: "cuisson", id: "inexistante" },
    ])).toThrow(/Opération 2 : Variante \(zone « cuisson »\) « inexistante » introuvable/);
    expect(avant).toEqual(copie());
  });

  it("refuse un format d'opération inconnu", () => {
    expect(() => appliquerOperations(copie(), [{ op: "mur.exploser", id: "x" }])).toThrow(ErreurOperation);
  });

  it("élément présent dans plusieurs variantes : modifié partout", () => {
    const r = appliquerOperations(copie(), [{ op: "element.modifier", id: "coin-bas", changements: { profondeur: 24 } }]);
    expect(r.resume[0]).toMatch(/9 endroits/);
  });

  it("zones, variantes, finis, vues et textes client", () => {
    const r = appliquerOperations(copie(), [
      { op: "variante.dupliquer", zone: "cuisson", id: "plaque", nouvelId: "plaque2", titre: "Plaque 36 po" },
      { op: "variante.modifier", zone: "cuisson", id: "plaque2", changements: { titre: "Plaque 36 po (large)" } },
      { op: "zone.defaut", zone: "cuisson", variante: "plaque2" },
      { op: "zone.visibiliteClient", zone: "buffet", visible: false },
      { op: "fini.offrir", famille: "dosseret", cles: ["zellige-sauge", "metro-blanc-3-x-6"] },
      { op: "fini.defaut", role: "armoiresBas", cle: "vert-foret" },
      { op: "vue.ajouter", vue: { id: "evier", titre: "Évier", cible: [150, 10, 40], distance: 150, theta: 0, phi: 1.3 } },
      { op: "client.texte", titre: "Cuisine d'Annie", contact: "Exemple · 418 555-0142" },
    ]);
    const s = configSceneSchema.parse(r.scene);
    expect(s.zones.find((z) => z.id === "cuisson")!.defaut).toBe("plaque2");
    expect(s.finis.dosseret!.defaut).toBe("zellige-sauge");
    expect(s.finis.armoiresBas!.defaut).toBe("vert-foret");
    expect(s.client.titre).toBe("Cuisine d'Annie");
    expect(validerScene(s).ok).toBe(true);
  });

  it("vue de contrôle : la plus proche de ce qui a été touché", () => {
    const s = configSceneSchema.parse(copie());
    expect(vueLaPlusTouchee(s, { murs: [], zones: ["mur-frigo"], elements: [] })!.id).toBe("frigo");
    expect(vueLaPlusTouchee(s, { murs: [], zones: ["buffet"], elements: [] })!.id).toBe("sam");
  });

  it("vues par défaut d'une scène neuve", () => {
    const v = vuesParDefaut(configSceneSchema.parse(copie()));
    expect(v.map((x) => x.id)).toEqual(["ensemble", "haut"]);
  });
});
