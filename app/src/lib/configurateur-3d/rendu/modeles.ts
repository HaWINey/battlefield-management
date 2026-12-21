/**
 * Modèles 3D (GLB CC0, public/3d/modeles/) et petits objets fabriqués en code (robinet, bol) qui remplacent
 * les blocs grossiers des tabourets, luminaires, robinet et chaises, plus un décor discret (bol de fruits,
 * planche à découper, plante).
 *
 * - Chargement GLTFLoader + MeshoptDecoder (décodeur inclus dans three, sans fichier externe), UNE fois par
 *   fichier (cache de promesses) ; chaque pose est un clone (géométries et matériaux PARTAGÉS : marqués
 *   `userData.partage`, à ne pas libérer avec ceux de la scène).
 * - Unités : POUCES. Repère du plan : x → droite, y → bas, z = hauteur ; three.js : (x, z, y).
 * - Rotation (radians, autour de la verticale, sens three.js) : l'avant du modèle (+z local) regarde la
 *   direction du plan (sin θ, cos θ). `angleVers(dx, dy)` la calcule.
 * - Les matériaux des modèles ne suivent pas les finis (sauf le robinet : `couleur`, en général le fini
 *   des poignées).
 *
 * ⚠️ Importe three.js : à charger seulement par import différé, comme le moteur.
 */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Boite } from "../build/types";
import { modulesActifs, mursActifs } from "../build";
import { completerChoix, type Choix, type ConfigScene, type Module } from "../scene/schema";
import { formeLuminaires, repartitionChaises } from "../scene/mobilier";
import { fabriquerAssise, fabriquerLuminaire } from "./mobilier3d";
import { fabriquerRobinetStyle } from "./robinets3d";
import { robinetDe } from "../scene/equipements";

const M_PO = 39.3701;

export type NomModele =
  | "tabouret" | "suspension" | "chaise" | "plante" | "plante-feuillue" | "planche" | "pomme" | "lime"
  | "robinet" | "bol" | "bol-fruits"
  // fabriqués selon le style choisi par le client (rendu/mobilier3d.ts)
  | "luminaire" | "assise";

interface Taille {
  /** Hauteur totale visée (po). */
  hauteur?: number;
  /** Largeur (x et profondeur) visée (po) : avec `hauteur`, échelle non uniforme. */
  largeur?: number;
  /** Diamètre visé (po), échelle uniforme. */
  diametre?: number;
  /** Multiplicateur de l'échelle réelle (modèles Poly Haven en mètres). */
  facteur?: number;
}

interface Fiche { fichier?: string; taille: Taille; fabrique?: (o: OptionsPose) => THREE.Object3D }

/** Catalogue : fichier GLB (dans `base`) et taille réelle. */
export const MODELES: Record<NomModele, Fiche> = {
  // tabouret de comptoir : assise à ~25 po pour un comptoir de 36 (hauteur passée par opts.hauteur)
  tabouret: { fichier: "tabouret.glb", taille: { hauteur: 25, largeur: 15 } },
  // suspension : abat-jour de ~12 po ; la tige est allongée ou raccourcie jusqu'au plafond (opts.plafond)
  suspension: { fichier: "suspension.glb", taille: { diametre: 12 } },
  chaise: { fichier: "chaise.glb", taille: { hauteur: 36 } },
  plante: { fichier: "plante.glb", taille: { facteur: 1.35 } },
  "plante-feuillue": { fichier: "plante-feuillue.glb", taille: { facteur: 1 } },
  planche: { fichier: "planche.glb", taille: { facteur: 1 } },
  pomme: { fichier: "pomme.glb", taille: { facteur: 1 } },
  lime: { fichier: "lime.glb", taille: { facteur: 1 } },
  // robinet : col de cygne d'origine, ou le style choisi par le client (rendu/robinets3d.ts)
  robinet: { taille: {}, fabrique: (o) => (o.style && o.style !== "colDeCygne" ? fabriquerRobinetStyle(o.style, o.couleur, o.rugosite) : fabriquerRobinet(o.couleur, o.rugosite)) },
  bol: { taille: {}, fabrique: () => fabriquerBol() },
  "bol-fruits": { taille: {}, fabrique: () => fabriquerBol() },
  luminaire: { taille: {}, fabrique: (o) => fabriquerLuminaire(o.style ?? "cloche", o.fini, o.dispo, o.longueur) },
  assise: { taille: {}, fabrique: (o) => fabriquerAssise(o.genre ?? "tabouret", o.style ?? "bois", o.fini, o.hauteur) },
};

