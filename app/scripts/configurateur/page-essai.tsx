/** Banc d'essai de la page client (hors Next) : scripts/configurateur/page-essai.mjs */
import { createRoot } from "react-dom/client";
import demoCuisine from "../../src/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "../../src/lib/configurateur-3d/materials/catalogue";
import { configSceneSchema } from "../../src/lib/configurateur-3d/scene/schema";
import { sceneClient } from "../../src/lib/configurateur-3d/scene/client";
import { PageClientConfigurateur } from "../../src/components/configurateur/page-client";
import { LOGO_SVG, LOGO_VIEWBOX } from "../../src/app/soumission/marque/logo";

const brut = JSON.parse(JSON.stringify(demoCuisine));
const m = brut.murs.find((x: { id: string }) => x.id === "m-sam-gauche");
m.couleurModifiable = true; m.nom = "Mur derrière la table";
const scene = sceneClient(configSceneSchema.parse(brut));
localStorage.setItem("configurateur-aide-vue", "1");
createRoot(document.getElementById("r")!).render(
  <PageClientConfigurateur token="essai" scene={scene} catalogue={CATALOGUE_PILOTE}
    marque={{ nom: "Exemple Construction", logoTexte: "OPERATRICE", logoSvg: { svg: LOGO_SVG, viewBox: LOGO_VIEWBOX }, couleurs: { ink: "#1a1718", bg: "#faf8f6", accent: "#b23a58", accentLeger: "#f8e9ed", ligne: "#e4dcd8", attenue: "#6b6164" }, pied: "Exemple Construction · RBQ 1234-5678-9-01 · exemple-construction.ca" }} />,
);
