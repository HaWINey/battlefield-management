/**
 * Moteur 3D du configurateur (three.js). Un seul moteur pour l'éditeur interne, la page client, l'aperçu
 * dans Claude et le worker de capture. Tout ce qu'il affiche vient de la scène JSON (build/).
 *
 * Rendu à la demande (pas de boucle permanente). Rendu « réaliste » (HDRI d'intérieur, soleil par la fenêtre, vue
 * extérieure, DEL sous les armoires, textures PBR et motifs de pose, armoires aux arêtes adoucies et styles de portes,
 * modèles GLB et petit décor) ou « simple » (couleurs plates et traits, inchangé). Les fichiers (textures, HDRI,
 * modèles) arrivent en différé : tant qu'ils manquent, ou s'ils sont bloqués, le procédural et les blocs restent.
 *
 * ⚠️ Importe three.js : à charger seulement par import différé (next/dynamic, import()).
 */

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { construireBoites, englobante, modulesActifs, type Boite } from "../build";
import { cadrageDetail, detailDe, type QuoiDetail } from "./gros-plan";
import { encastres } from "../scene/mobilier";
import {
  COULEURS_FIXES, FAMILLE_DU_ROLE, finiDe, parametresMateriau, textureMateriau, type FiniCatalogueEntree,
} from "../materials/catalogue";
import { texture } from "../materials/textures";
import { appliquerPbr, aPbr, prechargerPbr, type QualitePbr } from "../materials/pbr";
import { cleMotif, motifResolu, type MotifResolu } from "../materials/ceramique";
import { CLES_CERAMIQUE, ROLE_DU_STYLE, rugositePeinture, type CleStyle } from "../scene/styles";
import { FINIS_CARREAU_DOUCHE } from "../scene/salle-de-bain-liste";
import { styleArmoiresDe, zoneArmoiresDe } from "../scene/armoires";
import { robinetDe } from "../scene/equipements";
import { Eclairage, parametresVerre } from "./eclairage";
import { boiteArrondie, corpsArmoire, facesParModule, portesShakerV2 } from "./geometrie";
import { uvMonde, veutUvMonde } from "./uv-monde";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { construireCoin3d } from "./coins-3d";
import { piecesAmenagements, positionSuiveur, type SuiveurAmenagement } from "./amenagements";
import { bandeInterieure, lueurTiroir } from "./eclairage-armoires";
import { COULEURS_DEL, eclairageArmoires } from "../scene/eclairage-armoires";
import { calculerMoulures } from "../scene/moulures";
import { construireMoulures3d } from "./moulures3d";
import { traitsFacade } from "./traits-portes";
import { construireGadget3d } from "./gadgets3d";
import {
  adoucir, aTiroir, avancer, portesParDefaut, facadeEmpilee, clesBoites, mouvement, ouvrantsElectro, ouvrantsSimples, piecesCaisson, piecesElectro, piecesLaveVaisselle,
  piecesOuvrantElectro, piecesTiroir, pivotOuvrant, repereFace, tPivotElectro, type BoitePlan, type Ouvrant, type RolePiece,
} from "./ouvrants";
import { allumerModeles, blocRemplace, decorAuto, placerModele, prechargerModeles, retirerModeles, type PoseModele } from "./modeles";
import {
  completerChoix, ROLES_FINIS, type Choix, type ConfigScene, type Materiau, type ModeMurs, type RoleFini, type Vue,
} from "../scene/schema";

export interface OptionsMoteur {
  catalogue: FiniCatalogueEntree[];
  realiste?: boolean;
  /** Contrôles souris / tactile (faux pour une capture sans écran). */
  interactif?: boolean;
  fond?: string;
  /** Plafond de résolution (devicePixelRatio). */
  pixelRatioMax?: number;
  /** Ombres de contact (occlusion ambiante) : défaut = vrai sur ordinateur, faux sur petit écran tactile. */
  occlusion?: boolean;
  /**
   * Racine des fichiers 3D publics (textures, HDRI, modèles) : "/3d" (défaut) ou une URL absolue (app MCP, servie
   * ailleurs que le CRM). Fichiers bloqués ou absents : repli procédural et blocs.
   */
  base3d?: string;
}

export type Ambiance = "jour" | "soir";
/** Ce sur quoi cadrer la caméra : une zone, un rôle de fini ou un mur. */
export interface CibleCadrage { zone?: string; role?: RoleFini; mur?: string; /** Style qui vient de changer (gros plan sur le détail). */ style?: string }

/** Ce que touche un clic ou un survol. */
export interface Pioche {
  zone?: string;
  role?: RoleFini;
  materiau: Materiau;
  module?: string;
  estMur: boolean;
  /** Point touché en coordonnées du plan : [x, y, hauteur] (po). */
  point: [number, number, number];
  /** Porte ou tiroir touché (identifiant pour basculer()). */
  ouvrant?: string;
}

/**
 * Armoire ou électroménager qui peut s'ouvrir : corps plein (fermé) ou caisson creux (dès qu'une façade est ouverte).
 * `panneaux` : pièces montrées seulement avec le creux (panneau plein du mode simple, portes et bacs du frigo).
 */
interface CaissonVivant {
  boite: Boite; corps: THREE.Object3D; creux: THREE.Group | null; ouvrants: OuvrantVivant[]; panneaux: THREE.Object3D[];
  /** Armoire de coin : caisson creux et intérieur propres (rendu/coins-3d.ts). */
  fabriquerCreux?: () => THREE.Group;
  /** Aménagements qui bougent après l'ouverture d'une porte (tiroirs à l'anglaise, tablette du mélangeur). */
  suiveurs?: { s: SuiveurAmenagement; groupe: THREE.Group }[];
  /** Four mural dans une colonne : la colonne qui le loge (elle se creuse quand le four s'ouvre, sinon sa caisse pleine
   *  bouche la cavité) ; `invites` : les électros qu'elle loge. */
  hote?: CaissonVivant;
  invites?: CaissonVivant[];
}
/** Porte ou tiroir dans la scène : t = 0 fermé … 1 ouvert. */
interface OuvrantVivant {
  o: Ouvrant;
  groupe: THREE.Group;
  /** Position fermée du groupe (pivot de la porte ; origine d'un tiroir). */
  base: THREE.Vector3;
  angle: number;
  /** Axe de rotation de three.js : y (porte), x ou z (abattant : four, lave-vaisselle). */
  axe: "x" | "y" | "z";
  course: THREE.Vector3;
  /** Fond sombre derrière la façade (caché dès qu'elle s'ouvre). */
  fond: THREE.Mesh | null;
  /** Mode simple : panneau montré seulement quand l'armoire est ouverte (fermée, les traits seuls, comme avant). */
  panneau: THREE.Mesh | null;
  caisson: CaissonVivant;
  t: number;
  /** Mouvement propre (armoire de coin : porte pliante, plateaux) ; vrai = remplace le mouvement standard. */
  anime?: (e: number) => boolean;
}

export interface PointEcran { x: number; y: number; visible: boolean; /** Devant la caméra (même hors cadre). */ devant?: boolean }

/**
 * Glisser-déposer (éditeur, onglet Mesures) : `saisir` dit si le pointeur saisit quelque chose ; pendant le glisser,
 * la caméra ne bouge pas et aucune porte ne s'ouvre ; `lacher` à la fin (ou à l'annulation du pointeur).
 */
export interface Glisseur {
  saisir(p: Pioche, e: PointerEvent): boolean;
  bouger(e: PointerEvent): void;
  lacher(e: PointerEvent | null): void;
}

const HAUTEUR_COUPE = 42;
const FIXES_SET = new Set(Object.keys(COULEURS_FIXES));

/** Vue → position de caméra (three.js : y = hauteur, z = y du plan). */
export function positionCamera(v: Pick<Vue, "cible" | "distance" | "theta" | "phi">): { cible: THREE.Vector3; position: THREE.Vector3 } {
  const cible = new THREE.Vector3(v.cible[0], v.cible[2], v.cible[1]);
  const sp = Math.sin(v.phi);
  const position = new THREE.Vector3(
    cible.x + v.distance * sp * Math.sin(v.theta),
    cible.y + v.distance * Math.cos(v.phi),
    cible.z + v.distance * sp * Math.cos(v.theta),
  );
  return { cible, position };
}