export interface OptionsPose {
  /** Dossier des fichiers, avec la barre finale : "/3d/modeles/" (défaut) ou une URL absolue (MCP App). */
  base?: string;
  /** Appelé quand le modèle est posé (pour redemander un rendu). */
  surCharge?: () => void;
  /** Appelé si le fichier ne charge pas (le bloc d'origine peut rester affiché). */
  surErreur?: (e: unknown) => void;
  /** Hauteur visée (po), remplace celle du catalogue (ex. assise du tabouret). */
  hauteur?: number;
  /** Plafond (po) : suspension, la tige va jusque-là. */
  plafond?: number;
  /** Couleur du métal (robinet) : celle du fini des poignées, par exemple. */
  couleur?: THREE.ColorRepresentation;
  /** Rugosité du métal (robinet noir mat, laiton brossé…) ; défaut : poli. */
  rugosite?: number;
  /** Données copiées sur chaque maillage (pioche du moteur : module, zone, m…). */
  userData?: Record<string, unknown>;
  /** Luminaire / assise fabriqués : style, fini (ou couleur), longueur d'un linéaire, tabouret ou chaise. */
  style?: string;
  fini?: string;
  longueur?: number;
  genre?: "tabouret" | "chaise";
  /** Calculé par placerModele : du bas du modèle au plafond (po). */
  dispo?: number;
}

export interface Pose3D { x: number; y: number; z: number }

// ------------------------------------------------------------------ chargement

let chargeur: GLTFLoader | null = null;
const cache = new Map<string, Promise<THREE.Object3D>>();

function loader(): GLTFLoader {
  if (!chargeur) {
    chargeur = new GLTFLoader();
    chargeur.setMeshoptDecoder(MeshoptDecoder);
  }
  return chargeur;
}

/** Charge (une seule fois) et normalise un modèle : centré en x/z, posé sur y = 0, en pouces. */
export function chargerModele(nom: NomModele, base = "/3d/modeles/"): Promise<THREE.Object3D> {
  const fiche = MODELES[nom];
  if (!fiche.fichier) return Promise.resolve(fiche.fabrique!({}));
  const url = base + fiche.fichier;
  let p = cache.get(url);
  if (!p) {
    p = loader().loadAsync(url).then((g) => normaliser(g.scene, fiche.taille));
    p.catch(() => cache.delete(url)); // nouvel essai au prochain appel
    cache.set(url, p);
  }
  return p;
}

/** Précharge des modèles (avant d'en avoir besoin). */
export function prechargerModeles(noms: NomModele[], base?: string): Promise<unknown> {
  return Promise.allSettled(noms.map((n) => chargerModele(n, base)));
}

function normaliser(racine: THREE.Object3D, t: Taille): THREE.Object3D {
  racine.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(racine);
  const tl = bb.getSize(new THREE.Vector3());
  let sx: number, sy: number;
  if (t.diametre) sx = sy = t.diametre / Math.max(tl.x, tl.z);
  else if (t.hauteur && t.largeur) { sy = t.hauteur / tl.y; sx = t.largeur / Math.max(tl.x, tl.z); }
  else if (t.hauteur) sx = sy = t.hauteur / tl.y;
  else sx = sy = M_PO * (t.facteur ?? 1);
  const c = bb.getCenter(new THREE.Vector3());
  const enveloppe = new THREE.Group();
  racine.position.set(-c.x, -bb.min.y, -c.z);
  enveloppe.add(racine);
  const ech = new THREE.Group();
  ech.scale.set(sx, sy, sx);
  ech.add(enveloppe);
  const out = new THREE.Group();
  out.add(ech);
  out.userData.hauteurNormale = tl.y * sy;
  out.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.partage = true;
    for (const mat of ([] as THREE.Material[]).concat(m.material)) {
      mat.userData.partage = true;
      const s = mat as THREE.MeshStandardMaterial;
      // feuilles en cartes alpha : test alpha plutôt que tri transparent ; verre de la suspension gardé
      if (s.map && s.transparent && !/glass|globe/i.test(s.name)) { s.transparent = false; s.alphaTest = 0.5; }
      if (/globe|glass/i.test(s.name)) o.userData.ampoule = /globe/i.test(s.name) ? "ampoule" : "verre";
    }
  });
  return out;
}

