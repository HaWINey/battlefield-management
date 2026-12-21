/**
 * Mode « Image réaliste » : calcule, pour la vue courante du moteur, une image quasi photo par lancer de rayons
 * (three-gpu-pathtracer) : lumière globale, ombres douces, reflets et verre vrais, géométrie exacte de la scène.
 *
 * - three-gpu-pathtracer n'est chargé (import différé) qu'au premier appel : aucun poids tant qu'on ne demande pas de photo.
 * - Le calcul se fait HORS ÉCRAN, dans un 2e contexte WebGL (canvas détaché) : le rendu courant du moteur, son
 *   EffectComposer et son occlusion (GTAO) ne sont jamais touchés.
 * - La scène est recopiée en « mandataires » (mêmes géométries, matériaux convertis) : objets invisibles, lignes
 *   (arêtes, cotes), points et sprites exclus ; verre → transmission ; lumières recopiées à leur position monde.
 * - Annulation (AbortSignal), délai maximal, progression avec aperçu ; tout est libéré à la fin (contexte compris).
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/** Ce qu'il faut du moteur (MoteurConfigurateur l'expose tel quel). */
export interface SourcePhoto {
  renderer: THREE.WebGLRenderer;
  scene3d: THREE.Scene;
  camera: THREE.PerspectiveCamera;
}

export interface OptionsPhoto {
  /** Taille de l'image en pixels (défaut : taille affichée × densité d'écran, plafonnée à 1920 px, 1024 sur cellulaire). */
  largeur?: number;
  hauteur?: number;
  /** Échantillons par pixel (défaut 400 sur ordinateur, 96 sur cellulaire). */
  echantillons?: number;
  /** Au-delà, on s'arrête avec ce qui est calculé (défaut 60 s ; 0 échantillon → erreur). */
  delaiMaxMs?: number;
  signal?: AbortSignal;
  /** Appelé ~4 fois par seconde : échantillons faits / visés, et le canvas de travail (aperçu progressif). */
  progression?: (fait: number, total: number, apercu?: HTMLCanvasElement) => void;
  /** "image/png" (défaut) ou "image/jpeg". */
  type?: "image/png" | "image/jpeg";
  qualite?: number;
  /** Débruitage léger à la fin (défaut true) ; un nombre = force (sigma, défaut 2). */
  debruitage?: boolean | number;
  /** Multiplie l'exposition du moteur (défaut 1). */
  exposition?: number;
  /** Rebonds de lumière (défaut 5 ; 3 sur cellulaire). */
  rebonds?: number;
  /**
   * Environnement à utiliser pour l'éclairage (texture ÉQUIRECTANGULAIRE avec données, ex. HDRI chargé par RGBELoader /
   * HDRLoader). Sinon : `scene.environment.userData.equirect` s'il existe, sinon un RoomEnvironment (le même que le
   * moteur), sinon un ciel doux tiré des HemisphereLight.
   */
  environnement?: THREE.Texture | null;
  /** Garder toutes les lumières directionnelles (défaut : seulement la plus forte, voir copierScene). */
  garderAppoint?: boolean;
}

/** Erreur « pas possible sur cet appareil » : message prêt à montrer. */
export class PhotoIndisponible extends Error {
  constructor(message: string) { super(message); this.name = "PhotoIndisponible"; }
}

const estCellulaire = (): boolean =>
  typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches && Math.min(window.innerWidth, window.innerHeight) < 700;

const annulee = () => new DOMException("Image réaliste annulée", "AbortError");

/** Test rapide (sans rien charger) : WebGL 2 + rendu dans des textures flottantes. */
export function photoPossible(): { ok: true } | { ok: false; raison: string } {
  if (typeof document === "undefined") return { ok: false, raison: "Pas de navigateur." };
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    if (!gl) return { ok: false, raison: "Ce navigateur ne permet pas l'image réaliste (WebGL 2 requis)." };
    const ok = !!gl.getExtension("EXT_color_buffer_float");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return ok ? { ok: true } : { ok: false, raison: "Cet appareil ne gère pas les textures flottantes nécessaires à l'image réaliste." };
  } catch {
    return { ok: false, raison: "Ce navigateur ne permet pas l'image réaliste (WebGL 2 requis)." };
  }
}

type MatStd = THREE.MeshStandardMaterial & { castShadow?: boolean; matte?: boolean };

