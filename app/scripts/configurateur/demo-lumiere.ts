/**
 * Banc d'essai du volet lumière + géométrie (scripts/configurateur/captures-lumiere.mjs) : scène Démo, moteur actuel
 * (AVANT), puis éclairage (rendu/eclairage.ts) et géométrie (rendu/geometrie.ts) branchés par-dessus le moteur sans
 * le modifier (APRÈS). Les branchements faits ici sont ceux à reporter dans moteur.ts.
 */
import demoCuisine from "../../src/lib/configurateur-3d/fixtures/demo-cuisine.json";
import * as THREE from "three";
import { MoteurConfigurateur } from "../../src/lib/configurateur-3d/rendu/moteur";
import { Eclairage, parametresVerre } from "../../src/lib/configurateur-3d/rendu/eclairage";
import { corpsArmoire, comptoirArrondi, facesParModule, portesShakerV2, boiteArrondie, RAYONS } from "../../src/lib/configurateur-3d/rendu/geometrie";
import { CATALOGUE_PILOTE } from "../../src/lib/configurateur-3d/materials/catalogue";
import { configSceneSchema } from "../../src/lib/configurateur-3d/scene/schema";
import type { Boite } from "../../src/lib/configurateur-3d/build";

/* eslint-disable @typescript-eslint/no-explicit-any */
const hote = document.getElementById("v3d")!;
const moteur = new MoteurConfigurateur(hote, { catalogue: CATALOGUE_PILOTE, pixelRatioMax: 1 });
const m = moteur as any;
const scene = configSceneSchema.parse(JSON.parse(JSON.stringify(demoCuisine)));
const etat = { style: "shaker", temps: [] as number[] };

// chrono de construire() (avant comme après)
const construireOrig = m.construire.bind(m);
let apres: null | (() => void) = null;
m.construire = () => {
  const t0 = performance.now();
  construireOrig();
  apres?.();
  etat.temps.push(performance.now() - t0);
};
moteur.setScene(scene);

async function activerApres(): Promise<void> {
  const ecl = new Eclairage({ renderer: m.renderer, scene3d: m.scene3d, soleil: m.soleil, hemi: m.hemi, appoint: m.appoint, demanderRendu: () => m.demanderRendu() });
  const env = await ecl.chargerEnvironnement(m.pmrem);
  if (env) { m.env.dispose(); m.env = env; }
  // verre légèrement réfléchissant (dans moteur.materiau : branche m === "verre")
  const materiauOrig = m.materiau.bind(m);
  m.materiau = (mm: string, zone?: string, peinture?: string) => {
    const mat = materiauOrig(mm, zone, peinture);
    if (mm === "verre" && m.realiste && !mat.userData.v2) { mat.setValues(parametresVerre(m.ambiance)); mat.emissive.setHex(0); mat.userData.v2 = true; }
    return mat;
  };
  // portes + corps (dans moteur.construire : appel de portesShaker, et boiteUv des armoires / comptoirs)
  m.portesShaker = (e: Boite) => {
    const corps = m.groupe.children[m.groupe.children.length - 1] as THREE.Mesh;
    const g = corpsArmoire(e);
    if (g && corps?.isMesh) corps.geometry = g;
    portesShakerV2({ groupe: m.groupe, materiau: (x, z) => m.materiau(x, z), formePoignees: m.choix.styles?.formePoignees, styleArmoires: etat.style }, e);
  };
  apres = () => {
    // armoires sans portes et comptoirs : corps adouci (comptoir : chants avant/arrière arrondis, bouts droits)
    const faces = facesParModule(m.boites);
    for (const o of m.groupe.children as THREE.Mesh[]) {
      const k = o.userData?.k;
      const p = (o.geometry as THREE.BoxGeometry)?.parameters as { width: number; height: number; depth: number } | undefined;
      if (!o.isMesh || !p || o.geometry.type !== "BoxGeometry") continue;
      if (k === "comptoir") { const f = faces.get(o.userData.module); if (f) o.geometry = comptoirArrondi(p.width, p.height, p.depth, f[0] === "x" ? "x" : "z"); }
      else if (k === "caisson" || k === "haut" || k === "colonne" || k === "lv") o.geometry = boiteArrondie(p.width, p.height, p.depth, RAYONS.corps);
    }
    // les DEL remplacent les points chauds sous les armoires du haut (allumerLampes)
    for (const l of [...m.lumieresSoir.children]) if ((l as THREE.PointLight).intensity === 7) m.lumieresSoir.remove(l);
    ecl.maj(m.boites, m.ambiance, m.realiste);
  };
  m.appliquerModeRendu();
  etat.temps = [];
  m.construire();
}

function mesurer(n = 8): { construireMs: number; rendreMs: number; maillages: number; sommets: number } {
  etat.temps = [];
  for (let i = 0; i < n; i++) m.construire();
  const construireMs = etat.temps.reduce((a, b) => a + b, 0) / n;
  const gl = m.renderer.getContext() as WebGL2RenderingContext;
  m.rendre(); gl.finish();
  const t0 = performance.now();
  for (let i = 0; i < 6; i++) { m.rendre(); gl.finish(); }
  const rendreMs = (performance.now() - t0) / 6;
  let maillages = 0, sommets = 0;
  m.groupe.traverse((o: THREE.Object3D) => { const ms = o as THREE.Mesh; if (ms.isMesh) { maillages++; sommets += ms.geometry.attributes.position.count; } });
  return { construireMs, rendreMs, maillages, sommets };
}

(window as unknown as { demo: unknown }).demo = {
  moteur, activerApres, mesurer,
  setStyle: (s: string) => { etat.style = s; m.construire(); },
};
