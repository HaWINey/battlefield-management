/** Banc d'essai du lot 3 (scripts/configurateur/essai-lot3.mjs) : scène Démo avec styles offerts. */
import demoCuisine from "../../src/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { MoteurConfigurateur } from "../../src/lib/configurateur-3d/rendu/moteur";
import { CATALOGUE_PILOTE } from "../../src/lib/configurateur-3d/materials/catalogue";
import { configSceneSchema } from "../../src/lib/configurateur-3d/scene/schema";
import { appliquerOperations } from "../../src/lib/configurateur-3d/scene/operations";

const scene = configSceneSchema.parse(appliquerOperations(demoCuisine, [
  { op: "style.offrir", style: "finitionPeinture", defaut: "mat" },
  { op: "style.offrir", style: "formePoignees", defaut: "barre" },
]).scene);
const moteur = new MoteurConfigurateur(document.getElementById("v3d")!, { catalogue: CATALOGUE_PILOTE, pixelRatioMax: 1, occlusion: false });
moteur.setScene(scene);
(window as unknown as { demo: unknown }).demo = { moteur };