/** Convertit un matériau du moteur pour le lancer de rayons (copie : l'original n'est jamais modifié). */
function convertirMateriau(src: THREE.Material, mesh: THREE.Mesh): MatStd {
  const ud = mesh.userData as { m?: string; lampe?: boolean };
  const verre = ud.m === "verre" || (src.userData as { verre?: boolean })?.verre === true;
  let m: MatStd;
  if (verre || ud.m === "verrePorte") {
    // Verre clair (fenêtres) ou givré (portes vitrées) : vraie transmission, plus d'opacité simulée.
    const p = new THREE.MeshPhysicalMaterial({
      color: verre ? 0xf4f8fb : 0xeef0f0,
      roughness: verre ? 0.02 : 0.3,
      metalness: 0,
      transmission: 1,
      ior: 1.5,
      thickness: 0.4,
      side: THREE.DoubleSide,
    }) as THREE.MeshPhysicalMaterial & MatStd;
    p.castShadow = false;
    m = p;
  } else if ((src as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
    m = (src as THREE.MeshStandardMaterial).clone() as MatStd;
  } else if ((src as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
    // Matériau « sans éclairage » : rendu comme une surface qui émet sa propre couleur.
    const b = src as THREE.MeshBasicMaterial;
    m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: b.color.clone(), emissiveIntensity: 1, emissiveMap: b.map, transparent: b.transparent, opacity: b.opacity }) as MatStd;
  } else {
    const c = (src as unknown as { color?: THREE.Color }).color;
    m = new THREE.MeshStandardMaterial({ color: c ? c.clone() : new THREE.Color(0x999999), roughness: 0.8 }) as MatStd;
  }
  // Ombres : mêmes que le temps réel (murs, dalle et verre ne portent pas d'ombre ; abat-jour non plus, sinon la
  // lampe s'éteint elle-même).
  if (!mesh.castShadow || ud.lampe) m.castShadow = false;
  return m;
}

/** Recopie une lumière à sa position monde (le path tracer ne lit pas les hiérarchies). */
function copierLumiere(l: THREE.Light): THREE.Light | null {
  const pos = new THREE.Vector3().setFromMatrixPosition(l.matrixWorld);
  if ((l as THREE.DirectionalLight).isDirectionalLight) {
    const d = l as THREE.DirectionalLight;
    const n = new THREE.DirectionalLight(d.color, d.intensity);
    n.position.copy(pos);
    d.target.updateMatrixWorld();
    n.target.position.setFromMatrixPosition(d.target.matrixWorld);
    return n;
  }
  if ((l as THREE.SpotLight).isSpotLight) {
    const s = l as THREE.SpotLight;
    const n = new THREE.SpotLight(s.color, s.intensity, s.distance, s.angle, s.penumbra, s.decay);
    n.position.copy(pos);
    s.target.updateMatrixWorld();
    n.target.position.setFromMatrixPosition(s.target.matrixWorld);
    return n;
  }
  if ((l as THREE.PointLight).isPointLight) {
    const p = l as THREE.PointLight;
    const n = new THREE.PointLight(p.color, p.intensity, p.distance, p.decay);
    n.position.copy(pos);
    return n;
  }
  if ((l as THREE.RectAreaLight).isRectAreaLight) {
    const r = l as THREE.RectAreaLight;
    const n = new THREE.RectAreaLight(r.color, r.intensity, r.width, r.height);
    l.matrixWorld.decompose(n.position, n.quaternion, new THREE.Vector3());
    return n;
  }
  return null;
}

/**
 * Géométrie en flottants pour le lancer de rayons : les modèles GLB (meshopt, KHR_mesh_quantization) ont des attributs
 * entiers normalisés ou entrelacés, que le path tracer lit mal (image entièrement noire). Copie convertie, sinon `g`.
 */
function geometrieFlottante(g: THREE.BufferGeometry, aLiberer: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const attrs = Object.values(g.attributes) as (THREE.BufferAttribute | THREE.InterleavedBufferAttribute)[];
  if (attrs.every((a) => !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized)) return g;
  const c = new THREE.BufferGeometry();
  for (const [nom, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute][]) {
    const n = a.count, k = a.itemSize, out = new Float32Array(n * k);
    for (let i = 0; i < n; i++) {
      out[i * k] = a.getX(i);
      if (k > 1) out[i * k + 1] = a.getY(i);
      if (k > 2) out[i * k + 2] = a.getZ(i);
      if (k > 3) out[i * k + 3] = a.getW(i);
    }
    c.setAttribute(nom, new THREE.BufferAttribute(out, k));
  }
  if (g.index) c.setIndex(g.index.clone());
  for (const gr of g.groups) c.addGroup(gr.start, gr.count, gr.materialIndex);
  aLiberer.push(c);
  return c;
}

