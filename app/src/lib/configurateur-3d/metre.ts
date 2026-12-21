/**
 * Métré automatique (G1 du plan « la suite ») : quantités tirées de la 3D, pour l'ÉQUIPE seulement (jamais montré au
 * client). Module PUR : scène + choix (completerChoix) + catalogue → lignes { poste, rôle, fini, quantité nette, perte,
 * quantité à commander, unité }, liste des caissons et des façades. Tout part des boîtes du build (ce que la 3D dessine).
 *
 * Règles (décidées, à corriger au besoin) :
 *  - Pièces : seules les pièces qui ne sont pas « contexte » comptent ; un élément dont le centre est dans une pièce de
 *    contexte (salle de bain voisine…) est ignoré. Un mur compte s'il borde une pièce comptée (côté pièce).
 *  - Dosseret : surface des boîtes « dosseret » de la 3D (hauteur choisie, fenêtres et ouvertures déjà découpées), moins
 *    ce qui est caché derrière une armoire, un électro ou une colonne collés au mur (on ne carrelle pas derrière une
 *    armoire du haut ; derrière une hotte inox, oui : le carreau se voit).
 *  - Plancher : pièces comptées (plancher du rôle « plancher ») moins l'emprise des caissons posés au sol (armoires du
 *    bas, colonnes, îlot et ses panneaux) ; on pose SOUS les électros (frigo, cuisinière, lave-vaisselle) et sous le
 *    débord de l'îlot.
 *  - Murs à peindre : côté pièce, du plancher au plafond, moins les ouvertures, le dosseret et ce qui est collé au mur
 *    (armoires, comptoirs, électros). Une couleur par mur (accent, couleur propre, choix du client). Plinthes et
 *    cadrages ne sont pas déduits (quelques pi²).
 *  - Comptoirs : dessus des boîtes « comptoir » (pi²) et longueur le long du mur (pi lin.), îlot et péninsule à part.
 *  - Caissons : une boîte d'armoire = un caisson (l'îlot compte pour un caisson de sa longueur) ; moins de 6 po de large
 *    = remplissage (aucune porte ni tiroir). Portes et tiroirs : le découpage de la 3D (rendu/ouvrants.ts) ; poignées =
 *    une par façade (aucune avec la prise encastrée) ; panneau de lave-vaisselle compté à part.
 *  - Moulures : plinthes le long des murs comptés (coupées aux portes, aux passages et derrière ce qui est posé au sol
 *    contre le mur) et cadrages des ouvertures côté pièce, comme la 3D les dessine.
 *  - Pertes (pourcentages réglables par entreprise) : céramique 10 %, chevrons / point de Hongrie / diagonale 15 %,
 *    plancher 8 %, peinture 10 %, comptoir 0 % (gabarit), moulures 10 %. Quantité à commander = nette × (1 + perte),
 *    arrondie à l'unité supérieure.
 */

import { CLES_AMENAGEMENTS, DEF_AMENAGEMENT, estCleAmenagement, type CleAmenagement } from "./scene/amenagements";
import { construireBoites, modulesActifs, mursActifs, carteMurs, geometrieMur, repereModule, coinsBoite, type Boite } from "./build";
import { completerChoix, type Choix, type ConfigScene, type Module, type Point, type RoleFini } from "./scene/schema";
import { FAMILLE_DU_ROLE, type FiniCatalogueEntree } from "./materials/catalogue";
import { MOTIF_PAR_TEXTURE } from "./materials/poses-liste";
import { motifResolu } from "./materials/ceramique";
import { encastres } from "./scene/mobilier";
import { eclairageArmoires, lignesMetreEclairage } from "./scene/eclairage-armoires";
import { CLES_CERAMIQUE, FORMES_POIGNEES, FINITIONS_PEINTURE, STYLES_ARMOIRES } from "./scene/styles";
import { detailsSurface, textureDuRole } from "./scene/client";
import { texteEquipements } from "./scene/equipements";
import { roleCouleurZone, styleArmoiresDe, zoneArmoiresDe, type ZoneArmoires } from "./scene/armoires";
import { bancTiroirs, estArmoire, facadesDe, repereFace } from "./rendu/ouvrants";
import { compteCoin } from "./scene/coins";
import { choixSdb } from "./scene/salle-de-bain";
import { cotesContreMurs, plansBain, plansDouche } from "./build/sdb";
import { BANCS_DOUCHE, DRAINS_DOUCHE, LUMINAIRES_VANITE, MIROIRS_VANITE, PORTES_DOUCHE, TYPES_TOILETTE, VASQUES_VANITE } from "./scene/salle-de-bain-liste";
import type { SurfaceCeramique } from "./scene/styles";
import { lignesMoulures, moulureOfferte, panneauxPaliers } from "./scene/moulures";
import { lignesMetreGadgets } from "./scene/gadgets";

// ------------------------------------------------------------------ pertes

export const CLES_PERTES = ["ceramique", "poseComplexe", "plancher", "peinture", "comptoir", "moulures"] as const;
export type ClePerte = (typeof CLES_PERTES)[number];
export type Pertes = Record<ClePerte, number>;

/** Pertes par défaut (%) : décision de l'admin du 2026-12-03 (moulures : 10 %, usuel). */
export const PERTES_DEFAUT: Pertes = { ceramique: 10, poseComplexe: 15, plancher: 8, peinture: 10, comptoir: 0, moulures: 10 };

export const LIBELLES_PERTES: Record<ClePerte, string> = {
  ceramique: "Céramique",
  poseComplexe: "Chevrons, point de Hongrie, diagonale",
  plancher: "Plancher (bois, flottant)",
  peinture: "Peinture",
  comptoir: "Comptoir (gabarit)",
  moulures: "Moulures",
};

/** Clé du réglage d'organisation (lib/reglages.ts) : JSON partiel { ceramique: 12, … }. */
export const CLE_REGLAGE_PERTES = "configurateur:pertes";