// ------------------------------------------------------------------ pose

/**
 * Pose un modèle dans `groupe` à `pos` (po, repère du plan ; z = bas du modèle, sauf la suspension où z = bas
 * de l'abat-jour). Retourne tout de suite le conteneur (vide jusqu'au chargement).
 */
export function placerModele(groupe: THREE.Group, nom: NomModele, pos: Pose3D, rotation = 0, opts: OptionsPose = {}): THREE.Group {
  const cont = new THREE.Group();
  cont.name = `modele:${nom}`;
  cont.position.set(pos.x, pos.z, pos.y);
  cont.rotation.y = rotation;
  cont.userData = { modele: nom, ...(opts.userData ?? {}) };
  groupe.add(cont);
  const fiche = MODELES[nom];
  const marquer = (o: THREE.Object3D) => o.traverse((x) => { if ((x as THREE.Mesh).isMesh) Object.assign(x.userData, opts.userData ?? {}, { modele: nom }); });
  const poser = (o: THREE.Object3D) => {
    marquer(o);
    cont.add(o);
    opts.surCharge?.();
  };
  if (fiche.fabrique) {
    const o = fiche.fabrique({ ...opts, ...(opts.plafond !== undefined ? { dispo: opts.plafond - pos.z } : {}) });
    if (nom === "bol-fruits") {
      // fruits : chargés à part, posés dans le bol fabriqué
      cont.add(o);
      remplirBol(cont, opts).then(() => { marquer(cont); opts.surCharge?.(); }, (e) => opts.surErreur?.(e));
      marquer(o);
      opts.surCharge?.();
    } else poser(o);
    return cont;
  }
  chargerModele(nom, opts.base).then((proto) => {
    let o = proto.clone(true);
    o.userData = { ...proto.userData };
    if (opts.hauteur && proto.userData.hauteurNormale) {
      o.scale.y = opts.hauteur / proto.userData.hauteurNormale;
    }
    if (nom === "suspension") {
      o = ajusterTige(o, opts.plafond !== undefined ? opts.plafond - pos.z : undefined);
    }
    poser(o);
  }, (e) => opts.surErreur?.(e));
  return cont;
}

/** Angle de pose pour que l'avant du modèle regarde la direction (dx, dy) du plan. */
export function angleVers(dx: number, dy: number): number {
  return Math.atan2(dx, dy);
}

/** Retire les modèles posés ; libère ce qui leur est propre (robinet, bol, tige ajustée), jamais le partagé. */
export function retirerModeles(groupe: THREE.Object3D): void {
  for (const o of [...groupe.children]) {
    if (!o.name.startsWith("modele:")) continue;
    groupe.remove(o);
    o.traverse((x) => {
      const m = x as THREE.Mesh;
      if (!m.isMesh) return;
      if (!m.userData.partage) m.geometry?.dispose();
      for (const mat of ([] as THREE.Material[]).concat(m.material)) if (!mat.userData.partage) mat.dispose();
    });
  }
}

/** Soir : les ampoules (globe et verre de la suspension) s'allument ; jour : éteintes. */
export function allumerModeles(groupe: THREE.Object3D, soir: boolean): void {
  groupe.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.userData.ampoule) return;
    const ud = m.userData as { matJour?: THREE.Material };
    if (soir) {
      if (ud.matJour) return; // déjà allumée
      ud.matJour = m.material as THREE.Material;
      const mat = (ud.matJour as THREE.MeshStandardMaterial).clone();
      mat.userData = { ...mat.userData, partage: false }; // propre à cette pose : libéré avec elle
      mat.emissive = new THREE.Color(0xffd29a);
      mat.emissiveIntensity = m.userData.ampoule === "verre" ? 0.5 : 3;
      m.material = mat;
    } else if (ud.matJour) {
      (m.material as THREE.Material).dispose();
      m.material = ud.matJour;
      delete ud.matJour;
    }
  });
}

/**
 * Suspension : l'abat-jour garde sa taille, la tige (et le pavillon) s'étire jusqu'au plafond.
 * `dispo` = hauteur entre le bas de l'abat-jour et le plafond (po). Géométrie clonée (propre à cette pose).
 */