/**
 * Un morceau par groupe d'une géométrie multi-matériaux. three-gpu-pathtracer (0.0.27) numérote les matériaux PAR
 * MAILLAGE (un groupe par maillage fusionné, materialIndex = rang du maillage) mais met TOUS les matériaux d'un
 * maillage multi-matériaux dans sa liste : dès le premier maillage de ce genre (armoires, électros), tout ce qui suit
 * prend le matériau d'un autre (murs foncés, comptoirs noirs…). Chaque groupe devient donc un maillage à un seul
 * matériau. Géométrie indexée : attributs partagés, index découpé ; sinon attributs découpés.
 */
export function morceauxParGroupe(g: THREE.BufferGeometry, aLiberer: THREE.BufferGeometry[]): { geo: THREE.BufferGeometry; materialIndex: number }[] {
  const total = g.index ? g.index.count : g.getAttribute("position").count;
  return g.groups.map((gr) => {
    const debut = gr.start, n = Math.max(0, Math.min(gr.count, total - gr.start));
    const c = new THREE.BufferGeometry();
    if (g.index) {
      for (const [nom, a] of Object.entries(g.attributes)) c.setAttribute(nom, a);
      c.setIndex(new THREE.BufferAttribute(g.index.array.slice(debut, debut + n), 1));
    } else {
      for (const [nom, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) {
        c.setAttribute(nom, new THREE.BufferAttribute(a.array.slice(debut * a.itemSize, (debut + n) * a.itemSize), a.itemSize, a.normalized));
      }
    }
    aLiberer.push(c);
    return { geo: c, materialIndex: gr.materialIndex ?? 0 };
  });
}

interface Copie {
  scene: THREE.Scene;
  materiaux: THREE.Material[];
  hemis: THREE.HemisphereLight[];
  /** Géométries converties en flottants (propres à la copie, à libérer). */
  geometries: THREE.BufferGeometry[];
  /** Les autres géométries sont PARTAGÉES avec le moteur : on ne les libère pas ici. */
}

/** Scène mandataire : maillages visibles seulement (visibilité héritée), lumières recopiées. */
function copierScene(src: THREE.Scene, garderAppoint?: boolean): Copie {
  src.updateMatrixWorld(true);
  const scene = new THREE.Scene();
  const materiaux: THREE.Material[] = [];
  const parMateriau = new Map<string, THREE.Material>();
  const hemis: THREE.HemisphereLight[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  src.traverseVisible((o) => {
    if ((o as THREE.Light).isLight) {
      if ((o as THREE.HemisphereLight).isHemisphereLight) { hemis.push(o as THREE.HemisphereLight); return; }
      const l = copierLumiere(o as THREE.Light);
      if (l && l.intensity > 0) { scene.add(l); if ((l as THREE.DirectionalLight).target) scene.add((l as THREE.DirectionalLight).target); }
      return;
    }
    const mesh = o as THREE.Mesh;
    // isMesh exclut d'office LineSegments / Line / Points / Sprite (arêtes, cotes, repères).
    if (!mesh.isMesh || !mesh.geometry || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    if (!mesh.geometry.getAttribute("position")) return;
    const listes = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    // invisibles, quasi transparents, et « occulteurs » d'ombre de l'éclairage (colorWrite faux : murs et plafond qui ne
    // servent qu'à la carte d'ombre du temps réel ; en lancer de rayons, un plafond noir couvrirait la pièce)
    if (listes.every((m) => !m || !m.visible || m.colorWrite === false || (m.transparent && m.opacity < 0.02 && !(m.userData as { verre?: boolean })?.verre))) return;
    const conv = listes.map((m) => {
      const ud = mesh.userData as { m?: string; lampe?: boolean };
      const cle = `${m.uuid}|${mesh.castShadow ? 1 : 0}|${ud.lampe ? 1 : 0}|${ud.m ?? ""}`;
      let c = parMateriau.get(cle);
      if (!c) { c = convertirMateriau(m, mesh); parMateriau.set(cle, c); materiaux.push(c); }
      if (!m.visible) c.visible = false;
      return c;
    });
    const geo = geometrieFlottante(mesh.geometry, geometries);
    // un maillage = un matériau (voir morceauxParGroupe) ; sans groupes, un maillage multi-matériaux prend le 1er
    const morceaux = Array.isArray(mesh.material) && geo.groups.length ? morceauxParGroupe(geo, geometries) : [{ geo, materialIndex: 0 }];
    for (const mo of morceaux) {
      const mat = conv[mo.materialIndex];
      if (!mat || !mat.visible || mo.geo.index?.count === 0) continue;
      const p = new THREE.Mesh(mo.geo, mat);
      p.matrixAutoUpdate = false;
      p.matrix.copy(mesh.matrixWorld);
      p.matrixWorld.copy(mesh.matrixWorld);
      scene.add(p);
    }
  });
  // InstancedMesh : déplié en maillages simples (rare dans le configurateur, mais on ne veut rien perdre).
  src.traverseVisible((o) => {
    const im = o as THREE.InstancedMesh;
    if (!im.isInstancedMesh || Array.isArray(im.material)) return; // (InstancedMesh multi-matériaux : aucun dans le moteur)
    const mat = convertirMateriau(im.material, im);
    materiaux.push(mat);
    const t = new THREE.Matrix4(), geo = geometrieFlottante(im.geometry, geometries);
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, t);
      const p = new THREE.Mesh(geo, mat);
      p.matrixAutoUpdate = false;
      p.matrix.multiplyMatrices(im.matrixWorld, t);
      p.matrixWorld.copy(p.matrix);
      scene.add(p);
    }
  });
  // Le path tracer tire UNE lumière au hasard (uniformément, environnement compris) à chaque rebond : chaque lumière
  // de plus ajoute du bruit. Les directionnelles d'« appoint » (bouche-trous du temps réel, que la lumière globale
  // remplace) sont retirées : on ne garde que la plus forte (le soleil, ou la lune le soir).
  const dirs = scene.children.filter((c) => (c as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight[];
  if (garderAppoint !== true && dirs.length > 1) {
    const fort = dirs.reduce((a, b) => (b.intensity > a.intensity ? b : a));
    for (const d of dirs) if (d !== fort) { scene.remove(d, d.target); }
  }
  return { scene, materiaux, hemis, geometries };
}

function aDesDonnees(t: THREE.Texture | null | undefined): t is THREE.Texture {
  const img = t?.image as { data?: ArrayLike<number>; width?: number } | undefined;
  return !!(t && img && img.data && img.width && t.mapping === THREE.EquirectangularReflectionMapping);
}

/**
 * RoomEnvironment (le même que le moteur) rendu dans CE contexte, flouté et déplié en texture équirectangulaire avec
 * données (ce que lit le path tracer). `flou` = rugosité de l'échantillonnage PMREM (0 net, 1 très doux).
 */
function salleEquirect(renderer: THREE.WebGLRenderer, flou: number, largeur = 256): THREE.DataTexture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const salle = new RoomEnvironment();
  const cible = pmrem.fromScene(salle, 0.04);
  const mat = new THREE.ShaderMaterial({
    uniforms: { envMap: { value: cible.texture }, flou: { value: flou } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      #include <common>
      #include <cube_uv_reflection_fragment>
      uniform sampler2D envMap; uniform float flou; varying vec2 vUv;
      vec3 directionEquirect(vec2 uv) {
        uv.x -= 0.5; uv.y = 1.0 - uv.y;
        float theta = uv.x * 2.0 * PI, phi = uv.y * PI, s = sin(phi);
        return vec3(s * cos(theta), cos(phi), s * sin(theta));
      }
      void main() { gl_FragColor = textureCubeUV(envMap, directionEquirect(vUv), flou); }`,
    depthTest: false, depthWrite: false,
  });
  // « envMap » posé sur le matériau : le renderer ajoute alors les defines CUBEUV_* nécessaires à textureCubeUV.
  (mat as unknown as { envMap: THREE.Texture }).envMap = cible.texture;
  const h = largeur / 2;
  const rt = new THREE.WebGLRenderTarget(largeur, h, { type: THREE.FloatType, format: THREE.RGBAFormat });
  const quad = new FullScreenQuad(mat);
  const avant = renderer.getRenderTarget(), tm = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt);
  quad.render(renderer);
  renderer.setRenderTarget(avant);
  renderer.toneMapping = tm;
  const lu = new Float32Array(largeur * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, largeur, h, lu);
  const demi = new Uint16Array(lu.length);
  for (let i = 0; i < lu.length; i++) demi[i] = THREE.DataUtils.toHalfFloat(lu[i]);
  const t = new THREE.DataTexture(demi, largeur, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  quad.dispose(); mat.dispose(); rt.dispose(); cible.dispose(); salle.dispose(); pmrem.dispose();
  return t;
}

/**
 * Calcule l'image réaliste de la vue courante. Rejette avec `PhotoIndisponible` (message prêt à montrer) si l'appareil
 * ne peut pas, avec une `DOMException` « AbortError » si `signal` est annulé.
 */
export async function imageRealiste(moteur: SourcePhoto, opts: OptionsPhoto = {}): Promise<Blob> {
  const { signal } = opts;
  if (signal?.aborted) throw annulee();
  const possible = photoPossible();
  if (!possible.ok) throw new PhotoIndisponible(possible.raison);

  const cell = estCellulaire();
  const src = moteur.renderer.domElement;
  const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  let w = Math.round(opts.largeur ?? (src.clientWidth || src.width) * dpr);
  let h = Math.round(opts.hauteur ?? (src.clientHeight || src.height) * dpr);
  const plafond = cell ? 1024 : 1920;
  if (!opts.largeur && !opts.hauteur && Math.max(w, h) > plafond) { const k = plafond / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
  w = Math.max(16, w); h = Math.max(16, h);
  const total = Math.max(1, Math.round(opts.echantillons ?? (cell ? 96 : 400)));
  const delaiMax = opts.delaiMaxMs ?? 60_000;

  // Chargement différé : rien de three-gpu-pathtracer n'est téléchargé avant la première photo.
  const { WebGLPathTracer, GradientEquirectTexture, DenoiseMaterial } = await import("three-gpu-pathtracer");
  if (signal?.aborted) throw annulee();

  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  } catch {
    throw new PhotoIndisponible("Ce navigateur ne permet pas l'image réaliste (WebGL 2 requis).");
  }
  const aLiberer: { dispose(): void }[] = [];
  let copie: Copie | null = null;
  let pt: InstanceType<typeof WebGLPathTracer> | null = null;
  try {
    if (!renderer.extensions.has("EXT_color_buffer_float")) throw new PhotoIndisponible("Cet appareil ne gère pas les textures flottantes nécessaires à l'image réaliste.");
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    renderer.outputColorSpace = moteur.renderer.outputColorSpace;
    renderer.toneMapping = moteur.renderer.toneMapping;
    renderer.toneMappingExposure = moteur.renderer.toneMappingExposure * (opts.exposition ?? 1);

    // ---- scène mandataire
    copie = copierScene(moteur.scene3d, opts.garderAppoint);
    const s = copie.scene;
    const srcScene = moteur.scene3d;
    // fond : une couleur se recopie ; une texture du moteur appartient à SON contexte → on retombe sur sa couleur moyenne
    s.background = srcScene.background instanceof THREE.Color ? srcScene.background.clone() : aDesDonnees(srcScene.background as THREE.Texture) ? (srcScene.background as THREE.Texture) : new THREE.Color(0xe9e6e1);
    s.backgroundIntensity = srcScene.backgroundIntensity;

    // ---- environnement (éclairage des rayons qui s'échappent)
    const envSrc = srcScene.environment;
    const equirect = opts.environnement ?? (envSrc?.userData as { equirect?: THREE.Texture } | undefined)?.equirect ?? (aDesDonnees(envSrc) ? envSrc : null);
    if (equirect && aDesDonnees(equirect)) {
      s.environment = equirect;
      s.environmentIntensity = srcScene.environmentIntensity;
    } else if (envSrc) {
      // Environnement PMREM du moteur (vit dans l'autre contexte) : on refait ici le même RoomEnvironment, adouci
      // (ses petits panneaux lumineux font des « lucioles » en lancer de rayons), puis on le déplie en équirectangulaire.
      const eq = salleEquirect(renderer, 0.25);
      aLiberer.push(eq);
      s.environment = eq;
      s.environmentIntensity = srcScene.environmentIntensity;
    } else {
      s.environment = null;
    }
    s.environmentRotation.copy(srcScene.environmentRotation);
    // Lumière d'ambiance hémisphérique : un ciel dégradé l'équivaut exactement ; ajoutée seulement s'il n'y a pas
    // d'environnement (en mode réaliste, l'hémisphère du moteur est faible et l'environnement la couvre).
    if (!s.environment && copie.hemis.length) {
      const g = new GradientEquirectTexture(64);
      const haut = new THREE.Color(0, 0, 0), bas = new THREE.Color(0, 0, 0);
      for (const hl of copie.hemis) { haut.add(hl.color.clone().multiplyScalar(hl.intensity)); bas.add(hl.groundColor.clone().multiplyScalar(hl.intensity)); }
      g.topColor.copy(haut); g.bottomColor.copy(bas); g.exponent = 1; g.update();
      aLiberer.push(g);
      s.environment = g;
      s.environmentIntensity = 1;
    }

    // ---- caméra : copie exacte, au rapport de l'image demandée
    const cam = moteur.camera.clone();
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);

    // ---- path tracer
    pt = new WebGLPathTracer(renderer);
    pt.renderDelay = 0;
    pt.minSamples = 0;
    pt.fadeDuration = 0;
    pt.rasterizeScene = false;
    pt.dynamicLowRes = false;
    pt.renderToCanvas = true;
    pt.synchronizeRenderSize = true;
    pt.bounces = opts.rebonds ?? (cell ? 3 : 5);
    pt.transmissiveBounces = 6;
    pt.filterGlossyFactor = 0.5; // moins de « lucioles » sur les surfaces brillantes
    pt.tiles.set(cell ? 2 : 1, cell ? 2 : 1);
    pt.textureSize.set(1024, 1024);
    pt.setScene(s, cam);

    // ---- accumulation progressive, cadencée sur le GPU (une barrière par image pour ne pas noyer la file)
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const debut = performance.now();
    let parTour = 1, barriere: WebGLSync | null = null, dernierAvis = 0;
    await new Promise<void>((resoudre, rejeter) => {
      const tour = () => {
        try {
          if (signal?.aborted) { rejeter(annulee()); return; }
          if (barriere) {
            const etat = gl.clientWaitSync(barriere, 0, 0);
            if (etat === gl.TIMEOUT_EXPIRED) { parTour = Math.max(1, parTour - 1); requestAnimationFrame(tour); return; }
            gl.deleteSync(barriere); barriere = null;
            parTour = Math.min(8, parTour + 1);
          }
          const fait = Math.floor(pt!.samples);
          const ecoule = performance.now() - debut;
          if (fait >= total || (ecoule > delaiMax && fait >= 1)) { resoudre(); return; }
          if (ecoule > delaiMax && !(pt as unknown as { isCompiling: boolean }).isCompiling) { rejeter(new PhotoIndisponible("L'image réaliste prend trop de temps sur cet appareil.")); return; }
          for (let i = 0; i < parTour && Math.floor(pt!.samples) < total; i++) pt!.renderSample();
          barriere = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          if (opts.progression && performance.now() - dernierAvis > 250) { dernierAvis = performance.now(); opts.progression(Math.floor(pt!.samples), total, canvas); }
          requestAnimationFrame(tour);
        } catch (e) { rejeter(e); }
      };
      requestAnimationFrame(tour);
    }).finally(() => { if (barriere) gl.deleteSync(barriere); });

    // ---- débruitage léger (flou bilatéral « smart denoise » du paquet), puis tone mapping identique au moteur
    const force = opts.debruitage === false ? 0 : typeof opts.debruitage === "number" ? opts.debruitage : 2;
    if (force > 0) {
      const dm = new DenoiseMaterial();
      // Peu d'échantillons (cellulaire, délai atteint) : bruit plus fort → seuil plus large (choix de lumière aléatoire
      // par rebond = pixels « tout ou rien » au début).
      const n = Math.max(1, Math.floor(pt.samples));
      dm.map = pt.target.texture; dm.sigma = force * (n < 64 ? 1.5 : 1); dm.kSigma = 1.5;
      dm.threshold = 0.1 * Math.min(3, Math.max(1, Math.sqrt(100 / n)));
      const q = new FullScreenQuad(dm);
      renderer.setRenderTarget(null);
      q.render(renderer);
      q.dispose(); dm.dispose();
    }
    opts.progression?.(Math.floor(pt.samples), total, canvas);
    const type = opts.type ?? "image/png";
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, opts.qualite ?? 0.92));
    if (!blob) throw new Error("Image réaliste : encodage impossible.");
    return blob;
  } finally {
    pt?.dispose();
    for (const x of aLiberer) x.dispose();
    for (const g of copie?.geometries ?? []) g.dispose();
    for (const m of copie?.materiaux ?? []) m.dispose(); // les textures (map…) sont partagées avec le moteur : on n'y touche pas
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
