/**
 * Éclairage réaliste du configurateur (volet « lumière » du chantier configurateur-realisme).
 *
 *  1. Environnement : HDRI d'intérieur CC0 (Poly Haven, 1k) passé au PMREM, couleurs neutralisées (balance des blancs)
 *     pour ne pas teinter les finis ; repli RoomEnvironment (géré par l'appelant : on renvoie null en cas d'échec).
 *  2. Soleil par la fenêtre : la lumière directionnelle est placée derrière la fenêtre principale ; murs et plafond
 *     deviennent des « occulteurs » qui ne sont dessinés QUE dans la carte d'ombre (invisibles à l'écran et pour
 *     l'occlusion GTAO) : la lumière n'entre que par les fenêtres et dessine sa tache au sol / sur le comptoir.
 *     Caméra d'ombre serrée sur la pièce (texels ≈ 0,2 po) et fixe tant que la scène ne change pas (pas de scintillement).
 *  3. Vue extérieure : derrière chaque vitre, un panneau qui affiche une photo floue (arbres, ciel) avec PARALLAXE
 *     (la photo est projetée sur un plan virtuel à ~5 m dehors) ; aucun panneau visible hors de l'ouverture.
 *     Le soir : bleu nuit sombre.
 *  4. DEL sous les armoires du haut : bande émissive mince + RectAreaLight vers le comptoir (nombre limité).
 *
 * Unité : pouces ; three.js : y = hauteur, z = y du plan.
 * ⚠️ Importe three.js : à charger seulement par import différé (comme moteur.ts).
 */

import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import type { Boite } from "../build";
import type { EclairageArmoires } from "../scene/eclairage-armoires";
import { construireDelArmoires } from "./eclairage-armoires";

export type AmbianceEclairage = "jour" | "soir";

/** Fichiers publics, sous la racine des fichiers 3D (app/public/3d/hdri, sources dans app/public/3d/LICENCES-lumiere.md). */
export const FICHIER_HDRI_INTERIEUR = "hdri/small_empty_room_1_1k.hdr";
export const FICHIER_VUE_EXTERIEURE = "hdri/exterieur-jour.jpg";

/** Ce dont l'éclairage a besoin du moteur. */
export interface CibleEclairage {
  renderer: THREE.WebGLRenderer;
  scene3d: THREE.Scene;
  soleil: THREE.DirectionalLight;
  hemi?: THREE.HemisphereLight;
  appoint?: THREE.DirectionalLight;
  /** Redemande une image (rendu à la demande). */
  demanderRendu: () => void;
  /** Armoire ouverte (caisson creux) : son panneau lumineux de vitrine est caché (éclairage des armoires, L5). */
  caissonOuvert?: (b: Boite) => boolean;
}

export interface OptionsEclairage {
  /** Racine des fichiers 3D : "/3d" (défaut) ou une URL absolue (app MCP). */
  base3d?: string;
  /** URL complètes (null = pas de fichier). Défaut : sous base3d. */
  urlHdri?: string | null;
  urlExterieur?: string | null;
  /** DEL sous les armoires aussi le jour (faibles). Défaut : faux. */
  delJour?: boolean;
  /** Nombre max. de bandes DEL (RectAreaLight) : coût par pixel. Défaut : 4. */
  maxDel?: number;
  /** Id du mur (sans « mur: ») de la fenêtre par où entre le soleil. Défaut : la plus grande fenêtre. */
  murSoleil?: string;
  /** Balance des blancs de l'HDRI : 0 = brute, 1 = parfaitement neutre. Défaut : 0,85. */
  neutraliser?: number;
}

/**
 * Intensités réglées à l'œil (NeutralToneMapping, exposition 0,92). Appliquées par `maj` en mode réaliste,
 * APRÈS appliquerModeRendu (qui garde ses valeurs pour le mode simple et pour le repli RoomEnvironment).
 */
export const INTENSITES = {
  jour: { env: 0.6, hemi: 0.2, soleil: 2.2, appoint: 0.1, del: 5 },
  soir: { env: 0.16, hemi: 0.08, soleil: 0.08, appoint: 0.04, del: 30 },
} as const;