/** Pertes valides (0 à 50 %) fusionnées avec les défauts ; valeurs inconnues ou invalides ignorées. */
export function pertesValides(brut: unknown): Pertes {
  const out: Pertes = { ...PERTES_DEFAUT };
  let o: unknown = brut;
  if (typeof brut === "string") { try { o = JSON.parse(brut); } catch { o = null; } }
  if (o && typeof o === "object") {
    for (const k of CLES_PERTES) {
      const v = Number((o as Record<string, unknown>)[k]);
      if ((o as Record<string, unknown>)[k] !== undefined && (o as Record<string, unknown>)[k] !== null && Number.isFinite(v) && v >= 0 && v <= 50) out[k] = Math.round(v * 10) / 10;
    }
  }
  return out;
}

/** Poses qui demandent plus de coupes (perte « poseComplexe »). */
const POSES_COMPLEXES = new Set(["chevrons", "pointHongrie", "diagonale"]);

// ------------------------------------------------------------------ sortie

export type UniteMetre = "pi²" | "pi lin." | "un.";

export interface LigneMetre {
  /** Clé stable de la ligne (estimation : une ligne par clé). */
  cle: string;
  poste: string;
  role: RoleFini | null;
  fini: { cle: string; nom: string; details: string[] } | null;
  quantiteNette: number;
  /** Perte en % (0 = aucune). */
  perte: number;
  clePerte: ClePerte | null;
  quantiteCommande: number;
  unite: UniteMetre;
  /** Précision lisible (pi lin. d'un comptoir, portes et tiroirs d'une zone…). */
  note?: string;
  /** Ligne reprise dans l'estimation (G2) : quantité d'un fini à commander. */
  pourEstimation: boolean;
}

export interface CaissonMetre {
  zone: ZoneArmoires;
  type: string;
  largeur: number;
  hauteur: number;
  profondeur: number;
  vitree: boolean;
  nombre: number;
  /** Aménagements intérieurs de ces caissons (noms ; absent : aucun). */
  amenagements?: string[];
}

export interface Metre {
  lignes: LigneMetre[];
  caissons: CaissonMetre[];
  facades: { portes: number; portesVitrees: number; tiroirs: number; poignees: number; panneauxLaveVaisselle: number; remplissages: number; formePoignees: string };
  /** Détail par mur (po², pour vérifier à la main). */
  murs: { id: string; nom: string; longueur: number; peinture: number; dosseret: number; couleur: string | null }[];
  pertes: Pertes;
  hypotheses: string[];
  /** Armoires de coin, en texte (type, côté du mort, aménagement, dimensions). */
  coins?: string[];
  /** Aménagements intérieurs (F3) : nombre par sorte, avec la quincaillerie à prévoir ; absent : aucun. */
  amenagements?: { cle: string; nom: string; nombre: number; detail: string }[];
}

// ------------------------------------------------------------------ géométrie

interface Rect { a0: number; a1: number; b0: number; b1: number }

/** Aire de l'union de rectangles (compression des coordonnées). */
export function aireUnion(rects: Rect[]): number {
  const rs = rects.filter((r) => r.a1 - r.a0 > 1e-9 && r.b1 - r.b0 > 1e-9);
  if (!rs.length) return 0;
  const xs = [...new Set(rs.flatMap((r) => [r.a0, r.a1]))].sort((a, b) => a - b);
  let aire = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1], xm = (x0 + x1) / 2;
    const bandes = rs.filter((r) => r.a0 <= xm && r.a1 >= xm).map((r) => [r.b0, r.b1] as const).sort((a, b) => a[0] - b[0]);
    let couvert = 0, deb = -Infinity, fin = -Infinity;
    for (const [b0, b1] of bandes) {
      if (b0 > fin) { if (fin > deb) couvert += fin - deb; deb = b0; fin = b1; } else fin = Math.max(fin, b1);
    }
    if (fin > deb) couvert += fin - deb;
    aire += couvert * (x1 - x0);
  }
  return aire;
}

/** Longueur de l'union d'intervalles. */
function longueurUnion(iv: [number, number][]): number {
  const s = iv.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let tot = 0, deb = -Infinity, fin = -Infinity;
  for (const [a, b] of s) { if (a > fin) { if (fin > deb) tot += fin - deb; deb = a; fin = b; } else fin = Math.max(fin, b); }
  if (fin > deb) tot += fin - deb;
  return tot;
}

function dansPolygone(p: Point, poly: Point[]): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

function airePolygone(poly: Point[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(a) / 2;
}

const centre = (b: Boite): Point => [b.x + b.w / 2, b.y + b.d / 2];
const pointCentre = (r: { o: Point; u: Point; n: Point; L: number; D: number }): Point => [r.o[0] + r.u[0] * r.L / 2 + r.n[0] * r.D / 2, r.o[1] + r.u[1] * r.L / 2 + r.n[1] * r.D / 2];
const PO2_PI2 = 144;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Nombre lisible (virgule décimale). */
const fr = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 1 });
/** Quantité à commander : arrondie à l'unité supérieure (tolérance d'arrondi). */
const commande = (net: number, perte: number) => Math.ceil(net * (1 + perte / 100) - 1e-6);

/** Boîte qui cache un mur ou le plancher (armoire, électro, colonne, panneau d'armoire). */
function masque(b: Boite): boolean {
  if (b.k === "caisson" || b.k === "haut" || b.k === "colonne" || b.k === "lv" || b.k === "electro") return true;
  return b.k === "boite" && (b.m === "armoiresHaut" || b.m === "armoiresBas" || b.m === "armoiresIlot" || !!b.ilot);
}
/** Posé au sol (plancher non posé dessous) : caissons et panneaux d'armoires ; PAS les électros. */
function surLeSol(b: Boite): boolean {
  return b.z <= 1 && b.k !== "electro" && b.k !== "lv" && (b.k === "caisson" || b.k === "colonne" || (b.k === "boite" && masque(b)));
}