function ajusterTige(o: THREE.Object3D, dispo: number | undefined): THREE.Object3D {
  const H = o.userData.hauteurNormale as number;
  if (!dispo || Math.abs(dispo - H) < 0.5) return o;
  o.updateMatrixWorld(true);
  // repère : y du modèle normalisé (0 = bas de l'abat-jour). On repère le haut de l'abat-jour et le bas du pavillon.
  const pts: THREE.Vector3[] = [];
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).clone());
  });
  const R = Math.max(...pts.map((p) => Math.hypot(p.x, p.z)));
  const hautAbat = Math.max(...pts.filter((p) => p.y < H * 0.5 && Math.hypot(p.x, p.z) > R * 0.3).map((p) => p.y));
  const basPav = Math.min(...pts.filter((p) => p.y > H * 0.6 && Math.hypot(p.x, p.z) > R * 0.08).map((p) => p.y), H - 1);
  const y0 = hautAbat + 0.3, y1 = basPav;
  const ny1 = Math.max(y0 + 1, y1 + (dispo - H));
  const f = (y: number) => (y <= y0 ? y : y >= y1 ? y + (ny1 - y1) : y0 + ((y - y0) * (ny1 - y0)) / (y1 - y0));
  const inv = new THREE.Matrix4();
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone();
    // les positions quantifiées (KHR_mesh_quantization) sont converties en flottants
    const src = g.attributes.position;
    const pos = new THREE.Float32BufferAttribute(src.count * 3, 3);
    inv.copy(m.matrixWorld).invert();
    const v = new THREE.Vector3();
    for (let i = 0; i < src.count; i++) {
      v.fromBufferAttribute(src, i).applyMatrix4(m.matrixWorld);
      v.y = f(v.y);
      v.applyMatrix4(inv);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.setAttribute("position", pos);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    m.geometry = g;
    m.userData.partage = false;
  });
  return o;
}

// ------------------------------------------------------------------ objets fabriqués

/** Robinet col de cygne (base, colonne en arc, bec vers l'avant, manette à droite). Hauteur ~15 po, portée ~8,5 po. */
export function fabriquerRobinet(couleur: THREE.ColorRepresentation = 0xd2d4d6, rugosite = 0.22): THREE.Group {
  const metal = new THREE.MeshStandardMaterial({ color: couleur, metalness: 1, roughness: rugosite });
  metal.userData.partage = false;
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, metal);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  // rosace + corps
  add(new THREE.CylinderGeometry(1.25, 1.35, 0.35, 32), 0, 0.175, 0);
  add(new THREE.CylinderGeometry(0.75, 0.85, 4.2, 32), 0, 0.35 + 2.1, 0);
  // col de cygne : monte, arc de 180° vers l'avant (+z), redescend en bec
  const rA = 4.25, haut = 11;
  const pts: THREE.Vector3[] = [new THREE.Vector3(0, 4.4, 0), new THREE.Vector3(0, haut * 0.6, 0), new THREE.Vector3(0, haut, 0)];
  for (let i = 1; i <= 16; i++) {
    const a = (Math.PI * i) / 16;
    pts.push(new THREE.Vector3(0, haut + Math.sin(a) * rA, rA - Math.cos(a) * rA));
  }
  pts.push(new THREE.Vector3(0, haut - 1.6, 2 * rA));
  const courbe = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  add(new THREE.TubeGeometry(courbe, 96, 0.5, 20, false));
  // bec (aérateur)
  add(new THREE.CylinderGeometry(0.58, 0.55, 1.1, 24), 0, haut - 2.0, 2 * rA);
  const aer = add(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 24), 0, haut - 2.58, 2 * rA);
  aer.material = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 });
  // manette latérale
  const man = new THREE.Group();
  const moyeu = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1, 24), metal);
  moyeu.rotation.z = Math.PI / 2;
  man.add(moyeu);
  const levier = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 3.2, 6, 12), metal);
  levier.position.set(0.5, 1.5, -0.4);
  levier.rotation.x = -0.25;
  man.add(levier);
  man.position.set(1.1, 3.4, 0);
  man.traverse((o) => { o.castShadow = true; });
  g.add(man);
  g.userData.hauteurNormale = haut + rA;
  return g;
}

