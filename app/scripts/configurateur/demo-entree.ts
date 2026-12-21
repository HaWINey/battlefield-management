/** Banc d'essai du moteur (scripts/configurateur/captures.mjs) : scène Démo dans une page nue. */
import demoCuisine from "../../src/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { MoteurConfigurateur } from "../../src/lib/configurateur-3d/rendu/moteur";
import { CATALOGUE_PILOTE } from "../../src/lib/configurateur-3d/materials/catalogue";
import { configSceneSchema } from "../../src/lib/configurateur-3d/scene/schema";

const hote = document.getElementById("v3d")!;
const moteur = new MoteurConfigurateur(hote, { catalogue: CATALOGUE_PILOTE, pixelRatioMax: 1 });
const s = JSON.parse(JSON.stringify(demoCuisine));
s.murs.find((m: { id: string }) => m.id === "m-sam-gauche").couleurModifiable = true;
moteur.setScene(configSceneSchema.parse(s));
(window as unknown as { demo: unknown }).demo = { moteur };
