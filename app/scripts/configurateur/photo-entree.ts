/** Banc d'essai de l'image réaliste (scripts/configurateur/captures-photo.mjs) : scène Démo + imageRealiste. */
import demoCuisine from "../../src/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { MoteurConfigurateur } from "../../src/lib/configurateur-3d/rendu/moteur";
import { CATALOGUE_PILOTE } from "../../src/lib/configurateur-3d/materials/catalogue";
import { configSceneSchema } from "../../src/lib/configurateur-3d/scene/schema";
import { imageRealiste } from "../../src/lib/configurateur-3d/rendu/photo";

const hote = document.getElementById("v3d")!;
const moteur = new MoteurConfigurateur(hote, { catalogue: CATALOGUE_PILOTE, pixelRatioMax: 1 });
moteur.setScene(configSceneSchema.parse(JSON.parse(JSON.stringify(demoCuisine))));

/** Lance une photo et rend { dataUrl, ms, echantillons } (base64 pour Playwright). */
async function photo(opts: Parameters<typeof imageRealiste>[1]) {
  const t0 = performance.now();
  let fait = 0, premier = 0;
  const blob = await imageRealiste(moteur, { ...opts, progression: (f) => { fait = f; if (f >= 1 && !premier) premier = Math.round(performance.now() - t0); } });
  const ms = Math.round(performance.now() - t0);
  const dataUrl = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsDataURL(blob); });
  return { dataUrl, ms, premier, fait, taille: blob.size };
}
async function annulation() {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 1500);
  try { await imageRealiste(moteur, { largeur: 200, hauteur: 130, echantillons: 9999, signal: ac.signal }); return "pas annulée !"; }
  catch (e) { return (e as Error).name; }
}
(window as unknown as { demo: unknown }).demo = { moteur, photo, annulation };