/** Bol de service en céramique (tour), ~11 po de diamètre, 4 po de haut. */
export function fabriquerBol(): THREE.Group {
  const prof: THREE.Vector2[] = [];
  const R = 5.5, H = 4, ep = 0.3;
  // extérieur (pied → lèvre) puis intérieur (lèvre → fond)
  prof.push(new THREE.Vector2(0, 0), new THREE.Vector2(2.1, 0), new THREE.Vector2(2.2, 0.35));
  for (let i = 0; i <= 12; i++) { const a = (i / 12) * (Math.PI / 2); prof.push(new THREE.Vector2(2.2 + (R - 2.2) * Math.sin(a), 0.35 + (H - 0.35) * (1 - Math.cos(a)))); }
  prof.push(new THREE.Vector2(R - ep / 2, H + 0.08));
  for (let i = 12; i >= 0; i--) { const a = (i / 12) * (Math.PI / 2); prof.push(new THREE.Vector2(2 + (R - ep - 2) * Math.sin(a), 0.35 + ep + (H - 0.35 - ep) * (1 - Math.cos(a)))); }
  prof.push(new THREE.Vector2(0, 0.35 + ep));
  const geo = new THREE.LatheGeometry(prof, 64);
  const mat = new THREE.MeshStandardMaterial({ color: 0xece8e0, roughness: 0.35, metalness: 0 });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  const g = new THREE.Group();
  g.add(m);
  g.userData.hauteurNormale = H;
  return g;
}

/** Fruits dans le bol : pommes et limes, positions fixes (pas d'aléa : mêmes captures d'une fois à l'autre). */
async function remplirBol(cont: THREE.Group, opts: OptionsPose): Promise<void> {
  const [pomme, lime] = await Promise.all([chargerModele("pomme", opts.base), chargerModele("lime", opts.base)]);
  const places: [THREE.Object3D, number, number, number, number][] = [
    [pomme, -1.6, 0.9, 1.0, 0.3], [pomme, 1.7, -0.6, 1.0, 2.1], [pomme, 0.2, 2.2, 1.0, 4.0],
    [lime, 0.4, -1.9, 1.0, 1.0], [lime, -2.3, -1.3, 1.25, 2.6], [pomme, 0.1, 0.2, 3.1, 5.2],
  ];
  for (const [p, x, z, y, r] of places) {
    const o = p.clone(true);
    o.position.set(x, y, z);
    o.rotation.y = r;
    cont.add(o);
  }
}

// ------------------------------------------------------------------ décor automatique

/** Une pose proposée par `decorAuto`. `remplace` : module dont les blocs actuels sont à cacher (si fourni). */
export interface PoseModele {
  nom: NomModele;
  pos: Pose3D;
  rotation: number;
  /** Module source (tabourets, luminaires, table, evier…) : ses blocs correspondants sont à cacher. */
  module?: string;
  /** Quels blocs du module cacher : tous, seulement le robinet, seulement les chaises. */
  remplace?: "tout" | "robinet" | "chaises";
  hauteur?: number;
  plafond?: number;
  /** Luminaire / assise fabriqués (voir OptionsPose). */
  style?: string;
  fini?: string;
  longueur?: number;
  genre?: "tabouret" | "chaise";
}

interface Rect { x0: number; y0: number; x1: number; y1: number }
const rectDe = (b: Boite): Rect => (b.rot ? { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d } : { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d });
const chevauche = (a: Rect, b: Rect, marge = 0) => a.x0 < b.x1 + marge && b.x0 < a.x1 + marge && a.y0 < b.y1 + marge && b.y0 < a.y1 + marge;

/**
 * Propose des poses sûres : modèles à la place des blocs (tabourets, suspensions, chaises, robinet) et
 * décor discret (bol de fruits au centre de l'îlot, planche sur un comptoir libre, plante au centre de la table
 * ou au bout d'un comptoir libre). Jamais sur l'évier, la plaque ou la cuisinière. Module PUR (pas de three).
 */
