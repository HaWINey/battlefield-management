/**
 * Matériaux PBR du configurateur : relief (normalMap) et brillance variable (roughnessMap) en plus de l'albédo.
 *
 * Deux sources :
 * - FICHIERS (textures CC0 préparées par scripts/configurateur/preparer-textures.py, servies à <base>/textures/<nom>/) :
 *   quartz, concrete, platre, peinture (= platre plus fin), grain, butcher, planks (pose droite par défaut).
 *   quartzBold (Calacatta) garde ses GROSSES veines dessinées (textures.ts) : seule la carte de brillance du quartz
 *   s'y ajoute (la photo aux veines douces ne ressemblait pas à la pastille).
 *   Chargement asynchrone ; en attendant (ou en cas d'échec), la texture procédurale de textures.ts reste en place.
 * - MOTIFS À JOINTS générés au runtime (poses.ts) : zellige, subway, herring, herringWood, square, largetile, carrelage,
 *   et tout plancher / céramique dont le client choisit une autre pose ou un autre format.
 *
 * Couleurs : l'albédo est gris (luminance moyenne voisine de celle de textures.ts), teinté par `color` du matériau.
 * Rugosité : fichiers = carte RELATIVE (moyenne connue) → roughness = rugosité du fini / moyenne ; motifs = carte
 * ABSOLUE (joints mats) → roughness = 1. La rugosité d'origine est gardée dans userData.pbrRugositeBase.
 *
 * Navigateur seulement. Aucune journalisation (moteur client silencieux).
 */

import * as THREE from "three";
import { texture } from "./textures";
import type { FormeSpeciale } from "./ceramique";
import { cartesMotif, MOTIF_PAR_TEXTURE, posePermise, type Pose } from "./poses";
import { RUGOSITE_FINI_CARREAU, type FiniCarreau } from "../scene/equipements-liste";

export type QualitePbr = "haute" | "basse";

export interface OptionsPbr {
  /** Racine des fichiers publics : "/3d" (CRM) ou "<AUTH_URL>/3d" (app MCP). */
  base?: string;
  qualite?: QualitePbr;
  /** Appelé quand une texture arrive (le moteur rend à la demande). */
  surCharge?: () => void;
  /** Motif de pose choisi par le client (céramique, zellige, plancher de bois). */
  pose?: Pose;
  /** Format du carreau ou de la lame (« 3x6 », « 24x24 », bois « 6x48 »). */
  format?: string;
  /** Forme du carreau (hexagone, arabesque, écaille, penny) : pose propre. */
  forme?: FormeSpeciale;
  /** Couleur du joint (#rrggbb) ; absente = joint assorti (teinté par la couleur du fini). */
  joint?: string;
  /** Largeur du joint (po). */
  largeurJoint?: number;
  /** Fini du carreau (lustré, satiné, mat, zellige ondulé) : rugosité de la glaçure ; ondulé = reflets irréguliers. */
  fini?: Exclude<FiniCarreau, "origine">;
}

interface JeuFichiers {
  dossier: string;
  /** Taille couverte par l'image (po) : [largeur, hauteur]. */
  pouces: [number, number];
  normal: boolean;
  normalScale: number;
  /** Faux : l'albédo procédural (textures.ts) est gardé, seules rugosité (et normale) viennent du fichier. */
  albedo?: boolean;
  /** Faux : rugosité uniforme (celle du fini), sans carte (peinture des armoires : la carte faisait des taches brillantes). */
  carteRugosite?: boolean;
  /** Moyenne de la carte de rugosité (manifeste.json du script). */
  moyenneRugosite: number;
}