/** Paramètres du verre des fenêtres : légèrement réfléchissant, la vue extérieure se voit à travers. */
export function parametresVerre(ambiance: AmbianceEclairage): THREE.MeshStandardMaterialParameters {
  return {
    color: new THREE.Color(ambiance === "soir" ? 0x2a3348 : 0xffffff),
    transparent: true,
    opacity: ambiance === "soir" ? 0.35 : 0.08,
    roughness: 0.04,
    metalness: 0,
    envMapIntensity: 1.2,
    depthWrite: false,
  };
}

/** HDRI neutralisées (données en mémoire, partagées entre les moteurs de la page). */
const hdris = new Map<string, Promise<THREE.DataTexture>>();

interface Fenetre {
  centre: THREE.Vector3;
  /** Normale vers la pièce (three.js, horizontale). */
  n: THREE.Vector3;
  largeur: number;
  hauteur: number;
  /** Épaisseur de la boîte de vitre le long de n. */
  ep: number;
  module?: string;
}

export class Eclairage {
  /** Tout ce que l'éclairage ajoute à la scène (vues extérieures, DEL, occulteurs d'ombre). */
  readonly groupe = new THREE.Group();
  private occulteurs = new THREE.Group();
  private vues = new THREE.Group();
  private del = new THREE.Group();
  private texExt: THREE.Texture | null = null;
  private matsVue: THREE.MeshBasicMaterial[] = [];
  private ambiance: AmbianceEclairage = "jour";
  private hdriCharge = false;
  private static ltcPret = false;
  /** Éclairage des armoires choisi (scene/eclairage-armoires.ts) ; absent ou non offert : DEL d'origine. */
  private armoires: EclairageArmoires | null = null;
  private plafond = 96;
  private panneauxVitrines = new Map<Boite, THREE.Mesh>();