export function decorAuto(scene: ConfigScene, boites: Boite[], choixPartiel?: Partial<Choix> | null): PoseModele[] {
  const choix = completerChoix(scene, choixPartiel);
  const actifs = modulesActifs(scene, choix).map((a) => a.module);
  const typeDe = new Map<string, Module["type"]>();
  for (const m of actifs) if (m.id) typeDe.set(m.id, m.type);
  const out: PoseModele[] = [];
  const P = scene.plafond;

  // zones interdites : évier, plaque, cuisinière (+ marge)
  const interdits: Rect[] = [];
  for (const b of boites) {
    const t = b.module ? typeDe.get(b.module) : undefined;
    if (t === "evier" || t === "cuisiniere" || (t === "plaqueEtFour" && b.z >= 36 && b.m === "noir")) interdits.push(rectDe(b));
  }
  // objets posés sur le comptoir ou qui le surplombent de près (armoire jusqu'au comptoir, hotte basse, électros…)
  const obstacles = (zTop: number): Rect[] => boites
    .filter((b) => !b.estMur && b.k !== "comptoir" && b.k !== "dalle" && b.z < zTop + 10 && b.z + b.h > zTop + 0.3)
    .map(rectDe);
  const libre = (r: Rect, zTop = 36) => !interdits.some((i) => chevauche(r, i, 3)) && !obstacles(zTop).some((o) => chevauche(r, o, 0.5));
  const comptoirs = boites.filter((b) => b.k === "comptoir" && !b.rot);
  const occupes: Rect[] = [];
  const poser = (p: PoseModele, r?: Rect) => { out.push(p); if (r) occupes.push(r); };
  const pasOccupe = (r: Rect) => !occupes.some((o) => chevauche(r, o, 2));

  // centre du comptoir le plus proche (orientation des tabourets)
  const versComptoir = (x: number, y: number): number => {
    let best: Boite | null = null, dmin = Infinity;
    for (const c of comptoirs) {
      const cx = Math.max(c.x, Math.min(x, c.x + c.w)), cy = Math.max(c.y, Math.min(y, c.y + c.d));
      const d = Math.hypot(cx - x, cy - y);
      if (d < dmin) { dmin = d; best = c; }
    }
    if (!best) return 0;
    let cx = Math.max(best.x, Math.min(x, best.x + best.w)), cy = Math.max(best.y, Math.min(y, best.y + best.d));
    // sous le débord du comptoir : regarder vers le centre du comptoir
    if (Math.hypot(cx - x, cy - y) < 0.5) { cx = best.x + best.w / 2; cy = best.y + best.d / 2; }
    return angleVers(cx - x, cy - y);
  };

  // styles choisis par le client : modèles fabriqués ; styles d'origine (ou non offerts) : modèles GLB d'avant
  const st = scene.styles;
  const styleDe = (k: "styleTabourets" | "styleChaises") => (st?.[k] ? choix.styles?.[k] ?? st[k]!.defaut : "classique");
  const styleTab = styleDe("styleTabourets"), styleCh = styleDe("styleChaises");
  for (const m of actifs) {
    const id = m.id;
    if (m.type === "tabourets") {
      const zs = m.hauteurAssise ?? 25;
      for (const [x, y] of m.positions) {
        const cx = x + 7, cy = y + 7;
        const rot = versComptoir(cx, cy);
        if (styleTab !== "classique") poser({ nom: "assise", pos: { x: cx, y: cy, z: 0 }, rotation: rot, module: id, remplace: "tout", hauteur: zs, genre: "tabouret", style: styleTab, fini: choix.styles?.finiTabourets ?? st?.finiTabourets?.defaut });
        else poser({ nom: "tabouret", pos: { x: cx, y: cy, z: 0 }, rotation: rot, module: id, remplace: "tout", hauteur: zs + 1 });
      }
    } else if (m.type === "luminaires") {
      const zb = m.hauteurBas ?? 66;
      const forme = st?.styleLuminaires ? formeLuminaires(scene, choix, m, actifs) : null;
      for (const [x, y] of m.positions) {
        if (forme && forme.style !== "globe") {
          poser({ nom: "luminaire", pos: { x, y, z: zb }, rotation: Math.atan2(-forme.axe[1], forme.axe[0]), module: id, remplace: "tout", plafond: P, style: forme.style, fini: forme.fini ?? undefined, ...(forme.longueur ? { longueur: forme.longueur } : {}) });
        } else poser({ nom: "suspension", pos: { x, y, z: zb }, rotation: 0, module: id, remplace: "tout", plafond: P });
      }
    } else if (m.type === "table") {
      // mêmes places que les blocs de build/modules.ts ; chaque chaise regarde la table
      const n = m.chaises ?? 6, { x, y, w, d } = m;
      const longY = d >= w, len = longY ? d : w, rep = repartitionChaises(n, len), parCote = rep.cotes[0];
      const pas = Math.min(27, len / Math.max(1, parCote));
      const chaiseEn = (px: number, py: number, rot: number) => {
        if (styleCh !== "classique") poser({ nom: "assise", pos: { x: px, y: py, z: 0 }, rotation: rot, module: id, remplace: "chaises", genre: "chaise", style: styleCh, fini: choix.styles?.finiChaises ?? st?.finiChaises?.defaut });
        else poser({ nom: "chaise", pos: { x: px, y: py, z: 0 }, rotation: rot, module: id, remplace: "chaises" });
      };
      for (let b = 0; b < rep.bouts; b++) {
        if (longY) chaiseEn(x + w / 2, b === 0 ? y - 9 : y + d + 9, angleVers(0, b === 0 ? 1 : -1));
        else chaiseEn(b === 0 ? x - 9 : x + w + 9, y + d / 2, angleVers(b === 0 ? 1 : -1, 0));
      }
      for (let cote = 0; cote < 2; cote++) {
        const k = rep.cotes[cote];
        for (let i = 0; i < k; i++) {
          const c = (longY ? y : x) + len / 2 + (i - (k - 1) / 2) * pas;
          const px = longY ? (cote === 0 ? x - 9 : x + w + 9) : c;
          const py = longY ? c : (cote === 0 ? y - 9 : y + d + 9);
          const rot = longY ? angleVers(cote === 0 ? 1 : -1, 0) : angleVers(0, cote === 0 ? 1 : -1);
          if (styleCh !== "classique") poser({ nom: "assise", pos: { x: px, y: py, z: 0 }, rotation: rot, module: id, remplace: "chaises", genre: "chaise", style: styleCh, fini: choix.styles?.finiChaises ?? st?.finiChaises?.defaut });
          else poser({ nom: "chaise", pos: { x: px, y: py, z: 0 }, rotation: rot, module: id, remplace: "chaises" });
        }
      }
      // plante au centre de la table
      const H = m.hauteur ?? 29.5;
      poser({ nom: "plante", pos: { x: x + w / 2, y: y + d / 2, z: H }, rotation: 0.6, module: id }, { x0: x + w / 2 - 4, y0: y + d / 2 - 4, x1: x + w / 2 + 4, y1: y + d / 2 + 4 });
    } else if (m.type === "evier") {
      // robinet : à la place des blocs « poignees » du module (base haute de 12 po + bec)
      const bs = boites.filter((b) => b.module === id && (b.m === "poignees" || b.robinet));
      const base = bs.find((b) => b.h >= 10), bec = bs.find((b) => b.h <= 2 && b.z > 44);
      if (base && bec) {
        const bx = base.x + base.w / 2, by = base.y + base.d / 2, ex = bec.x + bec.w / 2, ey = bec.y + bec.d / 2;
        const rob = robinetDe(scene, choix);
        poser({ nom: "robinet", pos: { x: bx, y: by, z: base.z }, rotation: angleVers(ex - bx, ey - by), module: id, remplace: "robinet", ...(rob && rob.style !== "colDeCygne" ? { style: rob.style } : {}) });
      }
    }
  }

  // bol de fruits : centre du comptoir de chaque îlot / péninsule, décalé le long si l'évier ou la plaque y sont
  for (const m of actifs) {
    if (m.type !== "ilot" && m.type !== "peninsule") continue;
    const c = comptoirs.find((b) => b.module === m.id);
    if (!c) continue;
    const long = c.w >= c.d;
    const L = long ? c.w : c.d;
    for (const f of [0.5, 0.3, 0.7, 0.15, 0.85]) {
      const cx = long ? c.x + c.w * f : c.x + c.w / 2, cy = long ? c.y + c.d / 2 : c.y + c.d * f;
      const r = { x0: cx - 6, y0: cy - 6, x1: cx + 6, y1: cy + 6 };
      if (L * Math.min(f, 1 - f) < 7 || !libre(r, c.z + c.h)) continue;
      poser({ nom: "bol-fruits", pos: { x: cx, y: cy, z: c.z + c.h }, rotation: 0.4 }, r);
      break;
    }
  }

  // planche à découper (puis plante si la table n'en a pas) : comptoirs muraux libres, du plus long au plus court
  const muraux = comptoirs
    // jamais sur le comptoir d'une vanité de salle de bain (ni planche ni plante)
    .filter((c) => { const t = c.module ? typeDe.get(c.module) : undefined; return t !== "ilot" && t !== "peninsule" && t !== "vanite" && c.z + c.h < 40 && c.surMur; })
    .sort((a, b) => Math.max(b.w, b.d) - Math.max(a.w, a.d) || a.x - b.x || a.y - b.y);
  const murs = new Map(mursActifs(scene, choix).map(({ mur }) => [mur.id, mur]));
  const murDe = (c: Boite) => (c.surMur ? murs.get(c.surMur) : undefined);
  const aPlante = out.some((p) => p.nom === "plante");
  const voulus: { nom: NomModele; L: number; P: number }[] = [{ nom: "planche", L: 18, P: 10 }];
  if (!aPlante) voulus.push({ nom: "plante", L: 9, P: 9 });
  for (const v of voulus) {
    let fait = false;
    for (const c of muraux) {
      if (fait) break;
      // sens du comptoir = sens du mur qui le porte (un bout de comptoir peut être moins large que profond)
      const mur = murDe(c);
      const long = mur ? Math.abs(mur.a[0] - mur.de[0]) >= Math.abs(mur.a[1] - mur.de[1]) : c.w >= c.d;
      const L = long ? c.w : c.d;
      // ni sur une bande de débord ni sur un morceau étroit autour de l'évier : il faut la profondeur de l'objet
      if (L < v.L + 4 || c.debordComptoir || (long ? c.d : c.w) < v.P + 4) continue;
      // l'arrière est le côté le plus près de la ligne du mur
      let arriereMin = true; // arrière = y0 (long) ou x0 (sinon)
      if (mur) {
        const mx = (mur.de[0] + mur.a[0]) / 2, my = (mur.de[1] + mur.a[1]) / 2;
        arriereMin = long ? Math.abs(my - c.y) < Math.abs(my - (c.y + c.d)) : Math.abs(mx - c.x) < Math.abs(mx - (c.x + c.w));
      }
      // la plante va au bout ; la planche, aux deux tiers
      const fractions = v.nom === "plante" ? [0.08, 0.92] : [0.66, 0.33, 0.5];
      for (const f of fractions) {
        const s = (long ? c.x : c.y) + Math.min(Math.max(L * f, v.L / 2 + 2), L - v.L / 2 - 2);
        const t = arriereMin ? (long ? c.y : c.x) + 2 + v.P / 2 : (long ? c.y + c.d : c.x + c.w) - 2 - v.P / 2;
        const cx = long ? s : t, cy = long ? t : s;
        const hw = long ? v.L / 2 : v.P / 2, hd = long ? v.P / 2 : v.L / 2;
        const r = { x0: cx - hw, y0: cy - hd, x1: cx + hw, y1: cy + hd };
        if (!libre(r, c.z + c.h) || !pasOccupe(r)) continue;
        // planche : grand côté le long du mur, légèrement de biais ; avant (+z) vers la pièce
        const versPiece = long ? angleVers(0, arriereMin ? 1 : -1) : angleVers(arriereMin ? 1 : -1, 0);
        const rot = v.nom === "planche" ? versPiece + 0.12 : 0.5;
        poser({ nom: v.nom, pos: { x: cx, y: cy, z: c.z + c.h }, rotation: rot }, r);
        fait = true;
        break;
      }
    }
  }
  return out;
}