/** Projection d'une boîte sur un mur : étendue le long du mur (s) et distance au mur (t). */
function surMur(b: Boite, de: Point, u: Point, n: Point): { s0: number; s1: number; t0: number } {
  const pts = b.rot ? coinsBoite(b) : ([[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.d], [b.x, b.y + b.d]] as Point[]);
  const ss = pts.map((p) => (p[0] - de[0]) * u[0] + (p[1] - de[1]) * u[1]);
  const ts = pts.map((p) => (p[0] - de[0]) * n[0] + (p[1] - de[1]) * n[1]);
  return { s0: Math.min(...ss), s1: Math.max(...ss), t0: Math.min(...ts) };
}

// ------------------------------------------------------------------ calcul

export const LIBELLE_TYPE: Partial<Record<Module["type"], string>> = {
  armoireBas: "Bas", armoireHaut: "Haut", armoireJusquauComptoir: "Haut jusqu'au comptoir", colonne: "Colonne", garageElectros: "Garage à électros",
  frigoEncastre: "Au-dessus du frigo", plaqueEtFour: "Bas pour four encastré", buffet: "Buffet", portesCoulissantes: "Bas du garde-manger", ilot: "Îlot", peninsule: "Péninsule",
  boite: "Meuble",
  vanite: "Vanité",
  tiroirElectro: "Bas sous tiroir chauffant", stationCafe: "Station café",
};

/**
 * Métré d'une scène avec ces choix. `catalogue` : finis de l'organisation (noms, textures) ; `pertes` : réglage de
 * l'organisation (défauts sinon).
 */
