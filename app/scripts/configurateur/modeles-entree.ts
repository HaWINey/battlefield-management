/** Banc d'essai des modèles GLB (scripts/configurateur/captures-modeles.mjs) : scène Démo, blocs remplacés par les modèles. */
import * as THREE from "three";
import demoCuisine from "../../src/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { MoteurConfigurateur } from "../../src/lib/configurateur-3d/rendu/moteur";
import { CATALOGUE_PILOTE } from "../../src/lib/configurateur-3d/materials/catalogue";
import { configSceneSchema } from "../../src/lib/configurateur-3d/scene/schema";
import { construireBoites } from "../../src/lib/configurateur-3d/build";
import { blocRemplace, decorAuto, placerModele, allumerModeles } from "../../src/lib/configurateur-3d/rendu/modeles";

const hote = document.getElementById("v3d")!;
const moteur = new MoteurConfigurateur(hote, { catalogue: CATALOGUE_PILOTE, pixelRatioMax: 1 });
const scene = configSceneSchema.parse(JSON.parse(JSON.stringify(demoCuisine)));
moteur.setScene(scene);
const poses = decorAuto(scene, construireBoites(scene));
const groupeModeles = new THREE.Group();
moteur.scene3d.add(groupeModeles);

/** Cache les blocs remplacés (à refaire après chaque reconstruction du moteur). */
function cacher(): number {
  const bb = new THREE.Box3();
  let caches = 0;
  moteur.scene3d.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.modele || !m.userData.module) return;
    bb.setFromObject(m);
    if (blocRemplace(m.userData, poses, bb.min.y, bb.max.y - bb.min.y)) { m.visible = false; caches++; }
  });
  return caches;
}

function appliquer(): Promise<number> {
  const caches = cacher();
  let reste = poses.length + poses.filter((p) => p.nom === "bol-fruits").length;
  return new Promise((res) => {
    const fini = () => { if (--reste <= 0) res(caches); };
    for (const p of poses) {
      placerModele(groupeModeles, p.nom, p.pos, p.rotation, {
        base: "/3d/modeles/", hauteur: p.hauteur, plafond: p.plafond, userData: { module: p.module },
        surCharge: fini, surErreur: (e) => { console.error("modèle", p.nom, String(e)); fini(); },
      });
    }
    setTimeout(() => res(-1), 30000);
  });
}
(window as unknown as { demo: unknown }).demo = { moteur, poses, appliquer, soir: (s: boolean) => { allumerModeles(groupeModeles, s); cacher(); } };