  constructor(private readonly c: CibleEclairage, private readonly opts: OptionsEclairage = {}) {
    this.groupe.name = "eclairage";
    this.groupe.add(this.occulteurs, this.vues, this.del);
    c.scene3d.add(this.groupe);
    const url = opts.urlExterieur === undefined ? `${this.base3d}/${FICHIER_VUE_EXTERIEURE}` : opts.urlExterieur;
    this.exterieurPret = !url || typeof document === "undefined" ? Promise.resolve() : new Promise<void>((fin) => {
      new THREE.TextureLoader().load(url, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        this.texExt = t;
        this.peindreVues();
        this.c.demanderRendu();
        fin();
      }, undefined, () => fin()); // repli : panneau de couleur ciel
    });
  }

  /** Résolue quand la photo de la vue extérieure est arrivée (ou a échoué). */
  readonly exterieurPret: Promise<void>;

  /**
   * Charge l'HDRI d'intérieur et renvoie la texture PMREM (à mettre dans scene.environment par le moteur),
   * ou null si le chargement échoue (garder RoomEnvironment).
   */
  async chargerEnvironnement(pmrem: THREE.PMREMGenerator): Promise<THREE.Texture | null> {
    const url = this.opts.urlHdri === undefined ? `${this.base3d}/${FICHIER_HDRI_INTERIEUR}` : this.opts.urlHdri;
    if (!url) return null;
    try {
      // fichier lu et neutralisé UNE fois par page (le 2e moteur des vignettes le réutilise) ; PMREM par moteur
      const force = this.opts.neutraliser ?? 0.85, cle = `${url}|${force}`;
      let p = hdris.get(cle);
      if (!p) {
        p = new HDRLoader().setDataType(THREE.FloatType).loadAsync(url).then((brute) => {
          const tex = neutraliserHdri(brute, force);
          brute.dispose();
          tex.mapping = THREE.EquirectangularReflectionMapping;
          return tex;
        });
        p.catch(() => hdris.delete(cle));
        hdris.set(cle, p);
      }
      const tex = await p;
      const env = pmrem.fromEquirectangular(tex).texture;
      env.userData.equirect = tex; // l'image réaliste (rendu/photo.ts) éclaire ses rayons avec la même HDRI
      this.hdriCharge = true;
      return env;
    } catch {
      return null;
    }
  }

  private get base3d(): string { return (this.opts.base3d ?? "/3d").replace(/\/$/, ""); }

  /** Vrai quand l'HDRI est en place (sinon, garder les intensités du repli RoomEnvironment). */
  get hdri(): boolean { return this.hdriCharge; }

  /**
   * À appeler à la fin de construire() (et donc après appliquerModeRendu) : place le soleil, refait les occulteurs,
   * les vues extérieures et les DEL. `realiste` faux = tout est retiré (mode simple inchangé).
   */
  maj(boites: Boite[], ambiance: AmbianceEclairage, realiste: boolean, armoires?: { e: EclairageArmoires; plafond: number } | null): void {
    this.ambiance = ambiance;
    this.armoires = armoires?.e ?? null;
    if (armoires) this.plafond = armoires.plafond;
    this.panneauxVitrines = new Map();
    vider(this.occulteurs); vider(this.vues); vider(this.del);
    this.matsVue = [];
    if (!realiste) { this.c.demanderRendu(); return; }
    const I = INTENSITES[ambiance];
    const { scene3d, soleil, hemi, appoint } = this.c;
    if (this.hdriCharge) scene3d.environmentIntensity = I.env;
    if (hemi) hemi.intensity = I.hemi;
    if (appoint) appoint.intensity = I.appoint;
    soleil.intensity = I.soleil;
    const fenetres = trouverFenetres(boites);
    const piece = bornesPiece(boites);
    if (piece) {
      this.creerOcculteurs(boites, piece);
      this.placerSoleil(fenetres, piece);
    }
    for (const f of fenetres) this.creerVue(f);
    this.peindreVues();
    this.creerDel(boites, ambiance === "soir" ? I.del : this.opts.delJour ? INTENSITES.jour.del : 0);
    this.c.demanderRendu();
  }

  dispose(): void {
    vider(this.occulteurs); vider(this.vues); vider(this.del);
    this.texExt?.dispose();
    this.c.scene3d.remove(this.groupe);
  }

  // ------------------------------------------------------------------ soleil

  /** Murs pleine hauteur et plafond, dessinés seulement dans la carte d'ombre. */
  private creerOcculteurs(boites: Boite[], p: Piece): void {
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const ajouter = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rot = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.y = rot;
      m.castShadow = true; m.receiveShadow = false;
      // invisible à l'écran ET dans les passes GTAO (onBeforeRender n'est pas appelé pour la carte d'ombre)
      m.onBeforeRender = (_r, _s, _c, g) => { g.drawRange.count = 0; };
      m.onAfterRender = (_r, _s, _c, g) => { g.drawRange.count = Infinity; };
      m.frustumCulled = false;
      m.raycast = () => {};
      this.occulteurs.add(m);
    };
    for (const b of boites) {
      if (b.k !== "mur" || b.sousPlancher || b.w <= 0 || b.d <= 0) continue;
      // un peu plus mince que le vrai mur (côté pièce) : pas d'acné d'ombre sur sa face intérieure
      const n = b.normale ?? [0, 0];
      const ret = 0.6;
      let { x, y, w, d } = b;
      if (!b.rot) {
        if (Math.abs(n[0]) > 0.5) { w = Math.max(0.5, w - ret); if (n[0] > 0) { /* face pièce = x max */ } else x += ret; }
        else if (Math.abs(n[1]) > 0.5) { d = Math.max(0.5, d - ret); if (n[1] < 0) y += ret; }
      }
      ajouter(new THREE.BoxGeometry(w, b.h, d), x + w / 2, b.z + b.h / 2, y + d / 2, b.rot ?? 0);
    }
    // plafond (sans lui, le soleil passerait par-dessus les murs : la pièce n'en a pas). Pas plus grand que les murs :
    // dépasser bloquerait les rayons qui montent vers le soleil devant les fenêtres.
    ajouter(new THREE.BoxGeometry(p.x1 - p.x0, 2, p.z1 - p.z0), (p.x0 + p.x1) / 2, p.plafond + 1, (p.z0 + p.z1) / 2);
  }

  /** Le soleil entre par la fenêtre principale : 38° de hauteur, 25° de biais ; ombre serrée sur la pièce. */
  private placerSoleil(fenetres: Fenetre[], p: Piece): void {
    const s = this.c.soleil;
    const choix = (this.opts.murSoleil && fenetres.find((f) => f.module === `mur:${this.opts.murSoleil}`))
      || [...fenetres].sort((a, b) => b.largeur * b.hauteur - a.largeur * a.hauteur)[0];
    const centre = new THREE.Vector3((p.x0 + p.x1) / 2, p.plafond / 2, (p.z0 + p.z1) / 2);
    let dir: THREE.Vector3; // sens de propagation de la lumière
    const el = THREE.MathUtils.degToRad(38), az = THREE.MathUtils.degToRad(25);
    if (choix) {
      const h = choix.n.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), az);
      dir = new THREE.Vector3(h.x * Math.cos(el), -Math.sin(el), h.z * Math.cos(el)).normalize();
      // vise la tache : le point du sol (ou du comptoir) qu'atteint le rayon passant par le centre de la fenêtre
      const t = choix.centre.y / Math.sin(el);
      const cible = choix.centre.clone().addScaledVector(dir, t);
      s.target.position.copy(cible);
    } else {
      dir = new THREE.Vector3(-0.45, -0.75, 0.48).normalize();
      s.target.position.copy(centre);
    }
    s.position.copy(s.target.position).addScaledVector(dir, -900);
    s.target.updateMatrixWorld();
    s.updateMatrixWorld();
    // caméra d'ombre : boîte de la pièce vue depuis le soleil
    const cam = s.shadow.camera;
    cam.position.copy(s.position);
    cam.lookAt(s.target.position);
    cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse;
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity, n = Infinity, f = -Infinity;
    for (const x of [p.x0, p.x1]) for (const y of [0, p.plafond + 2]) for (const z of [p.z0, p.z1]) {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(inv);
      l = Math.min(l, v.x); r = Math.max(r, v.x); b = Math.min(b, v.y); t = Math.max(t, v.y); n = Math.min(n, -v.z); f = Math.max(f, -v.z);
    }
    const m = 6;
    Object.assign(cam, { left: l - m, right: r + m, bottom: b - m, top: t + m, near: Math.max(1, n - 20), far: f + 20 });
    cam.updateProjectionMatrix();
    s.castShadow = true;
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.35;
    s.shadow.radius = 2.5;
    s.color.setHex(this.ambiance === "soir" ? 0x9fb4d8 : 0xfff1df);
    s.shadow.needsUpdate = true;
  }

  // ------------------------------------------------------------------ vues extérieures

  private creerVue(f: Fenetre): void {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const u = {
      uCentre: { value: f.centre.clone() },
      uO: { value: f.n.clone().negate() },
      uU: { value: new THREE.Vector3() },
      uV: { value: new THREE.Vector3(0, 1, 0) },
      uDist: { value: 200 },
      uTaille: { value: new THREE.Vector2(700, 490) },
      // hauteur de l'œil (≈ 60 po) → un peu sous le milieu de la photo (cimes et ciel au-dessus, gazon en dessous)
      uHorizon: { value: 0.62 + (f.centre.y - 60) / 490 },
    };
    u.uU.value.crossVectors(u.uO.value, new THREE.Vector3(0, 1, 0)).normalize();
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = "varying vec3 vPosMonde;\n" + sh.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n  vPosMonde = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
      sh.fragmentShader = "varying vec3 vPosMonde;\nuniform vec3 uCentre;\nuniform vec3 uO;\nuniform vec3 uU;\nuniform vec3 uV;\nuniform float uDist;\nuniform vec2 uTaille;\nuniform float uHorizon;\n"
        + sh.fragmentShader.replace("#include <map_fragment>", `
#ifdef USE_MAP
  vec3 rayon = normalize(vPosMonde - cameraPosition);
  float k = max(dot(rayon, uO), 0.08);
  vec3 dq = vPosMonde + rayon * (uDist / k) - uCentre;
  vec2 st = vec2(dot(dq, uU) / uTaille.x + 0.5, dot(dq, uV) / uTaille.y + uHorizon);
  // vue plongeante : on garde la cime des arbres et le ciel (pas le sol sombre au pied du mur)
  if (st.y < 0.45) st.y = 0.45 - (0.45 - st.y) * 0.2;
  diffuseColor *= texture2D(map, clamp(st, vec2(0.002), vec2(0.998)));
#endif`);
    };
    mat.customProgramCacheKey = () => "vue-exterieure";
    const geo = new THREE.PlaneGeometry(f.largeur + 0.5, f.hauteur + 0.5);
    const m = new THREE.Mesh(geo, mat);
    // juste à l'extérieur de la vitre, face à la pièce
    m.position.copy(f.centre).addScaledVector(f.n, -(f.ep / 2 + 0.35));
    m.lookAt(m.position.clone().add(f.n));
    m.castShadow = false; m.receiveShadow = false;
    m.raycast = () => {};
    this.vues.add(m);
    this.matsVue.push(mat);
  }

  private peindreVues(): void {
    const soir = this.ambiance === "soir";
    for (const mat of this.matsVue) {
      const avecPhoto = !soir && !!this.texExt;
      if ((mat.map !== null) !== avecPhoto) mat.needsUpdate = true;
      mat.map = avecPhoto ? this.texExt : null;
      // jour : un peu surexposé (l'extérieur est plus lumineux que la pièce) ; soir : bleu nuit
      mat.color.set(soir ? 0x0d1424 : avecPhoto ? 0xffffff : 0xdbe9f5).multiplyScalar(soir ? 1 : 1.4);
    }
  }

  // ------------------------------------------------------------------ DEL sous les armoires

  /** Armoire ouverte ou refermée : panneau lumineux de sa vitrine caché ou montré. */
  majVitrine(b: Boite, ouverte: boolean): void {
    const p = this.panneauxVitrines.get(b);
    if (p && p.visible === ouverte) { p.visible = !ouverte; this.c.demanderRendu(); }
  }

  private creerDel(boites: Boite[], intensite: number): void {
    if (this.armoires?.offert) {
      // éclairage des armoires choisi (L1-L5) : luminaires visibles même le jour, lumières le soir
      if (intensite > 0 && !Eclairage.ltcPret) { RectAreaLightUniformsLib.init(); Eclairage.ltcPret = true; }
      this.panneauxVitrines = construireDelArmoires(this.del, boites, { e: this.armoires, plafond: this.plafond, intensite, soir: this.ambiance === "soir", maxDel: this.opts.maxDel ?? 4 });
      for (const [b, p] of this.panneauxVitrines) if (this.c.caissonOuvert?.(b)) p.visible = false;
      return;
    }
    if (intensite <= 0) return;
    if (!Eclairage.ltcPret) { RectAreaLightUniformsLib.init(); Eclairage.ltcPret = true; }
    const runs = suitesHautes(boites).sort((a, b) => b.len - a.len).slice(0, this.opts.maxDel ?? 4);
    const matBande = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff0d8).multiplyScalar(this.ambiance === "soir" ? 2.2 : 1.4) });
    for (const r of runs) {
      const L = Math.max(4, r.len - 3);
      // 2,5 po derrière la face des portes, sous le caisson
      const prof = r.pos - r.out * 2.5;
      const posU = r.start + r.len / 2;
      const p = r.axe === "z" ? new THREE.Vector3(posU, r.z - 0.2, prof) : new THREE.Vector3(prof, r.z - 0.2, posU);
      const bande = new THREE.Mesh(r.axe === "z" ? new THREE.BoxGeometry(L, 0.25, 0.6) : new THREE.BoxGeometry(0.6, 0.25, L), matBande);
      bande.position.copy(p);
      bande.raycast = () => {};
      this.del.add(bande);
      const lum = new THREE.RectAreaLight(0xffd9a8, intensite, L, 1.2);
      lum.position.copy(p).add(new THREE.Vector3(0, -0.3, 0));
      // émet le long de son −z local (tourné vers le bas) ; sa largeur suit son x local = la suite d'armoires
      lum.rotation.set(-Math.PI / 2, r.axe === "x" ? Math.PI / 2 : 0, 0, "YXZ");
      this.del.add(lum);
    }
  }
}