/** Réglages des fichiers (repris de public/3d/textures/manifeste.json). */
export const JEUX_PBR: Record<string, JeuFichiers> = {
  quartz: { dossier: "quartz", pouces: [60, 60], normal: false, normalScale: 0, moyenneRugosite: 0.5 },
  quartzBold: { dossier: "quartz", pouces: [60, 60], normal: false, normalScale: 0, moyenneRugosite: 0.5, albedo: false },
  concrete: { dossier: "concrete", pouces: [43.3, 21.65], normal: true, normalScale: 0.3, moyenneRugosite: 0.5 },
  platre: { dossier: "platre", pouces: [39.4, 39.4], normal: true, normalScale: 0.6, moyenneRugosite: 0.5 },
  // peinture des armoires : même plâtre, grain plus fin et relief très discret (pelure d'orange)
  peinture: { dossier: "platre", pouces: [16, 16], normal: true, normalScale: 0.15, moyenneRugosite: 0.5, carteRugosite: false },
  grain: { dossier: "grain", pouces: [72, 72], normal: true, normalScale: 0.8, moyenneRugosite: 0.5 },
  butcher: { dossier: "butcher", pouces: [36, 36], normal: true, normalScale: 1, moyenneRugosite: 0.5 },
  planks: { dossier: "planks", pouces: [48, 48], normal: true, normalScale: 1, moyenneRugosite: 0.508 },
};

/** Fichiers à précharger (chemins sous <base>). */
export function fichiersPbr(base = "/3d"): string[] {
  const dossiers = new Map<string, { n: boolean; a: boolean }>();
  for (const j of Object.values(JEUX_PBR)) {
    const d = dossiers.get(j.dossier) ?? { n: false, a: false };
    dossiers.set(j.dossier, { n: d.n || j.normal, a: d.a || j.albedo !== false });
  }
  const r: string[] = [];
  for (const [d, { n, a }] of dossiers) {
    if (a) r.push(`${base}/textures/${d}/albedo.jpg`);
    r.push(`${base}/textures/${d}/rugosite.jpg`);
    if (n) r.push(`${base}/textures/${d}/normal.jpg`);
  }
  return r;
}
export const FICHIERS_PBR = fichiersPbr("/3d");

/** Vrai si `nom` a un traitement PBR (fichier ou motif). */
export function aPbr(nom: string | null | undefined): boolean {
  return !!nom && (nom in JEUX_PBR || nom in MOTIF_PAR_TEXTURE);
}

// --- Chargement (cache par URL, partagé entre matériaux) --------------------------------------------------

const chargeur = new THREE.TextureLoader();
chargeur.setCrossOrigin("anonymous");
const images = new Map<string, Promise<THREE.Texture>>();

function charger(url: string): Promise<THREE.Texture> {
  let p = images.get(url);
  if (!p) {
    p = chargeur.loadAsync(url);
    p.catch(() => images.delete(url)); // un échec n'est pas gardé : réessai au prochain appel
    images.set(url, p);
  }
  return p;
}

/** Texture configurée pour un jeu (clone léger si le même fichier sert à deux jeux avec des répétitions différentes). */
const configurees = new Map<string, THREE.Texture>();
function configurer(src: THREE.Texture, cle: string, jeu: JeuFichiers, couleur: boolean, aniso: number): THREE.Texture {
  const deja = configurees.get(cle);
  if (deja) return deja;
  const t = configurees.size && [...configurees.values()].some((x) => x === src) ? src.clone() : src;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / jeu.pouces[0], 1 / jeu.pouces[1]);
  t.colorSpace = couleur ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  configurees.set(cle, t);
  return t;
}

// --- Application ----------------------------------------------------------------------------------------

/**
 * Pose map / normalMap / roughnessMap sur `mat` pour la texture `nomTexture` (nom de textures.ts / du catalogue).
 * À appeler juste après la création du matériau (rugosité et couleur du fini déjà posées). Idempotent.
 * Renvoie la promesse de l'arrivée des fichiers (null : rien à attendre), qui ne rejette jamais.
 */