/**
 * Le maillage `userData` du moteur ({ module, m, k }) appartient-il aux blocs qu'une pose remplace ?
 * `hauteurBas`, `hauteur` : bas et hauteur du maillage (po) pour distinguer chaises et table.
 * Les maillages des modèles posés (`userData.modele`) ne sont jamais des blocs à cacher.
 */
export function blocRemplace(ud: { module?: string; m?: string; modele?: string; robinet?: boolean }, poses: PoseModele[], hauteurBas?: number, hauteur?: number): boolean {
  if (!ud.module || ud.modele) return false;
  for (const p of poses) {
    if (p.module !== ud.module || !p.remplace) continue;
    if (p.remplace === "tout") return true;
    // seulement les blocs du robinet (marqués) : la bonde au fini des poignées reste (QA 2026-12-05)
    if (p.remplace === "robinet" && ud.robinet) return true;
    // chaises de build/modules.ts : assise (z 0, h 18) et dossier (z 18, h 16) ; pieds de la table : h ≥ 20
    if (p.remplace === "chaises" && hauteurBas !== undefined && hauteur !== undefined && ((hauteurBas < 0.5 && Math.abs(hauteur - 18) < 0.5) || (Math.abs(hauteurBas - 18) < 0.5 && Math.abs(hauteur - 16) < 0.5))) return true;
  }
  return false;
}