// ------------------------------------------------------------------ utilitaires (purs)

interface Piece { x0: number; x1: number; z0: number; z1: number; plafond: number }

function bornesPiece(boites: Boite[]): Piece | null {
  const murs = boites.filter((b) => b.k === "mur" && !b.sousPlancher);
  if (!murs.length) return null;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, plafond = 0;
  for (const b of murs) {
    x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.w); z0 = Math.min(z0, b.y); z1 = Math.max(z1, b.y + b.d);
    plafond = Math.max(plafond, b.z + b.h);
  }
  return { x0, x1, z0, z1, plafond };
}

/** Vitres de la scène, avec la normale de leur mur (la boîte de vitre n'en porte pas : on la prend sur le mur). */
export function trouverFenetres(boites: Boite[]): Fenetre[] {
  const normales = new Map<string, [number, number]>();
  for (const b of boites) if (b.k === "mur" && b.module && b.normale) normales.set(b.module, b.normale);
  const out: Fenetre[] = [];
  for (const b of boites) {
    if (b.k !== "fenetre" || b.sousPlancher) continue;
    const nn = (b.module && normales.get(b.module)) || (b.w < b.d ? [1, 0] : [0, 1]);
    const n = new THREE.Vector3(nn[0], 0, nn[1]).normalize();
    const parX = Math.abs(n.x) > Math.abs(n.z); // mur perpendiculaire à x : la vitre s'étend le long de z
    const largeur = b.rot ? Math.max(b.w, b.d) : parX ? b.d : b.w;
    const ep = b.rot ? Math.min(b.w, b.d) : parX ? b.w : b.d;
    out.push({ centre: new THREE.Vector3(b.x + b.w / 2, b.z + b.h / 2, b.y + b.d / 2), n, largeur, hauteur: b.h, ep, module: b.module });
  }
  return out;
}