export function calculerMetre(scene: ConfigScene, choixPartiel: Partial<Choix> | null | undefined, catalogue: FiniCatalogueEntree[], pertesPartielles?: Partial<Pertes> | null): Metre {
  const choix = completerChoix(scene, choixPartiel);
  const pertes = pertesValides(pertesPartielles ?? {});
  const boites = construireBoites(scene, choix);
  const P = scene.plafond;
  const hypotheses: string[] = [];

  // pièces comptées et pièces de contexte
  const comptees = scene.pieces.filter((p) => !p.contexte);
  const contexte = scene.pieces.filter((p) => p.contexte);
  const horsContexte = (b: Boite) => !contexte.some((p) => dansPolygone(centre(b), p.polygone));
  const boitesUtiles = boites.filter((b) => !b.estMur && horsContexte(b));

  // modules par id (orientation des comptoirs, libellés des caissons)
  const actifs = modulesActifs(scene, choix);
  const murs = carteMurs(scene, choix);
  const moduleDe = new Map<string, Module>();
  const cheminDe = new Map<string, string>();
  for (const a of actifs) { const k = a.module.id ?? a.chemin; moduleDe.set(k, a.module); cheminDe.set(k, a.chemin); }

  // ---------------------------------------------------------------- murs : peinture, dosseret, plinthes
  const masques = boitesUtiles.filter(masque);
  // céramique de douche (C7) : pas peinte
  const masquesMur = [...masques, ...boitesUtiles.filter((b) => b.k === "comptoir" || b.m === "ceramiqueDouche")];
  const dosserets = boitesUtiles.filter((b) => b.m === "dosseret");
  const detailMurs: Metre["murs"] = [];
  const peintureParCle = new Map<string, { role: RoleFini; cle: string | null; aire: number }>();
  let aireDosseret = 0, plinthes = 0, cadrages = 0;
  const CADRE = 2.5, PLINTHE = 4.5;
  for (const { mur } of mursActifs(scene, choix)) {
    let g: ReturnType<typeof geometrieMur>;
    try { g = geometrieMur(mur); } catch { continue; }
    const { u, n, L } = g;
    const zb = Math.max(0, mur.z0 ?? 0), zt = Math.min(mur.z1 ?? P, P);
    if (zt <= zb) continue;
    const milieu: Point = [mur.de[0] + u[0] * L / 2 + n[0] * 2, mur.de[1] + u[1] * L / 2 + n[1] * 2];
    const compte = comptees.length ? comptees.some((p) => dansPolygone(milieu, p.polygone)) : true;
    const clip = (r: Rect): Rect => ({ a0: Math.max(0, r.a0), a1: Math.min(L, r.a1), b0: Math.max(zb, r.b0), b1: Math.min(zt, r.b1) });
    const ouv: Rect[] = (mur.ouvertures ?? []).map((o) => clip({ a0: o.debut, a1: o.debut + o.largeur, b0: o.allege ?? 0, b1: (o.allege ?? 0) + o.hauteur }));
    const contre = (b: Boite) => {
      const p = surMur(b, mur.de, u, n);
      return p.t0 >= -0.5 && p.t0 <= 1.5 && Math.min(L, p.s1) - Math.max(0, p.s0) > 1 ? p : null;
    };
    const rectsDe = (bs: Boite[]) => bs.flatMap((b) => { const p = contre(b); return p ? [clip({ a0: p.s0, a1: p.s1, b0: b.z, b1: b.z + b.h })] : []; });
    const D = rectsDe(dosserets), M = rectsDe(masquesMur);
    const aireD = aireUnion([...D, ...ouv, ...M]) - aireUnion([...ouv, ...M]);
    aireDosseret += aireD;
    if (!compte) continue;
    const aireMur = L * (zt - zb);
    const peinture = aireMur - aireUnion([...ouv, ...M, ...D]);
    const role: RoleFini = mur.accent && scene.finis.mursAccent ? "mursAccent" : "murs";
    const cleCouleur = choix.murs?.[mur.id] ?? mur.couleur ?? choix.finis[role] ?? choix.finis.murs ?? null;
    const k = `${role}:${cleCouleur ?? ""}`;
    const pc = peintureParCle.get(k) ?? { role, cle: cleCouleur, aire: 0 };
    pc.aire += peinture;
    peintureParCle.set(k, pc);
    detailMurs.push({ id: mur.id, nom: mur.nom ?? mur.id, longueur: r1(L), peinture: r1(peinture), dosseret: r1(aireD), couleur: cleCouleur });
    // plinthes et cadrages (comme la coquille les dessine)
    if (mur.moulures !== false && (mur.z0 ?? 0) >= -1) {
      const coupes: [number, number][] = (mur.ouvertures ?? []).filter((o) => (o.allege ?? 0) < PLINTHE).map((o) => [o.debut, o.debut + o.largeur]);
      for (const b of masques.filter(surLeSol)) { const p = contre(b); if (p) coupes.push([Math.max(0, p.s0), Math.min(L, p.s1)]); }
      plinthes += L - longueurUnion(coupes.map(([a, b]) => [Math.max(0, a), Math.min(L, b)]));
      const z1 = mur.z1 ?? P;
      for (const o of mur.ouvertures ?? []) {
        const zo = o.allege ?? 0, haut = zo + o.hauteur;
        if (haut + CADRE > z1 - 0.5 && zo < 1) continue;
        const g0 = Math.max(0, o.debut - CADRE), d1 = Math.min(L, o.debut + o.largeur + CADRE);
        cadrages += 2 * (Math.min(haut + CADRE, z1) - zo);
        if (haut + CADRE <= z1) cadrages += d1 - g0;
        if (o.type === "fenetre" && zo > 6) cadrages += d1 - g0;
      }
    }
  }

  // ---------------------------------------------------------------- plancher
  const piecesPlancher = comptees.filter((p) => (p.plancher ?? "plancher") === "plancher");
  let airePlancher = piecesPlancher.reduce((s, p) => s + airePolygone(p.polygone), 0);
  for (const b of masques.filter(surLeSol)) if (piecesPlancher.some((p) => dansPolygone(centre(b), p.polygone))) airePlancher -= b.w * b.d;
  // salle de bain (C7) : pas de plancher de la pièce sous une douche ni sous un bain encastré
  const sdb = choixSdb(scene, choix);
  const douches: ReturnType<typeof plansDouche>[] = [], bains: ReturnType<typeof plansBain>[] = [];
  for (const a of actifs) {
    if (a.module.type !== "douche" && a.module.type !== "bain") continue;
    let r;
    try { r = repereModule(a.module, { plafond: P, murs, chemin: a.chemin }); } catch { continue; }
    if (!r) continue;
    const cotes = cotesContreMurs(r, murs);
    if (a.module.type === "douche") douches.push(plansDouche(r.L, r.D, P, cotes, sdb));
    else bains.push(plansBain(r.L, r.D, P, cotes, sdb));
    const c: Point = pointCentre(r);
    if ((a.module.type === "douche" || sdb.bain !== "autoportant") && piecesPlancher.some((p) => dansPolygone(c, p.polygone))) airePlancher -= r.L * r.D;
  }
  airePlancher = Math.max(0, airePlancher);

  // ---------------------------------------------------------------- comptoirs
  let aireComptoir = 0, linComptoir = 0, aireIlot = 0, linIlot = 0;
  // longueur : étendue de chaque comptoir le long de son mur (morceaux autour de l'évier et bandes de débord comprises,
  // sans les compter deux fois) ; surface : toutes les boîtes
  const etendues = new Map<string, { a0: number; a1: number; ilot: boolean }>();
  for (const b of boitesUtiles.filter((x) => x.k === "comptoir")) {
    const mod = b.module ? moduleDe.get(b.module) : undefined;
    let longueur = Math.max(b.w, b.d), axeX = b.w >= b.d;
    if (mod) {
      try {
        const r = repereModule(mod, { plafond: P, murs, chemin: cheminDe.get(b.module!) ?? "" });
        if (r && !b.rot) { axeX = Math.abs(r.u[0]) > 0.5; longueur = axeX ? b.w : b.d; }
        else if (r) { longueur = b.w; axeX = true; }
      } catch { /* garde la plus grande dimension */ }
    }
    const ilot = mod?.type === "ilot" || mod?.type === "peninsule";
    if (ilot) aireIlot += b.w * b.d; else aireComptoir += b.w * b.d;
    if (!b.module || b.rot || b.coin || mod?.type === "armoireCoin") { if (ilot) linIlot += longueur; else linComptoir += longueur; continue; }
    const cle = `${b.module}|${b.z}|${axeX ? "x" : "y"}`;
    const a0 = axeX ? b.x : b.y, a1 = a0 + (axeX ? b.w : b.d);
    const e = etendues.get(cle);
    etendues.set(cle, e ? { a0: Math.min(e.a0, a0), a1: Math.max(e.a1, a1), ilot } : { a0, a1, ilot });
  }
  for (const e of etendues.values()) { if (e.ilot) linIlot += e.a1 - e.a0; else linComptoir += e.a1 - e.a0; }

  // ---------------------------------------------------------------- caissons et façades
  const forme = choix.styles?.formePoignees ?? "barre";
  const caissons = new Map<string, CaissonMetre>();
  const parZone: Record<ZoneArmoires, { caissons: number; portes: number; tiroirs: number }> = { haut: { caissons: 0, portes: 0, tiroirs: 0 }, bas: { caissons: 0, portes: 0, tiroirs: 0 }, ilot: { caissons: 0, portes: 0, tiroirs: 0 } };
  const fac = { portes: 0, portesVitrees: 0, tiroirs: 0, poignees: 0, panneauxLaveVaisselle: 0, remplissages: 0 };
  const rangs = new Map<string, number>();
  const coinsTexte: string[] = [];
  const amCompte = new Map<CleAmenagement, number>();
  for (const b of boites) {
    const m = b.module ?? "_";
    const rang = rangs.get(m) ?? 0;
    rangs.set(m, rang + 1);
    if (!estArmoire(b) || !horsContexte(b)) continue;
    const zone = zoneArmoiresDe(b)!;
    // armoire de coin : UN caisson (ses jambes ne comptent pas à part), façades du coin
    if (b.coinPart && !b.coin) continue;
    if (b.coin) {
      const c = b.coin, n = compteCoin(c);
      const type = c.type === "aveugle" ? `Coin aveugle (mort à ${c.cote})` : c.type === "carrousel" ? "Coin carrousel" : c.type === "diagonale" ? "Coin en diagonale" : "Coin, tablettes ouvertes";
      const cleC = [zone, type, r1(c.LA), r1(c.h), r1(c.LB), false].join("|");
      const cc = caissons.get(cleC) ?? { zone, type, largeur: r1(c.LA), hauteur: r1(c.h), profondeur: r1(c.enL ? c.LB : c.D), vitree: false, nombre: 0 };
      cc.nombre++;
      caissons.set(cleC, cc);
      parZone[zone].caissons++;
      parZone[zone].portes += n.portes; parZone[zone].tiroirs += n.tiroirs;
      fac.portes += n.portes; fac.tiroirs += n.tiroirs; fac.remplissages += n.remplissages;
      if (forme !== "encastree") fac.poignees += n.poignees;
      coinsTexte.push(`${zone === "haut" ? "Haut" : "Bas"} : ${n.texte}`);
      if (c.type === "diagonale" && c.comptoir) aireComptoir += ((c.LA - c.D) * (c.LB - c.D)) / 2;
      if (c.type === "diagonale" && c.niveau === "bas") airePlancher = Math.max(0, airePlancher - ((c.LA - c.D) * (c.LB - c.D)) / 2);
      continue;
    }
    // lave-vaisselle habillé : panneau d'armoire ; façade d'appareil (non intégré) : rien à fabriquer
    if (b.k === "lv") { if (!b.facadeElectro) { fac.panneauxLaveVaisselle++; if (forme !== "encastree") fac.poignees++; } continue; }
    const rf = repereFace(b);
    if (rf.len < 6) { fac.remplissages++; continue; }
    const mod = b.module ? moduleDe.get(b.module) : undefined;
    let type = (mod && LIBELLE_TYPE[mod.type]) ?? (b.k === "haut" ? "Haut" : b.k === "colonne" ? "Colonne" : "Bas");
    if (mod?.type === "buffet") type = b.k === "haut" ? "Buffet, haut" : "Buffet, bas";
    if (mod?.type === "ilot" && rang > 0 && b.k === "caisson") type = "Îlot, côté des tabourets";
    if (bancTiroirs(b)) type = `${type}, banc de ${bancTiroirs(b)} tiroirs`;
    if (b.niches?.length) type = `${type}, niche ${b.niches.map((n) => (n.genre === "four" ? "four" : "micro-ondes")).join(" + ")}`;
    const am = (b.amenagements ?? []).filter(estCleAmenagement);
    for (const k of am) amCompte.set(k, (amCompte.get(k) ?? 0) + 1);
    const hc = b.hauteurCaisse ?? b.h; // armoire d'évier abaissée sous la cuve : sa vraie hauteur
    const cleC = [zone, type, r1(rf.len), r1(hc), r1(rf.prof), !!b.vitree, am.join(",")].join("|");
    const c = caissons.get(cleC) ?? { zone, type, largeur: r1(rf.len), hauteur: r1(hc), profondeur: r1(rf.prof), vitree: !!b.vitree, nombre: 0, ...(am.length ? { amenagements: am.map((k) => DEF_AMENAGEMENT[k].nom) } : {}) };
    c.nombre++;
    caissons.set(cleC, c);
    parZone[zone].caissons++;
    for (const o of facadesDe(b, `${m}#${rang}`)) {
      if (o.genre === "tiroir") { fac.tiroirs++; parZone[zone].tiroirs++; } else { fac.portes++; parZone[zone].portes++; if (b.vitree) fac.portesVitrees++; }
      if (forme !== "encastree") fac.poignees++;
    }
  }

  // ---------------------------------------------------------------- lignes
  const finiDe = (role: RoleFini, cle?: string | null) => {
    const f = scene.finis[role];
    const c = cle ?? choix.finis[role] ?? f?.defaut;
    if (!c) return null;
    const famille = f?.catalogue ?? FAMILLE_DU_ROLE[role];
    const e = catalogue.find((x) => x.famille === famille && x.cle === c);
    return { cle: c, nom: e?.nom ?? c, details: [] as string[] };
  };
  const lignes: LigneMetre[] = [];
  const ajouter = (l: Omit<LigneMetre, "quantiteCommande" | "perte"> & { perte?: number }) => {
    const perte = l.perte ?? (l.clePerte ? pertes[l.clePerte] : 0);
    lignes.push({ ...l, perte, quantiteNette: l.unite === "un." ? l.quantiteNette : r1(l.quantiteNette), quantiteCommande: l.unite === "un." ? l.quantiteNette : commande(r2(l.quantiteNette), perte) });
  };

  // perte d'une surface de céramique ou de plancher selon le fini et la pose effective
  const pose = (surface: SurfaceCeramique): { complexe: boolean; genre: string | null } => {
    const tex = textureDuRole(scene, catalogue, choix, surface);
    const motif = tex ? MOTIF_PAR_TEXTURE[tex] : undefined;
    if (!motif) return { complexe: false, genre: null };
    const k = CLES_CERAMIQUE[surface];
    const val = (c: keyof typeof k) => (scene.styles?.[k[c]] ? choix.styles?.[k[c]] ?? scene.styles[k[c]]!.defaut : undefined);
    const p = motifResolu(tex, { format: val("format"), pose: val("pose"), joint: val("joint"), largeurJoint: val("largeurJoint") }).pose ?? motif.pose;
    return { complexe: POSES_COMPLEXES.has(p), genre: motif.genre };
  };

  if (aireDosseret > 0.5) {
    const f = finiDe("dosseret");
    if (f) f.details = detailsSurface(scene, catalogue, choix, "dosseret").texte;
    const p = pose("dosseret");
    // dosseret en dalle (quartz, béton) : comme le comptoir ; sinon céramique
    const clePerte: ClePerte = !p.genre ? "comptoir" : p.complexe ? "poseComplexe" : "ceramique";
    ajouter({ cle: "dosseret", poste: "Dosseret", role: scene.finis.dosseret ? "dosseret" : null, fini: f, quantiteNette: aireDosseret / PO2_PI2, clePerte, unite: "pi²", pourEstimation: true });
  }
  if (airePlancher > 0.5) {
    const f = scene.finis.plancher ? finiDe("plancher") : null;
    if (f) f.details = detailsSurface(scene, catalogue, choix, "plancher").texte;
    const p = pose("plancher");
    const clePerte: ClePerte = p.complexe ? "poseComplexe" : p.genre && p.genre !== "bois" ? "ceramique" : "plancher";
    ajouter({ cle: "plancher", poste: "Plancher", role: scene.finis.plancher ? "plancher" : null, fini: f, quantiteNette: airePlancher / PO2_PI2, clePerte, unite: "pi²", pourEstimation: true, note: `${piecesPlancher.map((p) => p.nom).join(", ")} ; sans l'emprise des armoires et de l'îlot` });
  }
  // ---------------------------------------------------------------- salle de bain (C7)
  const aireMursDouche = [...douches, ...bains].reduce((t, d) => t + d.aireMurs, 0);
  const airePlancherDouche = douches.reduce((t, d) => t + d.airePlancher, 0);
  if (aireMursDouche > 0.5) {
    const f = finiDe("ceramiqueDouche");
    if (f) f.details = detailsSurface(scene, catalogue, choix, "ceramiqueDouche").texte;
    const p = pose("ceramiqueDouche");
    ajouter({ cle: "douche-murs", poste: douches.length ? "Céramique des murs de douche" : "Céramique autour du bain", role: scene.finis.ceramiqueDouche ? "ceramiqueDouche" : null, fini: f, quantiteNette: aireMursDouche / PO2_PI2, clePerte: p.complexe ? "poseComplexe" : "ceramique", unite: "pi²", pourEstimation: true, note: "jusqu'au plafond, niches, seuil et banc compris" });
  }
  if (airePlancherDouche > 0.5) {
    const f = finiDe("plancherDouche");
    if (f) f.details = detailsSurface(scene, catalogue, choix, "plancherDouche").texte;
    ajouter({ cle: "douche-plancher", poste: "Plancher de douche", role: scene.finis.plancherDouche ? "plancherDouche" : null, fini: f, quantiteNette: airePlancherDouche / PO2_PI2, clePerte: pose("plancherDouche").complexe ? "poseComplexe" : "ceramique", unite: "pi²", pourEstimation: true, note: `pente vers le drain (${(DRAINS_DOUCHE.find((d) => d.cle === sdb.drain)?.nom ?? sdb.drain).toLowerCase()})` });
  }
  const bordure = [...douches, ...bains].reduce((t, d) => t + d.bordure, 0);
  if (bordure > 1) ajouter({ cle: "douche-bordure", poste: "Profilé de bordure (céramique de douche)", role: null, fini: null, quantiteNette: bordure / 12, clePerte: "moulures", unite: "pi lin.", pourEstimation: true, note: "arêtes des murs carrelés, tour des niches, seuil et banc" });
  if (aireMursDouche + airePlancherDouche > 0.5) ajouter({ cle: "douche-membrane", poste: "Membrane d'étanchéité", role: null, fini: null, quantiteNette: (aireMursDouche + airePlancherDouche) / PO2_PI2, clePerte: "ceramique", unite: "pi²", pourEstimation: false, note: "murs et plancher de douche" });
  for (const [i, d] of douches.entries()) {
    const suffixe = douches.length > 1 ? ` (douche ${i + 1})` : "";
    const lin = d.longueurDrain;
    ajouter({ cle: `douche-drain-${i}`, poste: `Drain de douche${suffixe}`, role: null, fini: null, quantiteNette: 1, clePerte: null, unite: "un.", pourEstimation: true, note: lin ? `drain linéaire d'environ ${Math.round(lin)} po${sdb.drain === "lineaireEntree" ? ", à l'entrée" : ", au fond"}` : "drain central, pente en quatre sens" });
    if (sdb.porte !== "sansPorte") ajouter({ cle: `douche-porte-${i}`, poste: `Porte de douche${suffixe}`, role: null, fini: null, quantiteNette: 1, clePerte: null, unite: "un.", pourEstimation: true, note: `${PORTES_DOUCHE.find((p) => p.cle === sdb.porte)?.nom ?? sdb.porte}, verre trempé ${Math.round(d.L)} po d'ouverture` });
    if (d.niches.length) ajouter({ cle: `douche-niches-${i}`, poste: `Niche${d.niches.length > 1 ? "s" : ""} de douche${suffixe}`, role: null, fini: null, quantiteNette: d.niches.length, clePerte: null, unite: "un.", pourEstimation: false, note: `${Math.round(d.niches[0].s1 - d.niches[0].s0)} x ${Math.round(d.niches[0].z1 - d.niches[0].z0)} po, bas à ${Math.round(d.niches[0].z0)} po, ${sdb.carrelageNiche === "contraste" ? "intérieur contrasté" : "carrelage assorti"}` });
    if (d.banc) ajouter({ cle: `douche-banc-${i}`, poste: `Banc de douche${suffixe}`, role: null, fini: null, quantiteNette: 1, clePerte: null, unite: "un.", pourEstimation: false, note: BANCS_DOUCHE.find((b) => b.cle === sdb.banc)?.nom });
  }
  const vanites = actifs.filter((a) => a.module.type === "vanite" && a.module.meuble);
  if (vanites.length) {
    const n = vanites.length * (sdb.typeVanite === "double" ? 2 : 1);
    ajouter({ cle: "vanite-vasques", poste: "Vasques", role: null, fini: null, quantiteNette: n, clePerte: null, unite: "un.", pourEstimation: true, note: `${VASQUES_VANITE.find((v) => v.cle === sdb.vasque)?.nom.toLowerCase()}, un robinet par vasque` });
    ajouter({ cle: "vanite-miroir", poste: "Miroir", role: null, fini: null, quantiteNette: sdb.miroir === "rectangulaire" ? vanites.length : n, clePerte: null, unite: "un.", pourEstimation: true, note: MIROIRS_VANITE.find((v) => v.cle === sdb.miroir)?.nom });
    ajouter({ cle: "vanite-luminaire", poste: "Luminaire de vanité", role: null, fini: null, quantiteNette: sdb.luminaire === "appliques" ? (n === 2 && sdb.miroir !== "rectangulaire" ? 3 : 2) * vanites.length : vanites.length, clePerte: null, unite: "un.", pourEstimation: true, note: LUMINAIRES_VANITE.find((v) => v.cle === sdb.luminaire)?.nom });
  }
  if (sdb.offert) {
    const toilettes = actifs.filter((a) => a.module.type === "toilette").length;
    if (toilettes) ajouter({ cle: "toilette", poste: "Toilette", role: null, fini: null, quantiteNette: toilettes, clePerte: null, unite: "un.", pourEstimation: true, note: TYPES_TOILETTE.find((t) => t.cle === sdb.toilette)?.nom.toLowerCase() });
  }

  const finition = scene.styles?.finitionPeinture ? FINITIONS_PEINTURE.find((x) => x.cle === (choix.styles?.finitionPeinture ?? scene.styles!.finitionPeinture!.defaut))?.nom : undefined;
  for (const [k, pc] of peintureParCle) {
    if (pc.aire < 0.5) continue;
    const f = pc.cle ? finiDe(pc.role, pc.cle) : null;
    if (f && finition) f.details = [`finition ${finition.toLowerCase()}`];
    const memeRole = [...peintureParCle.values()].filter((x) => x.role === pc.role).length > 1;
    const poste = (pc.role === "mursAccent" ? "Peinture, mur d'accent" : "Peinture des murs") + (memeRole && f ? ` (${f.nom})` : "");
    ajouter({ cle: `peinture:${k}`, poste, role: scene.finis[pc.role] ? pc.role : null, fini: f, quantiteNette: pc.aire / PO2_PI2, clePerte: "peinture", unite: "pi²", pourEstimation: true, note: "surface d'une couche, plafond non compris" });
  }
  if (aireComptoir > 0.5) {
    const f = scene.finis.comptoir ? finiDe("comptoir") : null;
    ajouter({ cle: "comptoir", poste: "Comptoirs", role: scene.finis.comptoir ? "comptoir" : null, fini: f, quantiteNette: aireComptoir / PO2_PI2, clePerte: "comptoir", unite: "pi²", pourEstimation: true, note: `${fr(linComptoir / 12)} pi lin.` });
    ajouter({ cle: "comptoir-lin", poste: "Comptoirs (longueur)", role: scene.finis.comptoir ? "comptoir" : null, fini: f, quantiteNette: linComptoir / 12, clePerte: "comptoir", unite: "pi lin.", pourEstimation: false });
  }
  if (aireIlot > 0.5) {
    const f = scene.finis.comptoir ? finiDe("comptoir") : null;
    ajouter({ cle: "comptoir-ilot", poste: "Comptoir de l'îlot", role: scene.finis.comptoir ? "comptoir" : null, fini: f, quantiteNette: aireIlot / PO2_PI2, clePerte: "comptoir", unite: "pi²", pourEstimation: true, note: `${fr(linIlot / 12)} pi lin.` });
    ajouter({ cle: "comptoir-ilot-lin", poste: "Comptoir de l'îlot (longueur)", role: scene.finis.comptoir ? "comptoir" : null, fini: f, quantiteNette: linIlot / 12, clePerte: "comptoir", unite: "pi lin.", pourEstimation: false });
  }
  const TITRES_ZONES: Record<ZoneArmoires, string> = { haut: "Armoires du haut", bas: "Armoires du bas", ilot: "Armoires de l'îlot" };
  for (const zone of ["haut", "bas", "ilot"] as ZoneArmoires[]) {
    const z = parZone[zone];
    if (!z.caissons) continue;
    const role = roleCouleurZone(scene, zone);
    const f = scene.finis[role] ? finiDe(role) : null;
    const offreStyle = !!(scene.styles?.styleArmoires || scene.styles?.[zone === "haut" ? "styleArmoiresHaut" : zone === "bas" ? "styleArmoiresBas" : "styleArmoiresIlot"]);
    if (f && offreStyle) f.details = [`portes ${STYLES_ARMOIRES.find((s) => s.cle === styleArmoiresDe(choix, zone))?.nom.toLowerCase() ?? ""}`];
    ajouter({ cle: `armoires:${zone}`, poste: TITRES_ZONES[zone], role: scene.finis[role] ? role : null, fini: f, quantiteNette: z.caissons, clePerte: null, unite: "un.", pourEstimation: true, note: `${z.caissons} caisson(s), ${z.portes} porte(s), ${z.tiroirs} tiroir(s)` });
  }
  if (fac.poignees > 0) {
    const f = scene.finis.poignees ? finiDe("poignees") : null;
    if (f && scene.styles?.formePoignees) f.details = [FORMES_POIGNEES.find((x) => x.cle === forme)?.nom.toLowerCase() ?? forme];
    ajouter({ cle: "poignees", poste: "Poignées", role: scene.finis.poignees ? "poignees" : null, fini: f, quantiteNette: fac.poignees, clePerte: null, unite: "un.", pourEstimation: true, note: `une par porte et par tiroir${fac.panneauxLaveVaisselle ? ", lave-vaisselle compris" : ""}` });
  } else if (forme === "encastree") hypotheses.push("Poignées : prise encastrée, aucune quincaillerie à commander.");
  // aménagements intérieurs (F3) : une ligne par sorte, en unités ; pas repris dans l'estimation (à chiffrer par l'ébéniste)
  const amenagements = CLES_AMENAGEMENTS.filter((k) => amCompte.has(k)).map((k) => ({ cle: k, nom: DEF_AMENAGEMENT[k].nom, nombre: amCompte.get(k)!, detail: DEF_AMENAGEMENT[k].detail }));
  for (const a of amenagements) ajouter({ cle: `amenagement:${a.cle}`, poste: `Aménagement : ${a.nom.charAt(0).toLowerCase()}${a.nom.slice(1)}`, role: null, fini: null, quantiteNette: a.nombre, clePerte: null, unite: "un.", pourEstimation: false, note: a.detail });
  // éclairage (électricien) : suspensions et encastrés choisis ; pas repris dans l'estimation
  const suspensions = actifs.reduce((n, a) => n + (a.module.type === "luminaires" ? (choix.styles?.styleLuminaires === "lineaire" ? 1 : a.module.positions.length) : 0), 0);
  if (suspensions) ajouter({ cle: "luminaires", poste: "Luminaires suspendus", role: null, fini: null, quantiteNette: suspensions, clePerte: null, unite: "un.", pourEstimation: false, note: "sorties au plafond" });
  const nEnc = encastres(scene, choix, actifs.map((a) => a.module)).length;
  if (nEnc) ajouter({ cle: "encastres", poste: "Encastrés au plafond", role: null, fini: null, quantiteNette: nEnc, clePerte: null, unite: "un.", pourEstimation: false, note: "DEL 4 po, environ 5 pi entre eux" });
  // évier, robinet (plombier) et électros choisis par le client : une ligne chacun ; pas repris dans l'estimation
  for (const l of texteEquipements(scene, choix, actifs.map((a) => a.module)).lignes) {
    const [poste, detail] = l.texte.split(" : ");
    const n = l.surface === "electros" ? 0 : actifs.filter((a) => a.module.type === "evier").length;
    ajouter({ cle: `equipement:${l.surface}`, poste, role: null, fini: { cle: l.surface, nom: detail, details: [] }, quantiteNette: n || 1, clePerte: null, unite: "un.", pourEstimation: false, note: l.surface === "electros" ? "fini des électroménagers (frigo et lave-vaisselle)" : undefined });
  }
  // éclairage sous et dans les armoires (scene/eclairage-armoires.ts) : seulement si offert ; électricien, hors estimation
  for (const l of lignesMetreEclairage(eclairageArmoires(scene, choix), boites, scene.plafond, fac.tiroirs)) ajouter({ ...l, role: null, fini: null, clePerte: null, pourEstimation: false });
  // moulures offertes au client : une ligne par type (plinthes, cadrages, couronne, cache-lumière…), scene/moulures.ts
  const detail = lignesMoulures(scene, choix, boites, { plinthes, cadrages }, scene.finis.moulures ? finiDe("moulures") : null);
  if (detail) { for (const l of detail.lignes) ajouter(l); hypotheses.push(...detail.hypotheses); }
  else if (plinthes + cadrages > 1) {
    const f = scene.finis.moulures ? finiDe("moulures") : null;
    ajouter({ cle: "moulures", poste: "Moulures (plinthes et cadrages)", role: scene.finis.moulures ? "moulures" : null, fini: f, quantiteNette: (plinthes + cadrages) / 12, clePerte: "moulures", unite: "pi lin.", pourEstimation: true, note: `plinthes ${fr(plinthes / 12)} pi lin., cadrages ${fr(cadrages / 12)} pi lin.` });
  }
  // paliers entre armoires du haut (armoire relevée au-dessus d'une hotte…) : panneaux de fin posés d'office ; avec les
  // moulures offertes, ils sont déjà dans « Panneaux de fin »
  if (!moulureOfferte(scene)) {
    const pal = panneauxPaliers(scene, choix, boites);
    if (pal.length) ajouter({ cle: "moulures:panneauxFin", poste: "Panneaux de fin", role: null, fini: null, quantiteNette: pal.length, clePerte: null, unite: "un.", pourEstimation: true, note: `paliers entre armoires du haut (côtés à découvert), panneau ${pal[0].style === "plat" ? "plat" : "shaker"}, couleur des armoires` });
  }

  // gadgets de cuisine (plombier, électricien, ébéniste ; scene/gadgets.ts) : pas repris dans l'estimation
  for (const g of lignesMetreGadgets(scene, choix, actifs.map((a) => a.module))) {
    ajouter({ cle: g.cle, poste: g.poste, role: null, fini: null, quantiteNette: g.quantite, clePerte: null, unite: g.unite, pourEstimation: false, ...(g.note ? { note: g.note } : {}) });
  }

  hypotheses.push(
    "Pièces de contexte ignorées ; murs comptés du côté de la pièce seulement.",
    "Plancher posé sous les électros et le débord de l'îlot, pas sous les armoires ni l'îlot.",
    "Dosseret : rien derrière les armoires, électros et colonnes ; carrelé derrière la hotte.",
    "Peinture : surface à peindre (une couche) du plancher au plafond, plafond non compris.",
  );
  if (fac.remplissages) hypotheses.push(`${fac.remplissages} remplissage(s) de moins de 6 po : sans porte ni tiroir.`);

  return {
    lignes,
    caissons: [...caissons.values()].sort((a, b) => ["haut", "bas", "ilot"].indexOf(a.zone) - ["haut", "bas", "ilot"].indexOf(b.zone) || a.type.localeCompare(b.type, "fr") || a.largeur - b.largeur),
    facades: { ...fac, formePoignees: forme },
    murs: detailMurs,
    pertes,
    hypotheses,
    ...(coinsTexte.length ? { coins: coinsTexte } : {}),
    ...(amenagements.length ? { amenagements } : {}),
  };
}

/** Texte court d'une ligne (MCP, rapport) : « Dosseret : Zellige blanc cassé (3x12) — 48,4 pi² + 10 % = 54 pi² ». */
export function texteLigneMetre(l: LigneMetre): string {
  const fini = l.fini ? ` : ${l.fini.nom}${l.fini.details.length ? ` (${l.fini.details.join(", ")})` : ""}` : "";
  const perte = l.perte ? ` + ${fr(l.perte)} % = ${fr(l.quantiteCommande)} ${l.unite}` : "";
  return `${l.poste}${fini} — ${fr(l.quantiteNette)} ${l.unite}${perte}`;
}