export class MoteurConfigurateur {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene3d = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 1, 5000);
  private groupe = new THREE.Group();
  private hemi = new THREE.HemisphereLight(0xffffff, 0xb8a88f, 0.85);
  private soleil = new THREE.DirectionalLight(0xffffff, 0.45);
  private appoint = new THREE.DirectionalLight(0xffffff, 0.28);
  private env: THREE.Texture;
  private pmrem: THREE.PMREMGenerator;
  private catalogue: FiniCatalogueEntree[];
  private realiste: boolean;
  private murs: ModeMurs = "plein";
  private sceneCfg: ConfigScene | null = null;
  private choix: Choix = { variantes: {}, finis: {} };
  private boites: Boite[] = [];
  /** Encastrés au plafond choisis (positions du plan). */
  private encastres: [number, number][] = [];
  private selection: string | null = null;
  private survol: string | null = null;
  private ctl = { cible: new THREE.Vector3(110, 10, 150), r: 430, theta: 0.55, phi: 0.85 };
  private rafEnAttente = 0;
  private obs: ResizeObserver | null = null;
  private ecouteurs: (() => void)[] = [];
  private rayon = new THREE.Raycaster();
  private surClic: ((p: Pioche | null, e: PointerEvent) => void) | null = null;
  private surSurvol: ((p: Pioche | null, e: PointerEvent) => void) | null = null;
  private surCamera: (() => void) | null = null;
  private detruit = false;
  private composer: EffectComposer | null = null;
  private ao: GTAOPass | null = null;
  private occlusion: boolean;
  private ambiance: Ambiance = "jour";
  private lumieresSoir = new THREE.Group();
  /** Murs : maillage, normale vers la pièce (x, z de three), centre, hauteur d'origine. */
  private mursMaillages: { mesh: THREE.Mesh; n: THREE.Vector2; c: THREE.Vector2; module?: string; h: number; z: number; mur: boolean }[] = [];
  private anim = 0;
  private fond = "#e9e6e1";
  private bornes: { x0: number; x1: number; z0: number; z1: number } | null = null;
  private base3d: string;
  /** Textures 1K et filtrage réduit quand l'occlusion est coupée (cellulaire, vignettes). */
  private qualite: QualitePbr;
  private eclairage: Eclairage | null = null;
  /** Environnement HDRI d'intérieur (null tant qu'il n'est pas arrivé : RoomEnvironment). */
  private envHdri: THREE.Texture | null = null;
  /** Modèles GLB et décor (hors de `groupe` : géométries partagées, jamais libérées avec la scène). */
  private modeles = new THREE.Group();
  private genModeles = 0;
  /** Chargements en cours (textures, modèles, HDRI) : pret() les attend. */
  private attentes = new Set<Promise<unknown>>();
  /** Portes et tiroirs (F2) : vivants (scène courante), cibles gardées d'une reconstruction à l'autre. */
  private ouvrants = new Map<string, OuvrantVivant>();
  private caissons = new Map<string, CaissonVivant>();
  private cibles = new Map<string, boolean>();
  private defautOuvert = false;
  private animOuv = 0;
  private ouvrirAuClic = true;
  private surOuverture: ((ouverts: number, total: number) => void) | null = null;
  private glisseur: Glisseur | null = null;

  constructor(readonly hote: HTMLElement, opts: OptionsMoteur) {
    this.catalogue = opts.catalogue;
    this.realiste = opts.realiste ?? true;
    this.occlusion = opts.occlusion ?? !(typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches && Math.min(window.innerWidth, window.innerHeight) < 700);
    this.base3d = (opts.base3d ?? "/3d").replace(/\/$/, "");
    this.qualite = this.occlusion ? "haute" : "basse";
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(opts.pixelRatioMax ?? 2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const cv = this.renderer.domElement;
    cv.style.display = "block";
    cv.style.touchAction = "none";
    hote.appendChild(cv);
    this.fond = opts.fond ?? "#e9e6e1";
    this.scene3d.background = new THREE.Color(this.fond);
    this.scene3d.add(this.hemi);
    const s = this.soleil;
    s.position.set(260, 380, -120);
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    Object.assign(s.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 10, far: 1200 });
    s.shadow.bias = -0.0005;
    s.shadow.radius = 3;
    s.target.position.set(106, 0, 150);
    this.scene3d.add(s, s.target);
    this.appoint.position.set(-200, 200, 400);
    this.scene3d.add(this.appoint);
    this.scene3d.add(this.groupe);
    this.scene3d.add(this.modeles);
    this.scene3d.add(this.lumieresSoir);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.env = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.soleilSimple = { position: s.position.clone(), cible: s.target.position.clone(), camera: { left: -300, right: 300, top: 300, bottom: -300, near: 10, far: 1200 } };
    this.preparerComposer();
    this.appliquerModeRendu();
    if (opts.interactif !== false) this.brancherControles();
    if (typeof ResizeObserver !== "undefined") {
      this.obs = new ResizeObserver(() => this.redimensionner());
      this.obs.observe(hote);
    }
    this.redimensionner();
  }

  // ------------------------------------------------------------------ API

  /** Charge une scène (et des choix facultatifs) ; cadre la première vue au premier chargement. */
  setScene(scene: ConfigScene, choix?: Partial<Choix> | null): void {
    const premiere = !this.sceneCfg;
    this.sceneCfg = scene;
    this.choix = completerChoix(scene, choix ?? this.choix);
    this.construire();
    if (premiere) {
      const v = scene.vues[0];
      if (v) this.setVue(v, { anime: false }); else this.vueAuto();
    }
  }

  getChoix(): Choix { return { variantes: { ...this.choix.variantes }, finis: { ...this.choix.finis }, murs: { ...(this.choix.murs ?? {}) } }; }

  /** Change des choix (fondu doux) ; renvoie ce qui a changé (pour cadrer la caméra dessus). */
  setChoix(partiel: Partial<Choix>, opts: { fondu?: boolean } = {}): CibleCadrage | null {
    if (!this.sceneCfg) return null;
    const avant = this.choix;
    this.choix = completerChoix(this.sceneCfg, {
      variantes: { ...avant.variantes, ...(partiel.variantes ?? {}) },
      finis: { ...avant.finis, ...(partiel.finis ?? {}) },
      murs: { ...(avant.murs ?? {}), ...(partiel.murs ?? {}) },
      styles: { ...(avant.styles ?? {}), ...(partiel.styles ?? {}) },
      // aménagements intérieurs (F3) : par armoire, la liste reçue remplace celle de l'armoire
      ...(avant.amenagements || partiel.amenagements ? { amenagements: { ...(avant.amenagements ?? {}), ...(partiel.amenagements ?? {}) } } : {}),
    });
    const zone = Object.keys(this.choix.variantes).find((z) => this.choix.variantes[z] !== avant.variantes[z]);
    const role = (Object.keys(this.choix.finis) as RoleFini[]).find((r) => this.choix.finis[r] !== avant.finis[r]);
    const mur = Object.keys(this.choix.murs ?? {}).find((m) => this.choix.murs?.[m] !== avant.murs?.[m]);
    const style = Object.keys(this.choix.styles ?? {}).find((k) => this.choix.styles?.[k as keyof NonNullable<Choix["styles"]>] !== avant.styles?.[k as keyof NonNullable<Choix["styles"]>]);
    const amenage = JSON.stringify(this.choix.amenagements ?? {}) !== JSON.stringify(avant.amenagements ?? {});
    if (!zone && !role && !mur && !style && !amenage) return null;
    if (opts.fondu !== false) this.fondu();
    this.construire();
    const roleStyle: RoleFini | undefined = style ? ROLE_DU_STYLE[style as CleStyle] : undefined;
    return zone ? { zone } : mur ? { mur } : role ? { role } : roleStyle ? { role: roleStyle, style } : null;
  }

  setCatalogue(c: FiniCatalogueEntree[]): void { this.catalogue = c; this.construire(); }

  /** Boîtes actuellement dessinées (pour les tests et l'inspection). */
  getBoites(): Boite[] { return this.boites; }

  /** Va à une vue (glissement animé par défaut). Le mode des murs de la vue s'applique, sauf « auto » gardé. */
  setVue(v: Vue | string, opts: { anime?: boolean } = {}): void {
    const vue = typeof v === "string" ? this.sceneCfg?.vues.find((x) => x.id === v) : v;
    if (!vue) return;
    const m = vue.murs ?? (this.murs === "auto" ? "auto" : "plein");
    if (m !== this.murs) { this.murs = m; this.construire(); }
    this.allerA({ cible: new THREE.Vector3(vue.cible[0], vue.cible[2], vue.cible[1]), r: vue.distance * this.reculEcranEtroit(), theta: vue.theta, phi: vue.phi }, opts.anime !== false);
  }

  /** Les vues sont réglées sur un écran d'ordinateur (plus large que haut). Sur un écran étroit (téléphone, iPad debout),
   *  la caméra recule pour garder la même largeur de scène au lieu de couper les côtés. 1 = aucun recul. */
  private reculEcranEtroit(): number {
    const w = this.hote.clientWidth, h = this.hote.clientHeight;
    if (!w || !h) return 1;
    return Math.min(1.6, Math.max(1, 1.25 / (w / h)));
  }

  /** Cadre la caméra sur une zone, un rôle de fini ou un mur (ce qui vient de changer). */
  cadrerSur(c: CibleCadrage, opts: { anime?: boolean } = {}): boolean {
    let bs: Boite[] = [];
    if (c.zone) bs = this.boites.filter((b) => b.zone === c.zone && !b.estMur);
    // îlot : ses boîtes, qu'il ait sa couleur ou qu'il suive le bas
    else if (c.role === "armoiresIlot") bs = this.boites.filter((b) => b.ilot);
    else if (c.mur) bs = this.boites.filter((b) => b.module === `mur:${c.mur}` && b.k === "mur");
    else if (c.role === "murs" || c.role === "mursAccent" || c.role === "plancher") {
      // toute la pièce : la vue d'ensemble (ou la première)
      const v = this.sceneCfg?.vues.find((x) => x.id === "ensemble") ?? this.sceneCfg?.vues[0];
      if (v) { this.setVue(v, opts); return true; }
      return false;
    } else if (c.role) bs = this.boites.filter((b) => b.m === c.role || (c.role === "poignees" && (b.k === "caisson" || b.k === "haut")));
    const e = englobante(bs.filter((b) => !b.sousPlancher));
    if (!e) return false;
    // face avant majoritaire (armoires) ou normale du mur : la caméra se place devant
    let fx = 0, fz = 0;
    for (const b of bs) {
      if (b.normale) { fx += b.normale[0] * b.w * b.h; fz += b.normale[1] * b.w * b.h; continue; }
      const poids = b.w * b.d * b.h;
      if (b.face === "x+") fx += poids; else if (b.face === "x-") fx -= poids; else if (b.face === "y+") fz += poids; else if (b.face === "y-") fz -= poids;
    }
    if (Math.abs(fx) < 1e-6 && Math.abs(fz) < 1e-6) { fx = Math.sin(this.ctl.theta); fz = Math.cos(this.ctl.theta); }
    const theta = Math.atan2(fx, fz);
    const taille = Math.max(e.x1 - e.x0, e.y1 - e.y0, (e.z1 - e.z0) * 1.2, 40);
    // assez loin et assez haut pour passer AU-DESSUS de ce qui est devant (îlot, table) : vue plongeante
    this.allerA({ cible: new THREE.Vector3((e.x0 + e.x1) / 2, Math.min(50, (e.z0 + e.z1) / 2), (e.y0 + e.y1) / 2), r: Math.min(700, Math.max(210, taille * 1.6 + 90)), theta, phi: 1.0 }, opts.anime !== false);
    return true;
  }

  /**
   * Gros plan animé sur un détail (porte de la zone, poignée, évier et robinet, pan de dosseret, couronne,
   * suspension, tabouret…) : rendu/gros-plan.ts. Faux s'il n'y a rien de tel (le cadrage large reste à faire).
   */
  cadrerDetail(q: QuoiDetail, opts: { anime?: boolean; /** Pixels cachés en bas du canevas (tiroir du cellulaire, barre d'outils). */ basLibre?: number } = {}): boolean {
    const d = detailDe(q);
    if (!d || !this.sceneCfg) return false;
    let types = new Map<string, string>();
    try { types = new Map(modulesActifs(this.sceneCfg, this.choix).map((a) => [a.module.id ?? "", a.module.type as string])); } catch { /* scène invalide */ }
    // l'objet doit tenir et être centré dans la partie visible du canevas
    const el = this.renderer.domElement, w = el.clientWidth || 1600, h = el.clientHeight || 1000;
    const c = cadrageDetail(this.boites, d, types, this.ctl.theta, { aspect: w / h, libre: (h - (opts.basLibre ?? 0)) / h });
    if (!c) return false;
    this.allerA({ cible: new THREE.Vector3(c.cible[0], c.cible[2], c.cible[1]), r: c.distance, theta: c.theta, phi: c.phi }, opts.anime !== false);
    return true;
  }

  /**
   * Résolue quand les fichiers demandés jusqu'ici (textures, modèles, HDRI) sont arrivés ou ont échoué, au plus
   * `delaiMs` ; l'image suivante est alors complète (vignettes, captures sans écran).
   */
  async pret(delaiMs = 8000): Promise<void> {
    const fin = Date.now() + delaiMs;
    while (this.attentes.size && Date.now() < fin) {
      await Promise.race([Promise.allSettled([...this.attentes]), new Promise((r) => setTimeout(r, Math.max(0, fin - Date.now())))]);
    }
  }

  /** Ambiance de lumière : jour (fenêtres) ou soir (luminaires allumés, lumière chaude sous les armoires). */
  setAmbiance(a: Ambiance): void { if (a !== this.ambiance) { this.ambiance = a; this.appliquerModeRendu(); this.fondu(); this.construire(); } }
  getAmbiance(): Ambiance { return this.ambiance; }

  /** Ombres de contact (occlusion ambiante). */
  setOcclusion(o: boolean): void { this.occlusion = o; this.preparerComposer(); this.demanderRendu(); }

  /** Couleur de fond (thème clair / sombre). */
  setFond(c: string): void { this.fond = c; if (this.ambiance !== "soir") this.scene3d.background = new THREE.Color(c); this.demanderRendu(); }

  /** Cadrage automatique sur toute la scène. */
  vueAuto(): void {
    const e = englobante(this.boites.filter((b) => !b.sousPlancher));
    if (!e) return;
    const taille = Math.max(e.x1 - e.x0, e.y1 - e.y0);
    this.ctl.cible.set((e.x0 + e.x1) / 2, 10, (e.y0 + e.y1) / 2);
    this.ctl.r = taille * 1.6 + 80; this.ctl.theta = 0.55; this.ctl.phi = 0.8;
    this.appliquerCamera();
  }

  /** Vue courante, au format de la scène (pour enregistrer une vue). */
  vueCourante(): Pick<Vue, "cible" | "distance" | "theta" | "phi" | "murs"> {
    const c = this.ctl;
    return { cible: [round(c.cible.x), round(c.cible.z), round(c.cible.y)], distance: round(c.r), theta: round(c.theta, 3), phi: round(c.phi, 3), murs: this.murs };
  }

  setMurs(m: ModeMurs): void { if (m !== this.murs) { this.murs = m; this.construire(); } }
  /**
   * Visite à hauteur d'yeux (62 po) : glisser = regarder autour, molette / flèches / WASD / deplacer() = marcher.
   * On ne traverse ni les murs ni les meubles. Une vue (setVue, recentrer, cadrerSur) fait sortir de la visite.
   */
  setVisite(actif: boolean): void {
    if (actif === this.visite.actif) return;
    this.presentation(false);
    if (actif) {
      this.murAvantVisite = this.murs;
      if (this.murs !== "plein") { this.murs = "plein"; this.construire(); }
      const depart = this.pointDeDepart();
      this.visite = { actif: true, x: depart.x, z: depart.z, yaw: depart.yaw, pitch: -0.08 };
      this.camera.fov = 65; this.camera.updateProjectionMatrix();
    } else {
      this.visite.actif = false;
      this.camera.fov = 45; this.camera.updateProjectionMatrix();
      if (this.murAvantVisite && this.murAvantVisite !== this.murs) { this.murs = this.murAvantVisite; this.construire(); }
    }
    this.appliquerCamera();
    this.surVisite?.(actif);
  }
  estEnVisite(): boolean { return this.visite.actif; }
  onVisite(cb: ((actif: boolean) => void) | null): void { this.surVisite = cb; }

  /** Marche en visite : avant (pouces, négatif = reculer), côté (pouces, positif = à droite), rotation (radians). */
  deplacer(avant: number, cote = 0, tourner = 0): void {
    if (!this.visite.actif) return;
    const v = this.visite;
    v.yaw += tourner;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
    const nx = v.x + fx * avant + rx * cote, nz = v.z + fz * avant + rz * cote;
    // glisse le long d'un obstacle : essaie le mouvement complet, puis chaque axe
    if (this.libre(nx, nz)) { v.x = nx; v.z = nz; }
    else if (this.libre(nx, v.z)) v.x = nx;
    else if (this.libre(v.x, nz)) v.z = nz;
    this.appliquerCamera();
  }

  private visite = { actif: false, x: 0, z: 0, yaw: 0, pitch: 0 };
  private murAvantVisite: ModeMurs | null = null;
  private surVisite: ((actif: boolean) => void) | null = null;
  private static RAYON_VISITE = 9;

  /** Un point (x, z de three = x, y du plan) est libre : dans la scène, hors des murs et des meubles. */
  private libre(x: number, z: number): boolean {
    const b = this.bornes;
    if (b && (x < b.x0 + 30 || x > b.x1 - 30 || z < b.z0 + 30 || z > b.z1 - 30)) return false;
    const r = MoteurConfigurateur.RAYON_VISITE;
    for (const o of this.boites) {
      if (o.rot || o.k === "dalle" || o.k === "fenetre" || o.marcheMonte || o.sousPlancher) continue;
      if (o.z > 50 || o.z + o.h < 6) continue; // au-dessus de la tête ou au ras du sol
      if (o.k === "porte" || (o.estMur && o.k !== "mur")) continue;
      if (x > o.x - r && x < o.x + o.w + r && z > o.y - r && z < o.y + o.d + r) return false;
    }
    return true;
  }

  /**
   * Départ de la visite : depuis la caméra de la première vue, on avance vers ce qu'elle regarde jusqu'au premier
   * point libre DANS la pièce (on arrive comme sur la photo, en recul) ; repli : près du centre de la pièce.
   */
  private pointDeDepart(): { x: number; z: number; yaw: number } {
    const piece = this.sceneCfg?.pieces.find((p) => !p.contexte) ?? this.sceneCfg?.pieces[0];
    const xs = piece?.polygone.map((p) => p[0]) ?? [this.ctl.cible.x], ys = piece?.polygone.map((p) => p[1]) ?? [this.ctl.cible.z];
    const bx0 = Math.min(...xs) + 14, bx1 = Math.max(...xs) - 14, bz0 = Math.min(...ys) + 14, bz1 = Math.max(...ys) - 14;
    const dans = (x: number, z: number) => x >= bx0 && x <= bx1 && z >= bz0 && z <= bz1;
    const vue = this.sceneCfg?.vues[0];
    const regarde = (x: number, z: number, tx: number, tz: number) => Math.atan2(-(tx - x), -(tz - z));
    if (vue) {
      const { position } = positionCamera(vue);
      const tx = vue.cible[0], tz = vue.cible[1];
      const pas = 6, d = Math.hypot(tx - position.x, tz - position.z);
      for (let k = 0; k <= d; k += pas) {
        const f = d > 0 ? k / d : 0;
        const x = position.x + (tx - position.x) * f, z = position.z + (tz - position.z) * f;
        if (dans(x, z) && this.libre(x, z) && Math.hypot(tx - x, tz - z) > 40) return { x, z, yaw: regarde(x, z, tx, tz) };
      }
    }
    const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2;
    const tx = vue?.cible[0] ?? cx, tz = vue?.cible[1] ?? cz - 1;
    for (let rayon = 0; rayon <= 120; rayon += 12) {
      for (let k = 0; k < Math.max(1, rayon / 4); k++) {
        const a = (k / Math.max(1, rayon / 4)) * Math.PI * 2;
        const x = cx + Math.cos(a) * rayon, z = cz + Math.sin(a) * rayon;
        if (dans(x, z) && this.libre(x, z)) return { x, z, yaw: regarde(x, z, tx, tz) };
      }
    }
    return { x: cx, z: cz, yaw: regarde(cx, cz, tx, tz) };
  }

  /** Rotation lente de présentation (s'arrête au premier geste, à un changement de vue ou de choix). */
  presentation(actif: boolean): void {
    if (this.tourne) cancelAnimationFrame(this.tourne);
    this.tourne = 0;
    const reduit = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!actif || reduit || this.detruit) return;
    let t0 = performance.now();
    const pas = (t: number) => {
      const dt = Math.min(0.05, (t - t0) / 1000); t0 = t;
      this.ctl.theta += dt * 0.12; // ≈ un tour en 50 s
      this.appliquerCamera();
      this.tourne = requestAnimationFrame(pas);
    };
    this.tourne = requestAnimationFrame(pas);
  }
  private tourne = 0;

  /** Revient à la première vue. */
  recentrer(): void { const v = this.sceneCfg?.vues[0]; if (v) this.setVue(v); else this.vueAuto(); }
  getMurs(): ModeMurs { return this.murs; }

  setRealiste(r: boolean): void { if (r !== this.realiste) { this.realiste = r; this.appliquerModeRendu(); this.construire(); } }
  estRealiste(): boolean { return this.realiste; }

  // ------------------------------------------------------------------ portes et tiroirs (F2)

  /**
   * Ouvre (ou ferme) toutes les portes et tous les tiroirs, électroménagers compris ; `quoi` : seulement les armoires
   * ou seulement les électros. `anime: false` = tout de suite (captures).
   */
  ouvrirTout(ouvert: boolean, opts: { anime?: boolean; quoi?: "tout" | "armoires" | "electros" } = {}): void {
    const quoi = opts.quoi ?? "tout";
    if (quoi === "tout") { this.defautOuvert = ouvert; this.cibles.clear(); }
    else for (const [id, ov] of this.ouvrants) if (!!ov.caisson.boite.electro || ov.caisson.boite.k === "lv" ? quoi === "electros" : quoi === "armoires") this.cibles.set(id, ouvert);
    this.lancerOuverture(opts.anime !== false);
  }

  /** Ouvre ou ferme une porte / un tiroir ; renvoie son nouvel état (null : inconnu). */
  basculer(id: string, opts: { anime?: boolean } = {}): boolean | null {
    if (!this.ouvrants.has(id)) return null;
    const v = !this.cibleDe(id);
    this.cibles.set(id, v);
    this.lancerOuverture(opts.anime !== false);
    return v;
  }

  /** État voulu de chaque porte et tiroir de la scène (vrai = ouvert). */
  etatOuverture(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const id of this.ouvrants.keys()) out[id] = this.cibleDe(id);
    return out;
  }

  /** Remet un état d'ouverture (celui d'etatOuverture) ; les façades absentes de `etat` sont fermées. */
  setEtatOuverture(etat: Record<string, boolean>, opts: { anime?: boolean } = {}): void {
    this.defautOuvert = false;
    this.cibles = new Map(Object.entries(etat).filter(([, v]) => typeof v === "boolean"));
    this.lancerOuverture(opts.anime !== false);
  }

  /** Nombre de façades ouvertes (voulues) et total de la scène. */
  compteOuverture(): { ouverts: number; total: number } {
    let n = 0;
    for (const id of this.ouvrants.keys()) if (this.cibleDe(id)) n++;
    return { ouverts: n, total: this.ouvrants.size };
  }

  /** Un clic sur une porte l'ouvre / la ferme (faux en mode « Poser une note »). */
  setOuvrirAuClic(v: boolean): void { this.ouvrirAuClic = v; }
  onOuverture(cb: ((ouverts: number, total: number) => void) | null): void { this.surOuverture = cb; }

  private cibleDe(id: string): boolean { return this.cibles.get(id) ?? this.defautOuvert; }

  private signalerOuverture(): void {
    if (!this.surOuverture) return;
    const c = this.compteOuverture();
    this.surOuverture(c.ouverts, c.total);
  }

  /** Anime chaque façade vers sa cible (≈ 350 ms, courbe douce) ; rendu à la demande pendant le mouvement seulement. */
  private lancerOuverture(anime: boolean): void {
    this.signalerOuverture();
    const reduit = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!anime || reduit || typeof requestAnimationFrame === "undefined") {
      if (this.animOuv) cancelAnimationFrame(this.animOuv);
      this.animOuv = 0;
      for (const ov of this.ouvrants.values()) { ov.t = this.cibleDe(ov.o.id) ? 1 : 0; this.appliquerOuvrant(ov); }
      for (const cv of this.caissons.values()) this.majCaisson(cv);
      this.demanderRendu();
      return;
    }
    if (this.animOuv) return;
    let t0 = performance.now();
    const pas = (now: number) => {
      const dt = Math.min(64, now - t0); t0 = now;
      let encore = false;
      const touches = new Set<CaissonVivant>();
      for (const ov of this.ouvrants.values()) {
        const c = this.cibleDe(ov.o.id) ? 1 : 0;
        if (ov.t === c) continue;
        ov.t = avancer(ov.t, c, dt);
        this.appliquerOuvrant(ov);
        touches.add(ov.caisson);
        if (ov.t !== c) encore = true;
      }
      for (const cv of touches) this.majCaisson(cv);
      if (touches.size) this.rendre();
      this.animOuv = encore && !this.detruit ? requestAnimationFrame(pas) : 0;
    };
    this.animOuv = requestAnimationFrame(pas);
  }

  private appliquerOuvrant(ov: OuvrantVivant): void {
    const e = adoucir(ov.t);
    if (ov.anime?.(e)) { /* mouvement propre (armoire de coin) */ } else if (ov.o.genre === "tiroir") ov.groupe.position.copy(ov.base).addScaledVector(ov.course, e);
    else ov.groupe.rotation[ov.axe] = ov.angle * e;
    if (ov.fond) ov.fond.visible = ov.t === 0 && !this.estVitrine(ov.caisson);
    if (ov.caisson.suiveurs?.length) this.appliquerSuiveurs(ov.caisson);
  }

  /** Aménagements qui suivent les portes : position selon la porte la MOINS ouverte qu'ils attendent. */
  private appliquerSuiveurs(cv: CaissonVivant): void {
    for (const { s, groupe } of cv.suiveurs ?? []) {
      let e = 1;
      for (const id of s.ouvrants) { const ov = this.ouvrants.get(id); e = Math.min(e, ov ? adoucir(ov.t) : 0); }
      const [dx, dy, dz] = positionSuiveur(s, e);
      groupe.position.set(dx, dz, dy);
    }
  }

  /**
   * Corps plein tant que tout est fermé (rendu d'origine) ; caisson creux dès qu'une façade s'ouvre (les panneaux des
   * façades restées fermées le couvrent).
   */
  private majCaisson(cv: CaissonVivant): void {
    const ouvert = cv.ouvrants.some((o) => o.t > 0) || !!cv.invites?.some((i) => i.ouvrants.some((o) => o.t > 0));
    // armoire vitrée (réaliste) : toujours creuse, l'intérieur se voit à travers la vitre (QA 2026-12-05)
    const creux = ouvert || this.estVitrine(cv);
    if (creux) this.creuser(cv);
    cv.corps.visible = !creux;
    if (cv.creux) cv.creux.visible = creux;
    for (const p of cv.panneaux) p.visible = ouvert;
    for (const ov of cv.ouvrants) if (ov.panneau) ov.panneau.visible = ouvert;
    // le soir, le panneau lumineux de la vitrine (rendu/eclairage-armoires.ts) reste devant l'intérieur tant qu'elle est fermée
    this.eclairage?.majVitrine(cv.boite, ouvert);
    if (cv.hote) this.majCaisson(cv.hote);
  }

  /** Armoire vitrée du rendu réaliste : caisson creux même fermée, sans fond sombre derrière la vitre. */
  private estVitrine(cv: CaissonVivant): boolean {
    const b = cv.boite;
    return this.realiste && !!b.vitree && !cv.fabriquerCreux && !b.electro && b.k !== "lv";
  }

  /** Construit (une fois) le caisson creux d'une armoire (ou d'un électro) et ce qui bouge avec ses façades. */
  private creuser(cv: CaissonVivant): void {
    if (cv.creux) return;
    if (cv.fabriquerCreux) { cv.creux = cv.fabriquerCreux(); this.groupe.add(cv.creux); return; }
    const b = cv.boite, g = new THREE.Group();
    if (b.electro || b.k === "lv") {
      for (const m of this.blocsFusionnes(b.electro ? piecesElectro(b) : piecesLaveVaisselle(b), b)) g.add(m);
      this.groupe.add(g);
      cv.creux = g;
      for (const ov of cv.ouvrants) for (const m of this.blocsFusionnes(piecesOuvrantElectro(b, ov.o), b)) {
        m.position.sub(ov.groupe.position);
        m.userData.ouvrant = ov.o.id;
        ov.groupe.add(m);
        cv.panneaux.push(m);
      }
      return;
    }
    const mat = this.materiau(b.m, b.zone);
    // aménagements intérieurs (rendu/amenagements.ts) : sans aménagement, rien ne change
    const am = b.amenagements?.length ? piecesAmenagements(b, cv.ouvrants.map((o) => o.o)) : null;
    for (const p of piecesCaisson(b)) if (!(am?.sansTablettes && p.role === "tablette")) g.add(this.blocPlan(p, mat, b));
    if (am?.fixes.length) for (const m of this.blocsFusionnes(am.fixes, b)) g.add(m);
    // éclairage intérieur (L5) : bande allumée sous le dessus, le soir, quand l'armoire ou le tiroir est ouvert
    const ea = this.sceneCfg && this.realiste && this.ambiance === "soir" ? eclairageArmoires(this.sceneCfg, this.choix) : null;
    if (ea?.interieur && (b.vitree || aTiroir(b))) { const bi = bandeInterieure(b, ea.kelvin); if (bi) g.add(bi); }
    this.groupe.add(g);
    cv.creux = g;
    const bois = this.materiau("bois", b.zone);
    for (const ov of cv.ouvrants) {
      if (ov.o.genre !== "tiroir") continue;
      const pieces = [...(am?.remplace.has(ov.o.id) ? [] : piecesTiroir(b, ov.o).map((p) => this.blocPlan(p, bois, b))), ...this.blocsFusionnes(am?.tiroirs.get(ov.o.id) ?? [], b)];
      for (const m of pieces) {
        m.position.sub(ov.base);
        m.userData.ouvrant = ov.o.id;
        ov.groupe.add(m);
      }
      // lumière intérieure (L5) le soir : le fond du tiroir s'éclaire (la lueur suit le tiroir)
      const fondTiroir = ea?.interieur ? piecesTiroir(b, ov.o).at(-1) : undefined;
      if (fondTiroir && ea) { const l = lueurTiroir(fondTiroir, ea.kelvin); l.position.sub(ov.base); ov.groupe.add(l); }
    }
    if (am?.suiveurs.length) {
      cv.suiveurs = am.suiveurs.map((s) => {
        const sg = new THREE.Group();
        for (const m of this.blocsFusionnes(s.pieces, b)) sg.add(m);
        g.add(sg);
        return { s, groupe: sg };
      });
      this.appliquerSuiveurs(cv);
    }
  }

  /** Matériau d'une pièce de caisson creux selon son rôle (intérieur de frigo, émail, grilles, lumière…). */
  private materiauPiece(role: RolePiece, b: Boite): THREE.MeshStandardMaterial {
    if (role === "caisse" || role === "tablette") return this.materiau(b.m, b.zone);
    if (role === "tiroir") return this.materiau("bois", b.zone);
    if (role === "grille") return this.materiau("inox", b.zone);
    const cle = `piece|${role}`;
    const deja = this.materiaux.get(cle);
    if (deja) return deja;
    const P: Record<Exclude<RolePiece, "caisse" | "tablette" | "tiroir" | "grille">, THREE.MeshStandardMaterialParameters> = {
      // plastique blanc du frigo : un peu lumineux (éclairé de l'intérieur)
      interieur: { color: 0xf2f3f1, roughness: 0.45, emissive: 0xffffff, emissiveIntensity: 0.1 },
      verreClair: { color: 0xe6f1f2, roughness: 0.05, transparent: true, opacity: 0.35 },
      bac: { color: 0xf4f7f7, roughness: 0.3, transparent: true, opacity: 0.55 },
      lumiere: { color: 0xffffff, emissive: 0xeef5ff, emissiveIntensity: 2 },
      lampe: { color: 0xffffff, emissive: 0xffd49a, emissiveIntensity: 2 },
      email: { color: 0x222225, roughness: 0.3, metalness: 0.15 },
      panier: { color: 0x8d949b, roughness: 0.55, metalness: 0.1 },
      // aménagements : bacs gris pâle, bac de recyclage bleu, pièces foncées (manches, batteur, couvercles)
      plastique: { color: 0xd9dadb, roughness: 0.55 },
      recyclage: { color: 0x2f5f9e, roughness: 0.5 },
      fonce: { color: 0x2b2b2e, roughness: 0.45, metalness: 0.1 },
    };
    const mat = new THREE.MeshStandardMaterial(P[role as keyof typeof P]);
    // jamais touché par la surbrillance (elle réécrit l'émission) ; tablettes de verre en vrai verre dans la photo
    mat.userData = { lumineux: true, verre: role === "verreClair" };
    this.materiaux.set(cle, mat);
    return mat;
  }

  /** Pièces d'un creux d'électro : une géométrie fusionnée par rôle (des dizaines de fils = quelques maillages). */
  private blocsFusionnes(pieces: BoitePlan[], b: Boite): THREE.Mesh[] {
    const parRole = new Map<RolePiece, BoitePlan[]>();
    for (const p of pieces) parRole.set(p.role, [...(parRole.get(p.role) ?? []), p]);
    const out: THREE.Mesh[] = [];
    for (const [role, ps] of parRole) {
      const mat = this.materiauPiece(role, b);
      const geos = ps.map((p) => {
        const g = (this.realiste && Math.min(p.w, p.h, p.d) > 0.3 ? boiteArrondie(p.w, p.h, p.d, 0.06) : new THREE.BoxGeometry(p.w, p.h, p.d)).clone();
        if (g.index) { const n = g.toNonIndexed(); g.dispose(); return n.translate(p.x + p.w / 2, p.z + p.h / 2, p.y + p.d / 2); }
        return g.translate(p.x + p.w / 2, p.z + p.h / 2, p.y + p.d / 2);
      });
      const geo = mergeGeometries(geos.map((g) => { for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k); return g; }));
      geos.forEach((g) => { if (g !== geo) g.dispose(); });
      if (!geo) continue;
      const m = new THREE.Mesh(geo, mat);
      const transparent = role === "verreClair" || role === "bac";
      m.castShadow = !transparent && role !== "lumiere" && role !== "lampe"; m.receiveShadow = true;
      m.userData = { zone: b.zone, m: b.m, module: b.module, estMur: false };
      out.push(m);
    }
    return out;
  }

  /** Maillage d'une boîte du plan (pièce de caisson ou de tiroir). */
  private blocPlan(p: BoitePlan, mat: THREE.Material, b: Boite): THREE.Mesh {
    const geo = this.realiste ? boiteArrondie(p.w, p.h, p.d, 0.06) : new THREE.BoxGeometry(p.w, p.h, p.d);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p.x + p.w / 2, p.z + p.h / 2, p.y + p.d / 2);
    m.castShadow = true; m.receiveShadow = true;
    m.userData = { zone: b.zone, m: p.role === "tiroir" ? "bois" : b.m, module: b.module, estMur: false };
    return m;
  }

  /** Enregistre les façades construites d'une armoire ou d'un électroménager. */
  private enregistrerCaisson(cle: string, b: Boite, corps: THREE.Mesh, facades: { o: Ouvrant; groupe: THREE.Group; fond: THREE.Mesh | null; panneau?: THREE.Mesh | null }[]): void {
    const cv: CaissonVivant = { boite: b, corps, creux: null, ouvrants: [], panneaux: [] };
    for (const f of facades) {
      const mv = mouvement(b, f.o);
      const ov: OuvrantVivant = { o: f.o, groupe: f.groupe, base: f.groupe.position.clone(), angle: mv.angle, axe: mv.axe, course: new THREE.Vector3(mv.course[0], 0, mv.course[1]), fond: f.fond, panneau: f.panneau ?? null, caisson: cv, t: 0 };
      cv.ouvrants.push(ov);
      this.ouvrants.set(f.o.id, ov);
    }
    if (!cv.ouvrants.length) return;
    corps.userData.caisson = cle;
    this.caissons.set(cle, cv);
  }

  /**
   * Électroménager qui s'ouvre (F4) : un groupe par porte / tiroir (pivot à la charnière ou à l'axe du bas) ; les
   * pièces rapportées (poignées, panneau du four, joints dessinés) y passent telles quelles : fermé, rien ne change.
   */
  private electroOuvrant(cle: string, b: Boite, corps: THREE.Mesh, pieces: { b: Boite; mesh: THREE.Object3D }[]): void {
    const r = repereFace(b), t = tPivotElectro(b);
    const facades = ouvrantsElectro(b, cle).map((o) => {
      const g = new THREE.Group();
      g.userData = { ouvrant: o.id };
      const [px, py, pz] = pivotOuvrant(b, o, t);
      g.position.set(px, py, pz);
      this.groupe.add(g);
      return { o, groupe: g, fond: null };
    });
    for (const p of pieces) {
      const pb = p.b, u = r.axe === "z" ? pb.x + pb.w / 2 : pb.y + pb.d / 2, z = pb.z + pb.h / 2;
      if (u < r.start - 1 || u > r.start + r.len + 1) continue;
      const f = pb.pieceElectro === "tiroir"
        ? facades.find((x) => x.o.genre === "tiroir")
        : facades.filter((x) => x.o.genre !== "tiroir").find((x) => u >= x.o.a - 0.01 && u < x.o.b + 0.01 && z >= x.o.z0 - 2 && z <= x.o.z1 + 2);
      if (!f) continue;
      p.mesh.position.sub(f.groupe.position);
      p.mesh.userData.ouvrant = f.o.id;
      f.groupe.add(p.mesh);
    }
    this.enregistrerCaisson(cle, b, corps, facades);
  }

  /** Mode simple (traits) : la porte sous un point du corps d'une armoire. */
  private ouvrantAuPoint(cle: string, p: THREE.Vector3): string | undefined {
    const cv = this.caissons.get(cle);
    if (!cv) return undefined;
    const r = repereFace(cv.boite);
    const u = r.axe === "z" ? p.x : p.z, n = (r.axe === "z" ? p.z : p.x) - r.pos;
    if (Math.abs(n) > 1) return undefined;
    return cv.ouvrants.find((o) => u >= o.o.a - 0.7 && u <= o.o.b + 0.7 && p.y >= o.o.z0 - 0.2 && p.y <= o.o.z1 + 0.2)?.o.id;
  }

  /** Met une zone en surbrillance (null = aucune). */
  surligner(zone: string | null): void { this.selection = zone; this.peindreSurbrillance(); }

  onClic(cb: ((p: Pioche | null, e: PointerEvent) => void) | null): void { this.surClic = cb; }
  onSurvol(cb: ((p: Pioche | null, e: PointerEvent) => void) | null): void { this.surSurvol = cb; }
  onCamera(cb: (() => void) | null): void { this.surCamera = cb; }

  /** Ce qui est sous un point de l'écran (coordonnées client). */
  pioche(clientX: number, clientY: number): Pioche | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.rayon.setFromCamera(ndc, this.camera);
    // modèles posés : seulement ceux qui remplacent un module (tabourets, luminaires, robinet…) ; le décor laisse passer
    const hit = this.rayon.intersectObjects([...this.groupe.children, this.modeles], true)
      .find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible && (h.object.parent === this.groupe || !!(h.object.userData as { m?: string }).m));
    if (!hit) return null;
    const u = hit.object.userData as { zone?: string; m: Materiau; module?: string; estMur?: boolean; ouvrant?: string; caisson?: string };
    const role = (ROLES_FINIS as readonly string[]).includes(u.m) ? (u.m as RoleFini) : undefined;
    const ouvrant = u.ouvrant ?? (u.caisson ? this.ouvrantAuPoint(u.caisson, hit.point) : undefined);
    return {
      zone: u.zone, role, materiau: u.m, module: u.module, estMur: !!u.estMur,
      point: [round(hit.point.x, 1), round(hit.point.z, 1), round(hit.point.y, 1)],
      ...(ouvrant ? { ouvrant } : {}),
    };
  }

  /** Glisser-déposer : null = la souris tourne la caméra comme d'habitude. */
  setGlisseur(g: Glisseur | null): void { this.glisseur = g; }

  /** Caméra vue du plan : position [x, y, hauteur] et direction du regard (cotes du mur regardé). */
  regard(): { pos: [number, number, number]; dir: [number, number] } {
    const d = new THREE.Vector3();
    this.camera.getWorldDirection(d);
    const p = this.camera.position;
    return { pos: [p.x, p.z, p.y], dir: [d.x, d.z] };
  }

  /** Point du plan [x, y] sous un point de l'écran, sur le plan horizontal à la hauteur `hauteur` (po) ; null = parallèle. */
  pointPlan(clientX: number, clientY: number, hauteur: number): [number, number] | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.rayon.setFromCamera(ndc, this.camera);
    const pt = new THREE.Vector3();
    const ok = this.rayon.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -hauteur), pt);
    return ok ? [pt.x, pt.z] : null;
  }

  /**
   * Point le long d'un axe du plan (o + u·s, à la hauteur h) le plus proche du rayon sous le pointeur : `s` (po).
   * Sert à glisser un module ou une ouverture le long de son mur, quel que soit l'angle de vue.
   */
  abscisseSurAxe(clientX: number, clientY: number, o: [number, number], u: [number, number], h: number): number | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.rayon.setFromCamera(ndc, this.camera);
    const p0 = new THREE.Vector3(o[0], h, o[1]), du = new THREE.Vector3(u[0], 0, u[1]);
    const { origin: ro, direction: rd } = this.rayon.ray;
    const w0 = p0.clone().sub(ro);
    const a = du.dot(du), b = du.dot(rd), c = rd.dot(rd), d = du.dot(w0), e = rd.dot(w0);
    const den = a * c - b * b;
    if (Math.abs(den) < 1e-6) return null;
    return (b * e - c * d) / den;
  }

  /** Projette un point du plan [x, y, hauteur] à l'écran (pixels CSS dans l'hôte). */
  projeter(p: [number, number, number]): PointEcran {
    const v = new THREE.Vector3(p[0], p[2], p[1]).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.hote.clientWidth, y: ((1 - v.y) / 2) * this.hote.clientHeight, visible: v.z < 1 && Math.abs(v.x) <= 1.05 && Math.abs(v.y) <= 1.05, devant: v.z < 1 };
  }

  /** Rendu immédiat. */
  rendre(): void {
    if (this.detruit) return;
    if (this.composer && this.realiste && this.occlusion) this.composer.render();
    else this.renderer.render(this.scene3d, this.camera);
  }

  /**
   * Capture PNG de la vue courante. `legende` : bandeau en bas (page client). Les surbrillances sont retirées.
   */
  async capturer(opts: { legende?: string; police?: string; type?: string; qualite?: number } = {}): Promise<Blob> {
    const sel = this.selection, sur = this.survol;
    this.selection = null; this.survol = null; this.peindreSurbrillance(false);
    this.rendre();
    const src = this.renderer.domElement;
    const c = document.createElement("canvas");
    c.width = src.width; c.height = src.height;
    const g = c.getContext("2d")!;
    g.drawImage(src, 0, 0);
    if (opts.legende) {
      const k = src.width / Math.max(1, this.hote.clientWidth);
      g.fillStyle = "rgba(250,248,246,.92)";
      g.fillRect(0, c.height - 34 * k, c.width, 34 * k);
      g.fillStyle = "#1a1718";
      g.font = `500 ${13 * k}px ${opts.police ?? "Montserrat, sans-serif"}`;
      g.textBaseline = "middle";
      g.fillText(opts.legende, 14 * k, c.height - 17 * k);
    }
    this.selection = sel; this.survol = sur; this.peindreSurbrillance();
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Capture impossible"))), opts.type ?? "image/png", opts.qualite));
  }

  redimensionner(): void {
    const w = Math.max(1, this.hote.clientWidth), h = Math.max(1, this.hote.clientHeight);
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.demanderRendu();
  }

  detruire(): void {
    this.detruit = true;
    if (this.rafEnAttente) cancelAnimationFrame(this.rafEnAttente);
    if (this.anim) cancelAnimationFrame(this.anim);
    if (this.tourne) cancelAnimationFrame(this.tourne);
    if (this.animOuv) cancelAnimationFrame(this.animOuv);
    this.obs?.disconnect();
    this.composer?.dispose();
    for (const f of this.ecouteurs) f();
    this.viderGroupe();
    retirerModeles(this.modeles);
    this.eclairage?.dispose();
    this.envHdri?.dispose();
    this.env.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ------------------------------------------------------------------ interne

  private demanderRendu(): void {
    if (this.rafEnAttente || this.detruit) return;
    this.rafEnAttente = requestAnimationFrame(() => {
      this.rafEnAttente = 0;
      this.rendre();
      this.surCamera?.();
    });
  }

  /** Glisse la caméra vers une position (ease-in-out, 650 ms), ou y saute. */
  private allerA(dest: { cible: THREE.Vector3; r: number; theta: number; phi: number }, anime: boolean): void {
    this.presentation(false);
    if (this.visite.actif) this.setVisite(false);
    if (this.anim) cancelAnimationFrame(this.anim);
    this.anim = 0;
    const reduit = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!anime || reduit) {
      this.ctl.cible.copy(dest.cible); this.ctl.r = dest.r; this.ctl.theta = dest.theta; this.ctl.phi = dest.phi;
      this.appliquerCamera();
      return;
    }
    const dep = { cible: this.ctl.cible.clone(), r: this.ctl.r, theta: this.ctl.theta, phi: this.ctl.phi };
    // plus court chemin pour l'angle horizontal
    let dt = dest.theta - dep.theta;
    dt = ((dt + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    const t0 = performance.now(), duree = 650;
    const pas = () => {
      const k = Math.min(1, (performance.now() - t0) / duree);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      this.ctl.cible.lerpVectors(dep.cible, dest.cible, e);
      this.ctl.r = dep.r + (dest.r - dep.r) * e;
      this.ctl.theta = dep.theta + dt * e;
      this.ctl.phi = dep.phi + (dest.phi - dep.phi) * e;
      this.appliquerCamera();
      this.anim = k < 1 ? requestAnimationFrame(pas) : 0;
    };
    this.anim = requestAnimationFrame(pas);
  }

  /** Garde la cible de la caméra dans la scène (on ne s'égare plus). */
  private bornerCible(): void {
    const b = this.bornes;
    if (!b) return;
    const c = this.ctl.cible;
    c.x = Math.max(b.x0, Math.min(b.x1, c.x));
    c.z = Math.max(b.z0, Math.min(b.z1, c.z));
    c.y = Math.max(-20, Math.min(90, c.y));
  }

  /** Mode « auto » : les murs dont l'extérieur fait face à la caméra s'abaissent à 3 po (on voit dedans). */
  private majMursAuto(): void {
    const auto = this.murs === "auto";
    const cam = new THREE.Vector2(this.camera.position.x, this.camera.position.z);
    const caches = new Set<string>();
    if (auto) {
      for (const w of this.mursMaillages) {
        if (!w.mur) continue;
        const v = cam.clone().sub(w.c);
        if (v.dot(w.n) < -6 && w.module) caches.add(w.module);
      }
    }
    for (const w of this.mursMaillages) {
      const cache = auto && !!w.module && caches.has(w.module);
      if (!w.mur) { w.mesh.visible = !cache; continue; }
      const h = cache ? Math.min(w.h, Math.max(0, 3 - w.z)) : w.h;
      if (h <= 0.01) { w.mesh.visible = false; continue; }
      w.mesh.visible = true;
      w.mesh.scale.y = h / w.h;
      w.mesh.position.y = w.z + h / 2;
    }
  }

  private preparerComposer(): void {
    this.composer?.dispose();
    this.composer = null; this.ao = null;
    if (!this.occlusion || typeof window === "undefined") return;
    try {
      const w = Math.max(1, this.hote.clientWidth), h = Math.max(1, this.hote.clientHeight);
      const c = new EffectComposer(this.renderer);
      c.addPass(new RenderPass(this.scene3d, this.camera));
      const ao = new GTAOPass(this.scene3d, this.camera, w, h);
      ao.updateGtaoMaterial({ radius: 14, distanceExponent: 1.5, thickness: 6, scale: 1, samples: 12 });
      ao.blendIntensity = 0.85;
      c.addPass(ao);
      c.addPass(new OutputPass());
      c.setSize(w, h);
      this.composer = c; this.ao = ao;
    } catch {
      this.composer = null; this.ao = null;
    }
  }

  /** Lumières du soir : un point chaud sous chaque abat-jour (6 au plus) ; ampoules des suspensions allumées. */
  private allumerLampes(): void {
    for (const l of [...this.lumieresSoir.children]) { this.lumieresSoir.remove(l); (l as THREE.Light).dispose?.(); }
    allumerModeles(this.modeles, this.ambiance === "soir" && this.realiste);
    if (this.ambiance !== "soir" || !this.realiste) { this.demanderRendu(); return; }
    // suspensions : un point chaud sous chaque abat-jour (un linéaire : un par 20 po environ, 3 au plus), 6 au plus
    const points: { p: THREE.Vector3; i: number }[] = [];
    for (const b of this.boites.filter((x) => x.lampe)) {
      const L = Math.max(b.w, b.d), n = L > 20 ? Math.min(3, Math.round(L / 20)) : 1, le = b.w >= b.d;
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0.5 : (i + 0.5) / n;
        points.push({ p: new THREE.Vector3(le ? b.x + b.w * f : b.x + b.w / 2, b.z - 2, le ? b.y + b.d / 2 : b.y + b.d * f), i: n === 1 ? 30 : 45 / n });
      }
    }
    for (const { p, i } of points.slice(0, 6)) {
      const l = new THREE.PointLight(0xffc98a, i, 0, 1);
      l.position.copy(p);
      this.lumieresSoir.add(l);
    }
    // encastrés au plafond : projecteurs vers le bas (8 au plus, répartis), disques allumés
    const enc = this.encastres, P = this.sceneCfg?.plafond ?? 96;
    const pas = Math.max(1, enc.length / 8);
    for (let i = 0; i < enc.length && i / pas < 8; i += pas) {
      const [x, y] = enc[Math.floor(i)];
      const sp = new THREE.SpotLight(this.sceneCfg ? COULEURS_DEL[eclairageArmoires(this.sceneCfg, this.choix).kelvin].lumiere : 0xffd9a8, 34, 0, 0.8, 0.75, 1);
      sp.position.set(x, P - 1.5, y);
      sp.target.position.set(x, 0, y);
      this.lumieresSoir.add(sp, sp.target);
    }
    // sous les armoires du haut : bandes DEL de l'éclairage (rendu/eclairage.ts)
    // les abat-jour s'allument
    this.groupe.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && (m.userData as { lampe?: boolean }).lampe) { const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.emissive = new THREE.Color(0xffc98a); mat.emissiveIntensity = 1.2; m.material = mat; } });
    this.demanderRendu();
  }

  /** Fondu : l'ancienne image s'efface doucement sur la nouvelle (changement de fini ou d'option). */
  private fondu(): void {
    if (typeof document === "undefined" || this.detruit) return;
    try {
      const src = this.renderer.domElement;
      const c = document.createElement("canvas");
      c.width = src.width; c.height = src.height;
      c.getContext("2d")!.drawImage(src, 0, 0);
      Object.assign(c.style, { position: "absolute", left: "0", top: "0", width: `${src.clientWidth}px`, height: `${src.clientHeight}px`, pointerEvents: "none", transition: "opacity 280ms ease-out", opacity: "1", zIndex: "1" });
      this.hote.appendChild(c);
      requestAnimationFrame(() => requestAnimationFrame(() => { c.style.opacity = "0"; }));
      setTimeout(() => c.remove(), 400);
    } catch { /* rien : le changement s'affiche sans fondu */ }
  }

  private appliquerCamera(): void {
    if (this.visite.actif) {
      const v = this.visite;
      this.camera.position.set(v.x, 62, v.z);
      const cp = Math.cos(v.pitch);
      this.camera.lookAt(v.x - Math.sin(v.yaw) * cp, 62 + Math.sin(v.pitch), v.z - Math.cos(v.yaw) * cp);
      this.camera.updateMatrixWorld();
      this.demanderRendu();
      return;
    }
    this.bornerCible();
    const { cible, position } = positionCamera({ cible: [this.ctl.cible.x, this.ctl.cible.z, this.ctl.cible.y], distance: this.ctl.r, theta: this.ctl.theta, phi: this.ctl.phi });
    this.camera.position.copy(position);
    this.camera.lookAt(cible);
    this.camera.updateMatrixWorld();
    if (this.murs === "auto") this.majMursAuto();
    this.masquerSuspensionsProches();
    this.demanderRendu();
  }

  /**
   * Suspensions tout près de la caméra (devant elle, à moins de 72 po, hors de l'axe de la vue) : cachées, comme les murs « auto » — sinon un
   * abat-jour géant bouche la vue (vue du frigo, de la cuisinière). Ne touche que ce qu'elle a elle-même caché.
   */
  private masquerSuspensionsProches(): void {
    const cam = this.camera.position, dir = this.camera.getWorldDirection(new THREE.Vector3());
    const v = new THREE.Vector3();
    // devant la caméra, à moins de 72 po, mais pas celle qu'on regarde (gros plan sur une suspension : moins de 12° de l'axe)
    const proche = (x: number, y: number, z: number) => { v.set(x, y, z).sub(cam); const d = v.length(); return d < 72 && v.dot(dir) > d * 0.2 && v.dot(dir) < d * 0.978; };
    const lampes = this.boites.filter((b) => b.lampe && b.module);
    const appliquer = (o: THREE.Object3D, cacher: boolean) => {
      if (cacher && o.visible) { o.visible = false; o.userData.cacheProche = true; }
      else if (!cacher && o.userData.cacheProche) { o.visible = true; delete o.userData.cacheProche; }
    };
    for (const o of this.modeles.children) {
      const n = o.userData.modele;
      if (n !== "suspension" && n !== "luminaire") continue;
      appliquer(o, !this.visite.actif && proche(o.position.x, o.position.y + 5, o.position.z));
    }
    if (!lampes.length) return;
    const ids = new Set(lampes.map((b) => b.module));
    for (const o of this.groupe.children) {
      if (!ids.has(o.userData.module) || o.userData.modele) continue;
      const m = o as THREE.Mesh;
      const p = m.position;
      // bloc de la lampe ou son câble : la lampe la plus proche dans le plan
      const l = lampes.find((b) => b.module === o.userData.module && Math.abs(b.x + b.w / 2 - p.x) < Math.max(3, b.w / 2 + 1) && Math.abs(b.y + b.d / 2 - p.z) < Math.max(3, b.d / 2 + 1));
      if (!l) continue;
      appliquer(o, !this.visite.actif && proche(l.x + l.w / 2, l.z + l.h / 2, l.y + l.d / 2));
    }
  }

  private appliquerModeRendu(): void {
    // Réglé à l'œil contre le pilote (three r149, lumières « legacy ») : avec three ≥ r155, mêmes intensités en
    // réaliste mais environnement à 0,5 ; en simple (sans environnement), lumières × π.
    // Rendu « neutre » (Khronos PBR Neutral) : les couleurs restent fidèles aux pastilles (ACES ternissait les teintes).
    const r = this.realiste, f = r ? 1 : Math.PI, soir = r && this.ambiance === "soir";
    this.renderer.toneMapping = r ? THREE.NeutralToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = r ? (soir ? 0.9 : 0.92) : 1;
    if (r) this.assurerEclairage(); else this.soleilModeSimple();
    this.scene3d.environment = r ? this.envHdri ?? this.env : null;
    this.scene3d.environmentIntensity = soir ? 0.2 : 0.45;
    this.hemi.intensity = (r ? (soir ? 0.1 : 0.22) : 0.9) * f;
    this.scene3d.background = new THREE.Color(soir ? "#2b2e35" : this.fond);
    this.soleil.intensity = (r ? (soir ? 0.12 : 1.45) : 0.9) * f;
    this.soleil.color.setHex(r ? (soir ? 0x9fb4d8 : 0xfff0dd) : 0xffffff);
    this.appoint.intensity = (r ? (soir ? 0.05 : 0.14) : 0.28) * f;
    this.demanderRendu();
  }

  /** Suit un chargement (pret() l'attend). */
  private suivre<T>(p: Promise<T>): Promise<T> {
    const q = p.then(() => undefined, () => undefined);
    this.attentes.add(q);
    q.then(() => this.attentes.delete(q));
    return p;
  }

  /** Éclairage réaliste (HDRI, soleil par la fenêtre, vue extérieure, DEL) : créé au premier passage en réaliste. */
  private assurerEclairage(): void {
    if (this.eclairage || typeof document === "undefined") return;
    const e = new Eclairage({ renderer: this.renderer, scene3d: this.scene3d, soleil: this.soleil, hemi: this.hemi, appoint: this.appoint, demanderRendu: () => this.demanderRendu(), caissonOuvert: (b) => [...this.caissons.values()].some((cv) => cv.boite === b && cv.ouvrants.some((o) => o.t > 0)) }, { base3d: this.base3d, maxDel: this.occlusion ? 4 : 2 });
    this.eclairage = e;
    this.suivre(e.exterieurPret);
    // préchargement des fichiers pendant que la scène se construit
    this.suivre(prechargerPbr(this.base3d));
    this.suivre(prechargerModeles(["tabouret", "suspension", "chaise", "plante", "planche", "pomme", "lime"], `${this.base3d}/modeles/`));
    this.suivre(e.chargerEnvironnement(this.pmrem).then((env) => {
      if (!env) return; // repli : RoomEnvironment
      if (this.detruit) { env.dispose(); return; }
      this.envHdri = env;
      if (this.realiste) { this.appliquerModeRendu(); this.majEclairage(); }
    }));
  }

  /** Soleil du mode simple (position et ombre d'origine : l'éclairage réaliste le déplace vers la fenêtre). */
  private soleilSimple: { position: THREE.Vector3; cible: THREE.Vector3; camera: { left: number; right: number; top: number; bottom: number; near: number; far: number } };
  private soleilModeSimple(): void {
    const s = this.soleil, o = this.soleilSimple;
    if (!o) return;
    s.position.copy(o.position); s.target.position.copy(o.cible);
    Object.assign(s.shadow.camera, o.camera);
    s.shadow.camera.updateProjectionMatrix();
    s.shadow.bias = -0.0005; s.shadow.normalBias = 0; s.shadow.radius = 3;
    s.target.updateMatrixWorld(); s.updateMatrixWorld();
    s.shadow.needsUpdate = true;
  }

  private viderGroupe(): void {
    this.groupe.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry?.userData.partage) m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    });
    this.scene3d.remove(this.groupe);
    this.groupe = new THREE.Group();
    this.scene3d.add(this.groupe);
  }

  private finiDuRole(role: RoleFini): FiniCatalogueEntree | undefined {
    // mur d'accent sans fini à lui dans la scène : la couleur des murs
    if (role === "mursAccent" && !this.sceneCfg?.finis.mursAccent) role = "murs";
    const fam = this.sceneCfg?.finis[role]?.catalogue ?? FAMILLE_DU_ROLE[role];
    return finiDe(this.catalogue, fam, this.choix.finis[role]);
  }

  private materiaux = new Map<string, THREE.MeshStandardMaterial>();

  /**
   * Motif choisi (styles de céramique : format, pose, joint) pour un matériau à motif : dosseret ou plancher ;
   * {} = motif d'origine du fini.
   */
  private motifDe(m: Materiau, nomTexture: string | null): MotifResolu {
    // mur de brique (fini « brique… » du mur d'accent) : briques de 2 1/4 x 8 po en quinconce, mortier gris pâle
    // (sans ça, le motif métro au joint assorti donnait un mur rouge uni)
    if (m === "mursAccent" && nomTexture === "subway" && /brique/i.test(this.finiDuRole("mursAccent")?.cle ?? "")) {
      return { format: "2.25x8", pose: "demi", joint: "#c8c2b8", largeurJoint: 0.375 };
    }
    const k = m in CLES_CERAMIQUE ? CLES_CERAMIQUE[m as keyof typeof CLES_CERAMIQUE] : null;
    if (!k) return {};
    const st = this.choix.styles ?? {};
    return motifResolu(nomTexture, { format: st[k.format], pose: st[k.pose], joint: st[k.joint], largeurJoint: st[k.largeurJoint], fini: "fini" in k ? st[k.fini] : undefined });
  }

  private materiau(m: Materiau, zone?: string, peinture?: string): THREE.MeshStandardMaterial {
    const role = (ROLES_FINIS as readonly string[]).includes(m) ? (m as RoleFini) : undefined;
    const fini = peinture ? finiDe(this.catalogue, "peinture", peinture) : role ? this.finiDuRole(role) : undefined;
    const nomTex = this.realiste ? textureMateriau(m, fini) : null;
    const motif = this.motifDe(m, nomTex);
    const cle = `${m}|${zone ?? ""}|${peinture ?? ""}|${cleMotif(motif)}`;
    const deja = this.materiaux.get(cle);
    if (deja) return deja;
    const couleur = fini?.couleurHex ?? (FIXES_SET.has(m) ? COULEURS_FIXES[m as keyof typeof COULEURS_FIXES] : "#999999");
    const p = parametresMateriau(m, fini, this.realiste);
    // finition de la peinture (mat, velours, semi-lustré) : reflet des murs
    const estPeinture = m === "murs" || m === "mursAccent" || !!peinture;
    const rugFinition = estPeinture && this.realiste ? rugositePeinture(this.choix.styles?.finitionPeinture) : null;
    if (rugFinition !== null) p.rugosite = rugFinition;
    // salle de bain (C7) : fini du carreau des murs de douche (lustré → texturé)
    if (m === "ceramiqueDouche" && this.realiste && this.choix.styles?.finiCeramiqueDouche) {
      const r = FINIS_CARREAU_DOUCHE.find((x) => x.cle === this.choix.styles?.finiCeramiqueDouche)?.rugosite;
      if (r !== undefined) p.rugosite = r;
    }
    const o: THREE.MeshStandardMaterialParameters = { color: new THREE.Color(couleur), roughness: p.rugosite, metalness: p.metal };
    if (this.realiste) {
      const t = texture(nomTex);
      if (t) o.map = t;
      // inox : reflet du ciel atténué (un frigo inox face aux fenêtres virait au bleu ardoise, QA 2026-12-05)
      o.envMapIntensity = m === "inox" ? 0.7 : m === "poignees" || m.startsWith("metal") || m === "noirMat" ? 1.0 : rugFinition !== null && rugFinition < 0.8 ? 0.45 + (0.92 - rugFinition) * 0.9
        // armoires : reflet rasant de l'HDRI plus faible (des armoires noires vues de biais viraient au gris)
        : m === "armoiresBas" || m === "armoiresHaut" || m === "armoiresIlot" ? 0.28 : 0.45;
    }
    if (m === "verrePorte") { o.transparent = true; o.opacity = 0.3; }
    if (m === "verre") {
      o.transparent = true; o.opacity = this.realiste ? 0.3 : 0.35;
      // réaliste : verre clair et légèrement réfléchissant, la vue extérieure (éclairage) se voit derrière
      if (this.realiste) Object.assign(o, parametresVerre(this.ambiance));
    }
    const mat = new THREE.MeshStandardMaterial(o);
    mat.userData = { zone, verre: m === "verre" };
    // relief et brillance (fichiers CC0 ou motifs de pose) : APRÈS la rugosité finale ; repli procédural en attendant
    if (nomTex && aPbr(nomTex)) {
      const arrivee = appliquerPbr(mat, nomTex, { base: this.base3d, qualite: this.qualite, surCharge: () => this.demanderRendu(), ...motif });
      if (arrivee) this.suivre(arrivee);
    }
    this.materiaux.set(cle, mat);
    return mat;
  }

  private construire(): void {
    if (!this.sceneCfg || this.detruit) return;
    this.viderGroupe();
    this.materiaux = new Map();
    this.mursMaillages = [];
    if (this.animOuv) cancelAnimationFrame(this.animOuv);
    this.animOuv = 0;
    this.ouvrants.clear();
    this.caissons.clear();
    this.boites = construireBoites(this.sceneCfg, this.choix);
    this.encastres = encastres(this.sceneCfg, this.choix, modulesActifs(this.sceneCfg, this.choix).map((a) => a.module)).map((e) => e.position);
    const cles = clesBoites(this.boites);
    const eb = englobante(this.boites.filter((b) => !b.sousPlancher));
    if (eb) this.bornes = { x0: eb.x0 - 40, x1: eb.x1 + 40, z0: eb.y0 - 40, z1: eb.y1 + 40 };
    const aretes = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 });
    const faces = this.realiste ? facesParModule(this.boites) : null;
    const electros: { cle: string; b: Boite; mesh: THREE.Mesh }[] = [];
    const piecesElectro = new Map<string, { b: Boite; mesh: THREE.Object3D }[]>();
    for (let b of this.boites) {
      // armoire de coin : dessinée au complet par rendu/coins-3d.ts (ses jambes ne passent pas par le dessin ordinaire)
      if (b.coin) this.construireCoin(b, aretes);
      if (b.coinPart) continue;
      if (b.sousCadrage) continue; // céramique cachée sous le cadrage d'une fenêtre (comptée au métré seulement)
      // gadget de cuisine : dessiné au complet par rendu/gadgets3d.ts (robinet de remplissage, prises, cellier…)
      if (b.gadget) { this.construireGadget(b); continue; }
      if (b.marcheMonte && (this.murs === "caches" || (this.murs === "coupes" && b.z >= HAUTEUR_COUPE))) continue;
      if (b.estMur) {
        if (this.murs === "caches") continue;
        if (this.murs === "coupes") {
          if (b.z >= HAUTEUR_COUPE || b.k === "fenetre") continue;
          b = { ...b, h: Math.min(b.h, HAUTEUR_COUPE - b.z) };
        }
      }
      if (b.h <= 0) continue;
      const mat = this.materiau(b.m, b.zone, b.peinture);
      let geo: THREE.BufferGeometry;
      const mesh = new THREE.Mesh();
      if (b.k === "dalle" && b.polygone) {
        const forme = new THREE.Shape(b.polygone.map(([x, y]) => new THREE.Vector2(x, y)));
        geo = new THREE.ExtrudeGeometry(forme, { depth: b.h, bevelEnabled: false });
        geo.rotateX(Math.PI / 2); // (x, y) du plan → (x, z) de three ; l'épaisseur descend
        mesh.geometry = geo;
        mesh.position.set(0, b.z + b.h, 0);
      } else if (b.forme === "cylindre") {
        // salle de bain (C7) : cylindre inscrit dans la boîte (miroir rond, vasque, cuvette, bout du bain autoportant)
        if (b.w <= 0 || b.d <= 0) continue;
        geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 40);
        if (b.axe === "x") geo.rotateZ(Math.PI / 2);
        else if (b.axe === "y") geo.rotateX(Math.PI / 2);
        geo.scale(b.w, b.h, b.d);
        mesh.geometry = geo;
        mesh.position.set(b.x + b.w / 2, b.z + b.h / 2, b.y + b.d / 2);
      } else {
        if (b.w <= 0 || b.d <= 0) continue;
        // réaliste : armoires et comptoirs aux arêtes adoucies, coup-de-pied en retrait (géométries partagées)
        geo = faces ? corpsArmoire(b, b.module ? faces.get(b.module) : undefined) ?? boiteUv(b.w, b.h, b.d) : new THREE.BoxGeometry(b.w, b.h, b.d);
        // céramique, comptoir, plancher : motif ancré dans la pièce (joints et veines continus d'un morceau à l'autre)
        if (this.realiste && veutUvMonde(b)) geo = uvMonde(geo, b);
        mesh.geometry = geo;
        mesh.position.set(b.x + b.w / 2, b.z + b.h / 2, b.y + b.d / 2);
        if (b.rot) mesh.rotation.y = b.rot;
      }
      // mur peint d'une autre couleur (accent, couleur par mur) : seulement le côté de la pièce
      if (b.k === "mur" && b.faceInterieure !== undefined && (b.m !== "murs" || b.peinture)) {
        const base = this.materiau("murs", b.zone);
        const mats = [base, base, base, base, base, base];
        mats[b.faceInterieure] = mat;
        mesh.material = mats;
      } else mesh.material = mat;
      mesh.castShadow = !b.estMur && b.k !== "dalle" && b.m !== "verre";
      mesh.receiveShadow = true;
      mesh.userData = { zone: b.zone, m: b.m, module: b.module, estMur: !!b.estMur, k: b.k, lampe: !!b.lampe, bz: b.z, bh: b.h, ...(b.robinet ? { robinet: true } : {}) };
      this.groupe.add(mesh);
      if (b.electro && !b.rot) electros.push({ cle: cles.get(b) ?? `${b.module ?? "_"}#?`, b, mesh });
      if (b.pieceElectro && !b.rot) piecesElectro.set(b.module ?? "_", [...(piecesElectro.get(b.module ?? "_") ?? []), { b, mesh }]);
      if (b.surMur && (b.m === "dosseret" || b.auMur)) this.mursMaillages.push({ mesh, n: new THREE.Vector2(0, 0), c: new THREE.Vector2(), module: `mur:${b.surMur}`, h: b.h, z: b.z, mur: false });
      if (b.estMur && b.k !== "dalle") {
        const n = b.normale ?? [0, 0];
        this.mursMaillages.push({ mesh, n: new THREE.Vector2(n[0], n[1]), c: new THREE.Vector2(b.x + b.w / 2, b.y + b.d / 2), module: b.module, h: b.h, z: b.z, mur: b.k === "mur" });
      }
      const armoire = b.k === "caisson" || b.k === "haut" || b.k === "colonne" || b.k === "lv";
      if ((armoire || b.k === "comptoir" || b.k === "electro") && !b.rot) {
        if (!this.realiste) {
          const l = new THREE.LineSegments(new THREE.EdgesGeometry(geo), aretes);
          l.position.copy(mesh.position);
          l.raycast = () => {};
          this.groupe.add(l);
        }
        if (armoire && !b.sansPortes && b.m !== "murs") {
          const cle = cles.get(b) ?? `${b.module ?? "_"}#?`;
          const facades = this.realiste
            ? portesShakerV2(b.facadeElectro
              // lave-vaisselle au fini d'électroménager : façade plate, longue barre du même fini
              ? { groupe: this.groupe, materiau: (m, z) => this.materiau(m, z), formePoignees: "barre", styleArmoires: "plat", cle, poignee: b.m === "blanc" ? "inox" : b.m, barreLongue: true }
              : { groupe: this.groupe, materiau: (m, z) => this.materiau(m, z), formePoignees: this.choix.styles?.formePoignees, styleArmoires: styleArmoiresDe(this.choix, zoneArmoiresDe(b)), cle }, b)
            : this.portesTraits(b, cle);
          this.enregistrerCaisson(cle, b, mesh, facades);
        }
      }
    }
    for (const e of electros) this.electroOuvrant(e.cle, e.b, e.mesh, piecesElectro.get(e.b.module ?? "_") ?? []);
    // électro logé dans une colonne (four mural) : la colonne se creuse avec lui (QA 2026-12-05)
    for (const cv of this.caissons.values()) {
      if (!cv.boite.electro) continue;
      const b = cv.boite;
      const hote = [...this.caissons.values()].find((h) => h !== cv && h.boite.k === "colonne" && h.boite.module === b.module && b.x >= h.boite.x - 0.5 && b.x + b.w <= h.boite.x + h.boite.w + 0.5 && b.y >= h.boite.y - 0.5 && b.y + b.d <= h.boite.y + h.boite.d + 0.5);
      if (hote) { cv.hote = hote; (hote.invites ??= []).push(cv); }
    }
    // portes et tiroirs : état voulu, sans animation (changement de choix, de rendu, de murs)
    for (const ov of this.ouvrants.values()) { ov.t = this.cibleDe(ov.o.id) ? 1 : 0; this.appliquerOuvrant(ov); }
    for (const cv of this.caissons.values()) this.majCaisson(cv);
    this.signalerOuverture();
    this.poserMoulures();
    this.peindreSurbrillance(false);
    if (this.murs === "auto") this.majMursAuto();
    this.poserEncastres();
    this.poserModeles();
    this.allumerLampes();
    this.majEclairage();
    this.demanderRendu();
  }

  /** Éclairage réaliste (soleil, vues, DEL) avec l'éclairage des armoires choisi (scene/eclairage-armoires.ts). */
  private majEclairage(): void {
    this.eclairage?.maj(this.boites, this.ambiance, this.realiste, this.sceneCfg ? { e: eclairageArmoires(this.sceneCfg, this.choix), plafond: this.sceneCfg.plafond } : null);
  }

  /**
   * Réaliste : modèles GLB (tabourets, suspensions, chaises, robinet) et petit décor. Les blocs d'un module ne sont
   * cachés qu'à l'ARRIVÉE de son modèle : fichier bloqué ou absent = les blocs restent (mode simple : blocs seulement).
   */
  private poserModeles(): void {
    retirerModeles(this.modeles);
    const gen = ++this.genModeles;
    if (!this.realiste || !this.sceneCfg) return;
    let poses: PoseModele[] = [];
    try { poses = decorAuto(this.sceneCfg, this.boites, this.choix); } catch { return; }
    const couleurPoignees = this.finiDuRole("poignees")?.couleurHex;
    // robinet choisi (styles offerts) : son style et son fini ; sinon le robinet d'avant au fini des poignées
    const rob = robinetDe(this.sceneCfg, this.choix);
    const metalRobinet = rob && rob.materiau !== "poignees" ? { couleur: COULEURS_FIXES[rob.materiau as keyof typeof COULEURS_FIXES], rugosite: parametresMateriau(rob.materiau, undefined, true).rugosite } : null;
    for (const p of poses) {
      // le modèle prend la zone et le matériau du module qu'il remplace (pioche, surbrillance de la zone)
      const source = p.module ? this.groupe.children.find((o) => o.userData.module === p.module && (p.remplace !== "robinet" || o.userData.m === "poignees" || o.userData.robinet)) : undefined;
      const ud = source ? { module: p.module, zone: source.userData.zone, m: source.userData.m, estMur: false } : {};
      this.suivre(new Promise<void>((fin) => {
        placerModele(this.modeles, p.nom, p.pos, p.rotation, {
          base: `${this.base3d}/modeles/`, hauteur: p.hauteur, plafond: p.plafond, userData: ud,
          style: p.style, fini: p.fini, longueur: p.longueur, genre: p.genre,
          ...(p.nom === "robinet" && metalRobinet ? { couleur: metalRobinet.couleur, rugosite: metalRobinet.rugosite } : p.nom === "robinet" && couleurPoignees ? { couleur: couleurPoignees } : {}),
          surCharge: () => {
            if (gen === this.genModeles && p.remplace) this.cacherBlocs(p);
            if (gen === this.genModeles) allumerModeles(this.modeles, this.ambiance === "soir");
            this.masquerSuspensionsProches();
            this.demanderRendu();
            fin();
          },
          surErreur: () => fin(),
        });
      }));
    }
  }

  /**
   * Moulures choisies (couronne, cache-lumière, plinthes et cadrages en profils, corbeaux, cantonnière, panneaux,
   * pilastres : scene/moulures.ts → rendu/moulures3d.ts). Rien quand aucune n'est choisie (rendu d'avant).
   */
  private poserMoulures(): void {
    if (!this.sceneCfg) return;
    let m3d;
    try { m3d = construireMoulures3d(calculerMoulures(this.sceneCfg, this.choix, this.boites), (mat) => this.materiau(mat), this.murs); } catch { return; }
    for (const mesh of m3d.maillages) this.groupe.add(mesh);
    for (const { mesh, mur } of m3d.parMur) this.mursMaillages.push({ mesh, n: new THREE.Vector2(0, 0), c: new THREE.Vector2(), module: `mur:${mur}`, h: 1, z: 0, mur: false });
  }

  /**
   * Encastrés au plafond : disque blanc (4 po) dans une collerette, tourné vers le bas (invisible d'en haut, la pièce
   * n'a pas de plafond dessiné). Allumés le soir comme les abat-jour (userData.lampe).
   */
  private poserEncastres(): void {
    if (!this.encastres.length || !this.sceneCfg) return;
    const P = this.sceneCfg.plafond;
    const disque = new THREE.CircleGeometry(2, 28).rotateX(Math.PI / 2);
    const bague = new THREE.RingGeometry(2, 2.9, 28).rotateX(Math.PI / 2);
    const matDisque = new THREE.MeshStandardMaterial({ color: 0xf7f3ea, roughness: 0.4 });
    const matBague = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    for (const [x, y] of this.encastres) {
      for (const [geo, mat, dy, lampe] of [[disque, matDisque, 0.12, true], [bague, matBague, 0.05, false]] as const) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, P - dy, y);
        m.userData = { m: "blanc", module: "encastres", estMur: false, lampe };
        this.groupe.add(m);
      }
    }
  }

  /** Cache les blocs qu'un modèle arrivé remplace. */
  private cacherBlocs(p: PoseModele): void {
    for (const o of this.groupe.children) {
      const u = o.userData as { module?: string; m?: string; bz?: number; bh?: number };
      if (u.module === p.module && blocRemplace(u, [p], u.bz, u.bh)) { o.visible = false; delete o.userData.cacheProche; }
    }
  }

  /**
   * Portes en traits (rendu simple), une porte par groupe (pivot à la charnière). Fermée : les traits seuls, comme
   * avant ; ouverte : un panneau plein de l'armoire apparaît sous les traits.
   */
  private portesTraits(e: Boite, cle: string, parent: THREE.Object3D = this.groupe): { o: Ouvrant; groupe: THREE.Group; fond: null; panneau: THREE.Mesh | null }[] {
    if (Math.min(e.w, e.d) < 3) return [];
    const face = e.face ?? "y+";
    const axe: "x" | "z" = face[0] === "x" ? "x" : "z";
    const out = face.endsWith("+") ? 1 : -1;
    const pos = face === "x-" ? e.x - 0.05 : face === "x+" ? e.x + e.w + 0.05 : face === "y+" ? e.y + e.d + 0.05 : e.y - 0.05;
    const len = axe === "x" ? e.d : e.w, start = axe === "x" ? e.y : e.x;
    const n = e.k === "lv" ? 1 : e.portes ?? portesParDefaut(len), dw = len / n;
    const z0 = e.z + (e.k === "caisson" || e.k === "lv" ? 4 : 0.5), z1 = e.portesHautes ? repereFace(e).top : e.z + e.h - 0.5;
    const P = (u: number, v: number) => (axe === "z" ? new THREE.Vector3(u, v, pos) : new THREE.Vector3(pos, v, u));
    const trait = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 });
    const liste = ouvrantsSimples(e, cle);
    // banc de tiroirs : un rectangle (et un groupe) par tiroir ; sinon une porte par colonne, comme avant
    const banc = facadeEmpilee(e);
    const simples = new Map(liste.map((o) => [o.i, o]));
    const sortie: { o: Ouvrant; groupe: THREE.Group; fond: null; panneau: THREE.Mesh | null }[] = [];
    const fixes: THREE.Vector3[] = [];
    const cases = banc ? liste.map((o) => ({ o, a: o.a, b: o.b, z0: o.z0, z1: o.z1 })) : Array.from({ length: n }, (_, i) => ({ o: simples.get(i), a: start + i * dw + 0.6, b: start + (i + 1) * dw - 0.6, z0, z1 }));
    // style des portes, vitre et poignée aussi en mode simple (rendu/traits-portes.ts)
    const styleTraits = e.facadeElectro ? "plat" : styleArmoiresDe(this.choix, zoneArmoiresDe(e));
    const formeTraits = e.facadeElectro ? "barre" : this.choix.styles?.formePoignees ?? "barre";
    for (const { o, a, b, z0, z1 } of cases) {
      const pts: THREE.Vector3[] = o ? [] : fixes;
      const genre = o ? (e.k === "lv" ? "bas" : o.facade) : undefined;
      for (const [u1, v1, u2, v2] of traitsFacade({ a, b, z0, z1, genre, cote: e.k !== "lv" && o?.charniere === "b" }, { style: styleTraits, vitree: !!e.vitree, forme: formeTraits })) pts.push(P(u1, v1), P(u2, v2));
      if (!o) continue;
      const g = new THREE.Group();
      g.userData = { ouvrant: o.id };
      const [px, py, pz] = pivotOuvrant(e, o, -0.7);
      g.position.set(px, py, pz);
      const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts.map((p) => p.sub(g.position))), trait);
      l.raycast = () => {};
      g.add(l);
      // panneau de la porte (0,74 po, derrière les traits), visible seulement ouverte
      const ep = 0.74, c = (axe === "z" ? e.y + (out > 0 ? e.d : 0) : e.x + (out > 0 ? e.w : 0)) + out * (-0.7 + ep / 2);
      const geo = axe === "z" ? new THREE.BoxGeometry(b - a, z1 - z0, ep) : new THREE.BoxGeometry(ep, z1 - z0, b - a);
      const panneau = new THREE.Mesh(geo, this.materiau(e.m, e.zone));
      if (axe === "z") panneau.position.set((a + b) / 2, (z0 + z1) / 2, c); else panneau.position.set(c, (z0 + z1) / 2, (a + b) / 2);
      panneau.position.sub(g.position);
      panneau.visible = false;
      panneau.castShadow = true; panneau.receiveShadow = true;
      panneau.userData = { zone: e.zone, m: e.m, module: e.module, estMur: false, ouvrant: o.id };
      g.add(panneau);
      parent.add(g);
      sortie.push({ o, groupe: g, fond: null, panneau });
    }
    if (fixes.length) {
      const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(fixes), trait);
      l.raycast = () => {};
      parent.add(l);
    }
    return sortie;
  }

  /**
   * Gadget de cuisine (rendu/gadgets3d.ts) : modèle toujours visible (rien à creuser), ce qui bouge enregistré comme
   * une façade (même clic, même « Tout ouvrir ») ; le contenu du tiroir de recharge va dans le groupe de son tiroir.
   */
  private construireGadget(b: Boite): void {
    const g = construireGadget3d({ materiau: (m, z) => this.materiau(m, z), realiste: this.realiste }, b);
    this.groupe.add(g.objet);
    if (g.tiroir) {
      const ov = this.ouvrants.get(g.tiroir.id);
      if (ov) { this.groupe.updateMatrixWorld(true); ov.groupe.attach(g.tiroir.contenu); }
    }
    if (!g.ouvrants.length) return;
    const cv: CaissonVivant = { boite: b, corps: new THREE.Object3D(), creux: null, ouvrants: [], panneaux: [], fabriquerCreux: () => new THREE.Group() };
    for (const f of g.ouvrants) {
      const ov: OuvrantVivant = { o: f.o, groupe: f.groupe, base: f.groupe.position.clone(), angle: 0, axe: "y", course: new THREE.Vector3(), fond: null, panneau: null, caisson: cv, t: 0, anime: f.anime };
      cv.ouvrants.push(ov);
      this.ouvrants.set(f.o.id, ov);
    }
    this.caissons.set(`${b.gadget!.id}#gadget`, cv);
  }

  /** Armoire de coin (scene/coins.ts) : corps, façades qui s'ouvrent, intérieur (rendu/coins-3d.ts). */
  private construireCoin(b: Boite, aretes: THREE.LineBasicMaterial): void {
    const style = styleArmoiresDe(this.choix, zoneArmoiresDe(b));
    const c = construireCoin3d({
      groupe: this.groupe, materiau: (m, z) => this.materiau(m, z), realiste: this.realiste, aretes,
      facades: (e, cle, parent) => (this.realiste
        ? portesShakerV2({ groupe: parent as THREE.Group, materiau: (m, z) => this.materiau(m, z), formePoignees: this.choix.styles?.formePoignees, styleArmoires: style, cle }, e)
        : this.portesTraits(e, cle, parent)),
    }, b);
    if (!c.ouvrants.length) return;
    const cv: CaissonVivant = { boite: b, corps: c.corps, creux: null, ouvrants: [], panneaux: [], fabriquerCreux: c.fabriquerCreux };
    for (const f of c.ouvrants) {
      const ov: OuvrantVivant = { o: f.o, groupe: f.groupe, base: f.groupe.position.clone(), angle: f.angle, axe: f.axe, course: new THREE.Vector3(f.course[0], 0, f.course[1]), fond: f.fond, panneau: f.panneau ?? null, caisson: cv, t: 0, anime: f.anime };
      cv.ouvrants.push(ov);
      this.ouvrants.set(f.o.id, ov);
    }
    this.caissons.set(`${b.module ?? "_"}#coin`, cv);
  }

  private peindreSurbrillance(rendre = true): void {
    for (const mat of this.materiaux.values()) {
      const z = (mat.userData as { zone?: string }).zone;
      if ((mat.userData as { verre?: boolean; lumineux?: boolean }).verre || (mat.userData as { lumineux?: boolean }).lumineux) continue;
      const c = z && z === this.selection ? 0x7a2a48 : z && z === this.survol ? 0x333333 : 0x000000;
      mat.emissive.setHex(c);
      mat.emissiveIntensity = z === this.selection ? 0.22 : 0.2;
    }
    if (rendre) this.demanderRendu();
  }

  private brancherControles(): void {
    const dom = this.renderer.domElement;
    const pointeurs = new Map<number, { x: number; y: number }>();
    let glisse: { pan: boolean; x: number; y: number } | null = null;
    let bouge = 0;
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      dom.addEventListener(t, f as EventListener, o);
      this.ecouteurs.push(() => dom.removeEventListener(t, f as EventListener));
    };
    const pan = (dx: number, dy: number) => {
      const k = this.ctl.r * 0.0018;
      const droite = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
      const avant = new THREE.Vector3(Math.sin(this.ctl.theta), 0, Math.cos(this.ctl.theta));
      this.ctl.cible.addScaledVector(droite, -dx * k).addScaledVector(avant, -dy * k);
    };
    on("contextmenu", (e) => e.preventDefault());
    // clavier en visite : flèches / WASD (rien quand on écrit dans un champ)
    const touches = (e: KeyboardEvent) => {
      if (!this.visite.actif) return;
      const cible = e.target as HTMLElement | null;
      if (cible && /^(INPUT|TEXTAREA|SELECT)$/.test(cible.tagName)) return;
      const k = e.key.toLowerCase();
      const pas = e.shiftKey ? 12 : 6;
      if (k === "arrowup" || k === "w") this.deplacer(pas);
      else if (k === "arrowdown" || k === "s") this.deplacer(-pas);
      else if (k === "arrowleft" || k === "a") this.deplacer(0, 0, 0.08);
      else if (k === "arrowright" || k === "d") this.deplacer(0, 0, -0.08);
      else if (k === "escape") this.setVisite(false);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", touches);
    this.ecouteurs.push(() => window.removeEventListener("keydown", touches));
    let glisseActif = false;
    on("pointerdown", (e) => {
      this.presentation(false);
      if (this.glisseur && e.button === 0 && !e.shiftKey && !pointeurs.size && !this.visite.actif) {
        const p = this.pioche(e.clientX, e.clientY);
        if (p && this.glisseur.saisir(p, e)) {
          glisseActif = true;
          dom.setPointerCapture(e.pointerId);
          dom.style.cursor = "grabbing";
          return;
        }
      }
      dom.setPointerCapture(e.pointerId);
      pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      glisse = { pan: e.button === 2 || e.shiftKey, x: e.clientX, y: e.clientY };
      bouge = 0;
    });
    on("pointerup", (e) => {
      if (glisseActif) { glisseActif = false; dom.style.cursor = ""; this.glisseur?.lacher(e); return; }
      pointeurs.delete(e.pointerId);
      if (!pointeurs.size) {
        if (glisse && bouge < 6 && e.button === 0) {
          const p = this.pioche(e.clientX, e.clientY);
          if (p?.ouvrant && this.ouvrirAuClic) this.basculer(p.ouvrant);
          this.surClic?.(p, e);
        }
        glisse = null;
      }
    });
    on("pointercancel", (e) => { if (glisseActif) { glisseActif = false; this.glisseur?.lacher(null); return; } pointeurs.delete(e.pointerId); if (!pointeurs.size) glisse = null; });
    on("pointermove", (e) => {
      if (glisseActif) { this.glisseur?.bouger(e); return; }
      if (!pointeurs.has(e.pointerId)) {
        const p = this.pioche(e.clientX, e.clientY);
        const z = p?.zone ?? null;
        if (z !== this.survol) { this.survol = z; this.peindreSurbrillance(); }
        // main : ce qui se touche (option à changer, porte ou tiroir qui s'ouvre)
        dom.style.cursor = z || (p?.ouvrant && this.ouvrirAuClic) ? "pointer" : "grab";
        this.surSurvol?.(p, e);
        return;
      }
      if (pointeurs.size === 2) {
        const ids = [...pointeurs.keys()];
        const a = pointeurs.get(ids[0])!, b = pointeurs.get(ids[1])!;
        const d0 = Math.hypot(a.x - b.x, a.y - b.y);
        pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const a2 = pointeurs.get(ids[0])!, b2 = pointeurs.get(ids[1])!;
        const d1 = Math.hypot(a2.x - b2.x, a2.y - b2.y);
        if (this.visite.actif) { this.deplacer((d1 - d0) * 0.4); bouge = 99; return; }
        this.ctl.r = Math.max(60, Math.min(1500, (this.ctl.r * d0) / Math.max(1, d1)));
        pan((a2.x + b2.x - (a.x + b.x)) / 2, (a2.y + b2.y - (a.y + b.y)) / 2);
        this.appliquerCamera();
        bouge = 99;
        return;
      }
      pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!glisse) return;
      const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
      glisse.x = e.clientX; glisse.y = e.clientY;
      bouge += Math.abs(dx) + Math.abs(dy);
      if (this.visite.actif) {
        this.visite.yaw += dx * 0.005;
        this.visite.pitch = Math.max(-0.9, Math.min(0.9, this.visite.pitch + dy * 0.004));
      } else if (glisse.pan) pan(dx, dy);
      else { this.ctl.theta -= dx * 0.008; this.ctl.phi = Math.max(0.02, Math.min(1.55, this.ctl.phi - dy * 0.008)); }
      this.appliquerCamera();
    });
    on("pointerleave", (e) => {
      if (this.survol) { this.survol = null; this.peindreSurbrillance(); }
      this.surSurvol?.(null, e as PointerEvent);
    });
    on("wheel", (e) => {
      e.preventDefault();
      this.presentation(false);
      if (this.visite.actif) { this.deplacer(-Math.sign(e.deltaY) * 10); return; }
      this.ctl.r = Math.max(60, Math.min(1500, this.ctl.r * (1 + Math.sign(e.deltaY) * 0.1)));
      this.appliquerCamera();
    }, { passive: false });
  }
}

/** Boîte dont les UV sont en pouces : les textures gardent leur taille réelle. */
function boiteUv(w: number, h: number, d: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]);
  }
  return g;
}

function round(n: number, dec = 1): number {
  const k = 10 ** dec;
  return Math.round(n * k) / k;
}