interface SuiteHaute { axe: "x" | "z"; pos: number; out: number; start: number; len: number; z: number }

/** Armoires du haut au-dessus d'un comptoir, regroupées en suites continues (une DEL par suite). */
export function suitesHautes(boites: Boite[]): SuiteHaute[] {
  const hauts = boites.filter((b) => b.k === "haut" && !b.rot && b.z >= 50 && b.z <= 60 && b.w * b.d > 60);
  const elems = hauts.map((e) => {
    const face = e.face ?? "y+";
    const axe: "x" | "z" = face[0] === "x" ? "x" : "z";
    return {
      axe, z: e.z, out: face.endsWith("+") ? 1 : -1,
      pos: face === "x-" ? e.x : face === "x+" ? e.x + e.w : face === "y+" ? e.y + e.d : e.y,
      start: axe === "x" ? e.y : e.x, len: axe === "x" ? e.d : e.w,
    };
  }).sort((a, b) => a.axe.localeCompare(b.axe) || a.out - b.out || a.pos - b.pos || a.z - b.z || a.start - b.start);
  const runs: SuiteHaute[] = [];
  for (const e of elems) {
    const r = runs[runs.length - 1];
    if (r && r.axe === e.axe && r.out === e.out && Math.abs(r.pos - e.pos) < 0.6 && Math.abs(r.z - e.z) < 0.6 && e.start <= r.start + r.len + 1) {
      r.len = Math.max(r.len, e.start + e.len - r.start);
    } else runs.push({ ...e });
  }
  return runs;
}