export function appliquerPbr(mat: THREE.MeshStandardMaterial, nomTexture: string, opts: OptionsPbr = {}): Promise<void> | null {
  const base = (opts.base ?? "/3d").replace(/\/$/, ""), qualite = opts.qualite ?? "haute";
  const ud = mat.userData as { pbrRugositeBase?: number; pbrCle?: string; pbrCouleur?: string };
  if (ud.pbrRugositeBase === undefined) ud.pbrRugositeBase = mat.roughness;
  if (ud.pbrCouleur === undefined) ud.pbrCouleur = "#" + mat.color.getHexString();
  const motif = MOTIF_PAR_TEXTURE[nomTexture];
  // fini du carreau choisi (céramique et zellige) : rugosité de la glaçure à la place de celle du fini
  const fini = motif && motif.genre !== "bois" ? opts.fini : undefined;
  const rugBase = fini ? RUGOSITE_FINI_CARREAU[fini] : ud.pbrRugositeBase;
  const parDefaut = !opts.pose && !opts.format && !opts.forme && !opts.largeurJoint && !opts.joint && !fini;
  const cle = `${nomTexture}|${opts.pose ?? ""}|${opts.format ?? ""}|${opts.forme ?? ""}|${opts.joint ?? ""}|${opts.largeurJoint ?? ""}|${fini ?? ""}|${qualite}|${base}`;
  if (ud.pbrCle === cle) return null;
  ud.pbrCle = cle;

  // 1. motif à joints généré (sauf le plancher droit par défaut, qui a ses fichiers photo)
  const planchePhoto = nomTexture === "planks" && (parDefaut || (posePermise("bois", opts.pose ?? "droite") === "droite" && (!opts.format || opts.format === motif.format)));
  if (motif && !planchePhoto) {
    // joint de couleur : la couleur du carreau passe dans l'albédo, le matériau devient blanc
    const joint = motif.genre !== "bois" && opts.joint ? opts.joint : undefined;
    // zellige ondulé sur un carreau ordinaire : surface bosselée et reflets irréguliers carreau par carreau
    const ondule = fini === "zellige" && motif.genre === "ceramique";
    const c = cartesMotif(motif.genre, opts.format ?? motif.format, opts.pose ?? motif.pose, qualite, { forme: opts.forme, largeurJoint: opts.largeurJoint, joint, teinte: joint ? ud.pbrCouleur : undefined, ...(ondule ? { ondule } : {}) });
    if (joint) mat.color.set("#ffffff");
    mat.map = c.albedo;
    mat.normalMap = c.normal;
    mat.normalScale.set(c.force, c.force);
    mat.roughnessMap = c.rugosite(rugBase);
    mat.roughness = 1;
    mat.needsUpdate = true;
    return null;
  }

  // 2. fichiers : repli procédural tout de suite, vraies textures à l'arrivée
  const jeu = JEUX_PBR[nomTexture];
  if (!jeu) return null;
  if (!mat.map) { const t = texture(nomTexture); if (t) { mat.map = t; mat.needsUpdate = true; } }
  const aniso = qualite === "basse" ? 4 : 8, rac = `${base}/textures/${jeu.dossier}/`;
  const avecAlbedo = jeu.albedo !== false;
  const attentes: Promise<THREE.Texture | null>[] = [avecAlbedo ? charger(rac + "albedo.jpg") : Promise.resolve(null), charger(rac + "rugosite.jpg")];
  if (jeu.normal) attentes.push(charger(rac + "normal.jpg"));
  return Promise.all(attentes).then(([a, r, n]) => {
    if (ud.pbrCle !== cle || !r) return; // le matériau a changé de texture entre-temps
    if (a) mat.map = configurer(a, `${nomTexture}|a|${base}`, jeu, true, aniso);
    if (jeu.carteRugosite !== false) {
      mat.roughnessMap = configurer(r, `${nomTexture}|r|${base}`, jeu, false, aniso);
      mat.roughness = Math.min(2, rugBase / jeu.moyenneRugosite);
    }
    if (n) {
      mat.normalMap = configurer(n, `${nomTexture}|n|${base}`, jeu, false, aniso);
      mat.normalScale.set(jeu.normalScale, jeu.normalScale);
    }
    mat.needsUpdate = true;
    opts.surCharge?.();
  }, () => { /* repli : la texture procédurale reste */ });
}

/** Précharge les fichiers (ex. au montage du moteur, pendant que la scène se construit). */
export function prechargerPbr(base = "/3d"): Promise<void> {
  return Promise.allSettled(fichiersPbr(base.replace(/\/$/, "")).map(charger)).then(() => undefined);
}
