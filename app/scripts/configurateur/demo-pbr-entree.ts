/**
 * Banc d'essai du volet « matériaux PBR » (scripts/configurateur/captures-pbr.mjs) : scène Démo avec le moteur actuel,
 * puis pbr.ts appliqué aux matériaux après construction (AVANT / APRÈS), et planche des motifs de pose.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import demoCuisine from "../../src/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { MoteurConfigurateur } from "../../src/lib/configurateur-3d/rendu/moteur";
import { CATALOGUE_PILOTE } from "../../src/lib/configurateur-3d/materials/catalogue";
import { configSceneSchema } from "../../src/lib/configurateur-3d/scene/schema";
import { texture } from "../../src/lib/configurateur-3d/materials/textures";
import { appliquerPbr, prechargerPbr, type OptionsPbr } from "../../src/lib/configurateur-3d/materials/pbr";
import { cartesMotif, POSES_BOIS, POSES_CERAMIQUE, type GenreMotif, type Pose } from "../../src/lib/configurateur-3d/materials/poses";

const NOMS = ["planks", "grain", "quartz", "zellige", "carrelage", "peinture", "platre", "butcher", "quartzBold", "concrete", "subway", "herring", "herringWood", "square", "largetile"];

function monter() {
  const hote = document.getElementById("v3d")!;
  const moteur = new MoteurConfigurateur(hote, { catalogue: CATALOGUE_PILOTE, pixelRatioMax: 1 });
  const s = JSON.parse(JSON.stringify(demoCuisine));
  moteur.setScene(configSceneSchema.parse(s));
  return moteur;
}

/** Applique pbr.ts sur tous les matériaux texturés de la scène ; résout quand les fichiers sont arrivés. */
async function appliquer(moteur: MoteurConfigurateur, opts: Partial<OptionsPbr> & { parNom?: Record<string, Partial<OptionsPbr>> } = {}) {
  const parTexture = new Map<THREE.Texture, string>();
  for (const n of NOMS) { const t = texture(n); if (t) parTexture.set(t, n); }
  const base = location.origin + "/3d";
  await prechargerPbr(base);
  const vus = new Set<THREE.Material>();
  moteur.scene3d.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const sm = mat as THREE.MeshStandardMaterial;
      if (!sm.isMeshStandardMaterial || vus.has(sm) || !sm.map) continue;
      vus.add(sm);
      const nom = parTexture.get(sm.map) ?? (sm.userData as { pbrNom?: string }).pbrNom;
      if (!nom) continue;
      (sm.userData as { pbrNom?: string }).pbrNom = nom;
      appliquerPbr(sm, nom, { base, qualite: "haute", surCharge: () => moteur.rendre(), ...opts, ...(opts.parNom?.[nom] ?? {}) });
    }
  });
  await new Promise((r) => setTimeout(r, 300));
  moteur.rendre();
}

/** Planche des motifs : une tuile 3D par (genre, format, pose), lumière rasante + environnement. */
function planche(l: number, h: number) {
  const cases: { genre: GenreMotif; format: string; pose: Pose; couleur: string; titre: string }[] = [];
  for (const p of POSES_CERAMIQUE) cases.push({ genre: "ceramique", format: "3x6", pose: p.cle, couleur: "#f6f6f4", titre: "Métro 3x6 · " + p.nom });
  for (const p of POSES_CERAMIQUE) cases.push({ genre: "zellige", format: "2.5x8", pose: p.cle, couleur: "#b4c0aa", titre: "Zellige 2,5x8 · " + p.nom });
  for (const p of POSES_BOIS) cases.push({ genre: "bois", format: "4x24", pose: p.cle, couleur: "#c49a62", titre: "Bois 4x24 · " + p.nom });
  cases.push({ genre: "bois", format: "6x48", pose: "droite", couleur: "#b8915f", titre: "Bois 6x48 · Lattes" });
  cases.push({ genre: "ceramique", format: "4x4", pose: "diagonale", couleur: "#f4f3f0", titre: "Carré 4x4 · Diagonale" });
  cases.push({ genre: "ceramique", format: "24x24", pose: "droite", couleur: "#bdb9b2", titre: "Grand 24x24 · Droite" });
  cases.push({ genre: "ceramique", format: "12x24", pose: "tiers", couleur: "#3a3a3c", titre: "12x24 · Tiers" });
  cases.push({ genre: "ceramique", format: "2.3x8.5", pose: "pointHongrie", couleur: "#f2f0ec", titre: "Chevrons (défaut herring)" });
  const col = 6, rang = Math.ceil(cases.length / col), cote = 30, ecart = 4;
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(l, h); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping;
  document.body.appendChild(r.domElement);
  const sc = new THREE.Scene(); sc.background = new THREE.Color("#e9e6e1");
  const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; sc.environmentIntensity = 0.5;
  const soleil = new THREE.DirectionalLight(0xfff0dd, 2.2); soleil.position.set(-1, 0.6, 0.35); sc.add(soleil);
  const W = col * (cote + ecart), H = rang * (cote + ecart);
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 1, 1000); cam.position.set(0, 0, 100);
  const etiquettes: string[] = [];
  cases.forEach((c, i) => {
    const k = cartesMotif(c.genre, c.format, c.pose, "haute");
    const g = new THREE.PlaneGeometry(cote, cote);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) * cote, uv.getY(v) * cote);
    const base = c.genre === "bois" ? 0.55 : 0.12;
    const m = new THREE.MeshStandardMaterial({ color: c.couleur, map: k.albedo, normalMap: k.normal, roughnessMap: k.rugosite(base), roughness: 1 });
    m.normalScale.set(k.force, k.force);
    const me = new THREE.Mesh(g, m);
    const x = -W / 2 + (i % col) * (cote + ecart) + (cote + ecart) / 2, y = H / 2 - Math.floor(i / col) * (cote + ecart) - (cote + ecart) / 2;
    me.position.set(x, y, 0); sc.add(me);
    etiquettes.push(c.titre);
  });
  r.render(sc, cam);
  return etiquettes;
}

const w = window as unknown as { demo: unknown };
if (location.hash === "#planche") w.demo = { planche };
else {
  const moteur = monter();
  w.demo = { moteur, appliquer: (o?: Partial<OptionsPbr>) => appliquer(moteur, o) };
}