/** Balance des blancs de l'HDRI (canaux ramenés vers la luminance moyenne) + luminance moyenne ramenée à 1. */
function neutraliserHdri(src: THREE.DataTexture, force: number): THREE.DataTexture {
  const img = src.image as { data: Float32Array; width: number; height: number };
  const d = img.data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  r /= n; g /= n; b /= n;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b || 1;
  const k = [r, g, b].map((c) => (1 - force + force * (y / (c || y))) / y);
  const out = new Uint16Array(d.length);
  for (let i = 0; i < d.length; i += 4) {
    out[i] = THREE.DataUtils.toHalfFloat(Math.min(65000, d[i] * k[0]));
    out[i + 1] = THREE.DataUtils.toHalfFloat(Math.min(65000, d[i + 1] * k[1]));
    out[i + 2] = THREE.DataUtils.toHalfFloat(Math.min(65000, d[i + 2] * k[2]));
    out[i + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  const t = new THREE.DataTexture(out, img.width, img.height, THREE.RGBAFormat, THREE.HalfFloatType);
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
  t.flipY = src.flipY;
  t.needsUpdate = true;
  return t;
}

function vider(g: THREE.Group): void {
  for (const o of [...g.children]) {
    g.remove(o);
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose(); // la photo extérieure (map) est gardée
    (o as THREE.Light).dispose?.();
  }
}
