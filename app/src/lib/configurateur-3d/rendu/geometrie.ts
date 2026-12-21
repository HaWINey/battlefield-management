/**
 * Géométrie « plus vraie » des armoires (volet géométrie du chantier configurateur-realisme).
 *
 *  - boiteArrondie : boîte aux arêtes adoucies (chanfrein d'un segment, normales lissées → paraît arrondi) dont les UV
 *    sont RE-PROJETÉES EN POUCES (comme boiteUv) : les textures gardent leur taille réelle.
 *  - corpsArmoire : caisson du bas avec coup-de-pied EN RETRAIT (3 po), haut / colonne / comptoir aux arêtes adoucies.
 *  - portesShakerV2 : portes du rendu réaliste (découpage et poignées barre / bouton / encastrée repris de l'ancien
 *    portesShaker du moteur), avec joints de 1/8 po sur fond sombre, cadres et panneaux aux arêtes adoucies.
 *
 * Unité : pouces ; three.js : y = hauteur, z = y du plan. Géométries centrées (comme BoxGeometry).
 * ⚠️ Importe three.js : à charger seulement par import différé (comme moteur.ts).
 */

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Boite } from "../build";
import type { Materiau } from "../scene/schema";
import { STYLE_ARMOIRES_DEFAUT, STYLES_ARMOIRES, type StyleArmoires } from "../scene/styles";
import { AVANCE_FACADES, facadeEmpilee, facadesDe, pivotOuvrant, repereFace, type Ouvrant } from "./ouvrants";

export { STYLE_ARMOIRES_DEFAUT, STYLES_ARMOIRES, type StyleArmoires };

/** Rayons (po) : petits, pour adoucir sans changer les cotes. */
export const RAYONS = { corps: 0.1, comptoir: 0.25, cadre: 0.1, panneau: 0.08, poignee: 0.2 } as const;
/** Demi-joint : 1/16 po de chaque côté → 1/8 po entre deux portes ou entre tiroir et porte. */
const DEMI_JOINT = 1 / 16;
/** Les portes sont posées devant un fond sombre (épaisseur 0,04 po à 0,01 po de la caisse). */
const AVANCE_PORTES = 0.06;
const PLINTHE = 4, RETRAIT_PLINTHE = 3;

// ------------------------------------------------------------------ boîtes

const cache = new Map<string, THREE.BufferGeometry>();
/** Indexe la géométrie (sommets identiques fusionnés : ≈ 4 fois moins de sommets à transformer) et la met en cache. */
function garder(cle: string, g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ix = mergeVertices(g, 1e-4);
  if (ix !== g) g.dispose();
  ix.userData.partage = true; // le moteur ne la libère pas avec la scène
  cache.set(cle, ix);
  return ix;
}

/**
 * Boîte aux arêtes adoucies, UV en pouces. Mise en cache par dimensions (des centaines de pièces identiques) :
 * géométrie PARTAGÉE (userData.partage : le moteur ne la libère pas avec la scène).
 */
export function boiteArrondie(w: number, h: number, d: number, rayon: number = RAYONS.corps, uvTourne = false): THREE.BufferGeometry {
  const r = Math.min(rayon, w / 2, h / 2, d / 2);
  const cle = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r.toFixed(3)}${uvTourne ? "|t" : ""}`;
  const deja = cache.get(cle);
  if (deja) return deja;
  if (cache.size > 3000) { for (const x of cache.values()) x.dispose(); cache.clear(); }
  // trop mince pour un arrondi visible : boîte simple (moins de sommets)
  const g: THREE.BufferGeometry = r < 0.03 ? new THREE.BoxGeometry(w, h, d).toNonIndexed() : new RoundedBoxGeometry(w, h, d, 1, r);
  projeterUv(g, w, h, d);
  if (uvTourne) tournerUv(g);
  return garder(cle, g);
}

/**
 * UV échangées (u ↔ v) : le fil du bois (le long de v) devient horizontal sur la face avant. Traverses des cadres et
 * façades de tiroir (QA 2026-12-05 : tout le fil était vertical, traverses et tiroirs compris).
 */
function tournerUv(g: THREE.BufferGeometry): void {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) { const u = uv.getX(i); uv.setXY(i, uv.getY(i), u); }
  uv.needsUpdate = true;
}

/**
 * UV en pouces, projetées selon l'axe dominant de la normale (mêmes axes que boiteUv : faces ±x → (z, y),
 * ±y → (x, z), ±z → (x, y)), origine au coin minimal de la boîte englobante (w, h, d centrée).
 */
export function projeterUv(g: THREE.BufferGeometry, w: number, h: number, d: number, decalage = new THREE.Vector3()): void {
  const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute;
  let uv = g.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv || uv.count !== p.count) { uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2); g.setAttribute("uv", uv); }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + decalage.x + w / 2, y = p.getY(i) + decalage.y + h / 2, z = p.getZ(i) + decalage.z + d / 2;
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ax >= ay && ax >= az) uv.setXY(i, z, y);
    else if (ay >= az) uv.setXY(i, x, z);
    else uv.setXY(i, x, y);
  }
  uv.needsUpdate = true;
}

/**
 * Géométrie du corps d'une boîte du moteur (centrée, comme boiteUv(b.w, b.h, b.d)) :
 *  - caisson / lave-vaisselle posé au sol avec une face : coup-de-pied en retrait de 3 po sur 4 po de haut ;
 *  - haut, colonne, caisson : arêtes adoucies ; comptoir : chant arrondi (1/4 po).
 * Renvoie null pour les autres genres (garder boiteUv).
 */
export function corpsArmoire(b: Boite, faceModule?: Boite["face"]): THREE.BufferGeometry | null {
  const { w, h, d } = b;
  if (w <= 0 || h <= 0 || d <= 0 || b.rot) return null;
  if (b.k === "comptoir") {
    const f = b.face ?? faceModule;
    return f ? comptoirArrondi(w, h, d, f[0] === "x" ? "x" : "z") : null;
  }
  if (b.k === "haut" || b.k === "colonne") return boiteArrondie(w, h, d, RAYONS.corps);
  if (b.k !== "caisson" && b.k !== "lv") return null;
  const face = b.face;
  if (!face || b.z > 1 || h < PLINTHE + 6) return boiteArrondie(w, h, d, RAYONS.corps);
  const cle = `corps|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${face}`;
  const deja = cache.get(cle);
  if (deja) return deja;
  // caisse au-dessus du coup-de-pied
  const caisse = new RoundedBoxGeometry(w, h - PLINTHE, d, 1, Math.min(RAYONS.corps, w / 2, d / 2)).translate(0, PLINTHE / 2, 0);
  // coup-de-pied en retrait côté face
  const axeX = face[0] === "x", signe = face.endsWith("+") ? 1 : -1;
  const pw = axeX ? w - RETRAIT_PLINTHE : w, pd = axeX ? d : d - RETRAIT_PLINTHE;
  const pied = new THREE.BoxGeometry(pw, PLINTHE, pd).toNonIndexed()
    .translate(axeX ? -signe * RETRAIT_PLINTHE / 2 : 0, -h / 2 + PLINTHE / 2, axeX ? 0 : -signe * RETRAIT_PLINTHE / 2);
  const g = mergeGeometries([caisse, pied.deleteAttribute("uv").setAttribute("uv", new THREE.BufferAttribute(new Float32Array(pied.attributes.position.count * 2), 2))]);
  caisse.dispose(); pied.dispose();
  if (!g) return boiteArrondie(w, h, d, RAYONS.corps);
  projeterUv(g, w, h, d);
  return garder(cle, g);
}

/**
 * Comptoir : chants avant et arrière arrondis (profil extrudé sur la longueur), bouts DROITS pour que deux modules
 * voisins se touchent sans rainure. `profondeur` = axe three.js de la profondeur (face x± → "x", y± → "z").
 */
export function comptoirArrondi(w: number, h: number, d: number, profondeur: "x" | "z", rayon: number = RAYONS.comptoir): THREE.BufferGeometry {
  const cle = `comptoir|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${profondeur}|${rayon}`;
  const deja = cache.get(cle);
  if (deja) return deja;
  const P = profondeur === "x" ? w : d, L = profondeur === "x" ? d : w;
  const r = Math.min(rayon, h / 2 - 0.01, P / 2);
  const f = new THREE.Shape();
  const x0 = -P / 2, x1 = P / 2, y0 = -h / 2, y1 = h / 2;
  f.moveTo(x0 + r, y0); f.lineTo(x1 - r, y0); f.quadraticCurveTo(x1, y0, x1, y0 + r);
  f.lineTo(x1, y1 - r); f.quadraticCurveTo(x1, y1, x1 - r, y1);
  f.lineTo(x0 + r, y1); f.quadraticCurveTo(x0, y1, x0, y1 - r);
  f.lineTo(x0, y0 + r); f.quadraticCurveTo(x0, y0, x0 + r, y0);
  const g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(f, { depth: L, bevelEnabled: false, curveSegments: 3 }).translate(0, 0, -L / 2);
  // profil dans (x, y), longueur le long de z : tourner si la profondeur est le long de z
  if (profondeur === "z") g.rotateY(-Math.PI / 2);
  projeterUv(g, w, h, d);
  return garder(cle, g);
}

/** Face des armoires de chaque module (les comptoirs n'en portent pas). */
export function facesParModule(boites: Boite[]): Map<string, NonNullable<Boite["face"]>> {
  const out = new Map<string, NonNullable<Boite["face"]>>();
  for (const b of boites) if (b.module && b.face && (b.k === "caisson" || b.k === "lv") && !out.has(b.module)) out.set(b.module, b.face);
  return out;
}

// ------------------------------------------------------------------ portes

export interface ContexteArmoire {
  /** Groupe où ajouter les pièces (le groupe du moteur, pour le vidage et la pioche). */
  groupe: THREE.Group;
  /** materiau() du moteur. */
  materiau: (m: Materiau, zone?: string) => THREE.Material;
  /** choix.styles.formePoignees (défaut « barre »). */
  formePoignees?: string;
  /** choix.styles.styleArmoires (défaut « shaker »). Les portes vitrées (e.vitree) gardent leur rendu. */
  styleArmoires?: string;
  /** Clé stable de la boîte (identifiants des portes et tiroirs, voir ouvrants.ts). */
  cle?: string;
  /** Matériau des poignées (défaut « poignees ») : façade d'électroménager (lave-vaisselle inox, noir, blanc). */
  poignee?: Materiau;
  /** Barre presque pleine largeur sur une porte du bas (façade d'électroménager). */
  barreLongue?: boolean;
}

/** Une porte ou un tiroir construit : son groupe (pivot à la charnière) et son fond sombre (caché une fois ouvert). */
export interface FacadeConstruite { o: Ouvrant; groupe: THREE.Group; fond: THREE.Mesh | null }

/** Plaque cannelée : côtes verticales de 1 po (0,8 po de côte arrondie + 0,2 po de rainure), une seule géométrie. */
function plaqueCannelee(du: number, dz: number, prof: number, axe: "x" | "z"): THREE.BufferGeometry {
  const cle = `cannele|${du.toFixed(3)}|${dz.toFixed(3)}|${prof}|${axe}`;
  const deja = cache.get(cle);
  if (deja) return deja;
  const n = Math.max(1, Math.round(du / 1.0)), pas = du / n, cote = pas * 0.8;
  const cotes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const u = -du / 2 + pas * (i + 0.5);
    const g = axe === "z" ? new RoundedBoxGeometry(cote, dz, prof, 1, Math.min(0.2, prof / 2)).translate(u, 0, 0)
      : new RoundedBoxGeometry(prof, dz, cote, 1, Math.min(0.2, prof / 2)).translate(0, 0, u);
    cotes.push(g);
  }
  const g = mergeGeometries(cotes) ?? cotes[0];
  if (g !== cotes[0]) cotes.forEach((c) => c.dispose());
  if (axe === "z") projeterUv(g, du, dz, prof); else projeterUv(g, prof, dz, du);
  return garder(cle, g);
}

/**
 * Portes d'armoires « plus vraies » (rendu réaliste du moteur ; style = choix.styles.styleArmoires). Même découpage
 * (portes, tiroir, lave-vaisselle, vitrées) et MÊME logique de poignées ; joints de 1/8 po sur fond sombre, pièces aux
 * arêtes adoucies. Styles : shaker, shakerMince, plat, rainure (cannelé), traditionnel. Le coup-de-pied est dans
 * corpsArmoire (en retrait réel).
 */
export function portesShakerV2(ctx: ContexteArmoire, e: Boite): FacadeConstruite[] {
  if (Math.min(e.w, e.d) < 3) return [];
  const style = (STYLES_ARMOIRES.some((s) => s.cle === ctx.styleArmoires) ? ctx.styleArmoires : STYLE_ARMOIRES_DEFAUT) as StyleArmoires;
  const T = 0.75, O = AVANCE_PORTES, J = DEMI_JOINT;
  const S = style === "shakerMince" ? 1.25 : 2.5;
  const { axe, pos, out, start, len, bas, top } = repereFace(e);
  const M = ctx.materiau(e.m, e.zone), H = ctx.materiau(ctx.poignee ?? "poignees", e.zone);
  /** Parent courant des pièces : le groupe du moteur, ou le groupe d'une porte / d'un tiroir (pivot à la charnière). */
  let parent: THREE.Object3D = ctx.groupe;
  let ouvrant: string | undefined;
  let derniere: THREE.Mesh | null = null;
  const poser = (geo: THREE.BufferGeometry, u0: number, u1: number, z0: number, z1: number, prof: number, m: THREE.Material, off: number, ombre: boolean) => {
    const ms = new THREE.Mesh(geo, m);
    const c = pos + out * (off + prof / 2);
    if (axe === "z") ms.position.set((u0 + u1) / 2, (z0 + z1) / 2, c); else ms.position.set(c, (z0 + z1) / 2, (u0 + u1) / 2);
    if (parent !== ctx.groupe) ms.position.sub(parent.position);
    ms.castShadow = ombre; ms.receiveShadow = true;
    ms.userData = { zone: e.zone, m: e.m, module: e.module, estMur: false, ...(ouvrant ? { ouvrant } : {}) };
    parent.add(ms);
    derniere = ms;
  };
  /** Fil horizontal (traverses, façades de tiroir) : UV tournées, seulement sur le matériau de la façade. */
  let filHorizontal = false;
  const piece = (u0: number, u1: number, z0: number, z1: number, prof: number, m: THREE.Material, off: number, rayon: number, ombre = true, horizontal = filHorizontal) => {
    const du = u1 - u0, dz = z1 - z0;
    if (du <= 0 || dz <= 0) return;
    const t = horizontal && m === M;
    poser(axe === "z" ? boiteArrondie(du, dz, prof, rayon, t) : boiteArrondie(prof, dz, du, rayon, t), u0, u1, z0, z1, prof, m, off, ombre);
  };
  const forme = ctx.formePoignees ?? "barre";
  /** Cadre de 4 pièces (montants pleine hauteur, traverses entre les deux : joints visibles comme une vraie porte). */
  const cadre = (a: number, b: number, z0: number, z1: number, s: number) => {
    const R = RAYONS.cadre;
    piece(a, a + s, z0, z1, T, M, O, R, true, false); piece(b - s, b, z0, z1, T, M, O, R, true, false);
    piece(a + s, b - s, z1 - s, z1, T, M, O, R, true, true); piece(a + s, b - s, z0, z0 + s, T, M, O, R, true, true);
  };
  const facade = (a: number, b: number, z0: number, z1: number) => {
    if (e.vitree) {
      const s = style === "shakerMince" ? 1.25 : style === "plat" || style === "rainure" ? 1.75 : 2.5;
      cadre(a, b, z0, z1, s);
      piece(a + s, b - s, z0 + s, z1 - s, 0.2, ctx.materiau("verrePorte", e.zone), O + 0.1, 0, false);
      // l'intérieur (tablettes du caisson creux) se voit derrière la vitre : le moteur creuse les vitrines (QA 2026-12-05)
      return;
    }
    if (style === "plat") { piece(a, b, z0, z1, T, M, O, 0.06); return; }
    if (style === "rainure") {
      // dos plein de 0,5 po + côtes de 0,25 po : la face reste à 0,75 po comme les autres styles
      piece(a, b, z0, z1, 0.5, M, O, 0.06);
      const du = b - a - 0.5, dz = z1 - z0 - 0.5;
      if (du > 1 && dz > 1) poser(plaqueCannelee(du, dz, 0.25, axe), a + 0.25, b - 0.25, z0 + 0.25, z1 - 0.25, 0.25, M, O + 0.5, true);
      return;
    }
    cadre(a, b, z0, z1, S);
    if (style === "traditionnel") {
      // champ en retrait, panneau surélevé à biseau, moulure intérieure contre le cadre
      piece(a + S, b - S, z0 + S, z1 - S, 0.25, M, O, RAYONS.panneau);
      const m = 1.1;
      if (b - a - 2 * (S + m) > 1 && z1 - z0 - 2 * (S + m) > 1) piece(a + S + m, b - S - m, z0 + S + m, z1 - S - m, 0.62, M, O, 0.3);
      // moulure : posée sur le champ, dépasse la face du cadre de 0,15 po
      const k = 0.4, R = 0.18, pm = T - 0.1, om = O + 0.25;
      piece(a + S, b - S, z1 - S - k, z1 - S, pm, M, om, R); piece(a + S, b - S, z0 + S, z0 + S + k, pm, M, om, R);
      piece(a + S, a + S + k, z0 + S + k, z1 - S - k, pm, M, om, R); piece(b - S - k, b - S, z0 + S + k, z1 - S - k, pm, M, om, R);
      return;
    }
    piece(a + S, b - S, z0 + S, z1 - S, 0.25, M, O, RAYONS.panneau);
  };
  /** `cote` : poignée du côté « a » (début de la face) ; toujours à l'opposé de la charnière. */
  const porte = (a: number, b: number, z0: number, z1: number, genre: "tiroir" | "bas" | "haut" | "colonne", cote: boolean) => {
    // façade de tiroir : fil horizontal (sauf les montants du cadre)
    filHorizontal = genre === "tiroir";
    facade(a, b, z0, z1);
    filHorizontal = false;
    const hd = 0.5, off = T + 0.6 + O;
    if (forme === "encastree") {
      // prise encastrée (profil en J) : une lèvre de la MÊME couleur que la façade le long du bord, qui ne fait qu'une
      // ombre légère ; aucune quincaillerie, aucune barre sombre
      const lip = (u0: number, u1: number, za: number, zb: number) => {
        piece(u0, u1, za, zb, 0.2, M, O + T, 0.08);
        if (derniere) (derniere as THREE.Mesh).userData.poignee = true;
      };
      if (genre === "tiroir" || genre === "bas") lip(a + 0.1, b - 0.1, z1 - 0.7, z1 - 0.05);
      else if (genre === "haut") lip(a + 0.1, b - 0.1, z0 + 0.05, z0 + 0.7);
      else { const u = cote ? a + 0.05 : b - 0.7; lip(u, u + 0.65, Math.min(30, z1 - 20), Math.min(46, z1 - 4)); }
      return;
    }
    if (forme === "bouton") {
      const k = 1.1;
      let u: number, zc: number;
      if (genre === "tiroir") { u = (a + b) / 2; zc = z1 - z0 <= 12 ? (z0 + z1) / 2 : z1 - 2.6; }
      else if (genre === "bas") { u = cote ? a + 2.6 : b - 2.6; zc = z1 - 2.6; }
      else if (genre === "haut") { u = cote ? a + 2.6 : b - 2.6; zc = z0 + 2.6; }
      else { u = cote ? a + 2.6 : b - 2.6; zc = Math.min(36, z1 - 14); }
      piece(u - k / 2, u + k / 2, zc - k / 2, zc + k / 2, k * 0.8, H, T + O, 0.42);
      return;
    }
    if (genre === "bas" && ctx.barreLongue) {
      // façade d'électroménager : barre presque pleine largeur, ronde, en haut de la porte
      piece(a + 2, b - 2, z1 - 2.6, z1 - 1.8, 0.8, H, off, 0.38);
      for (const u of [a + 2.6, b - 3.2]) piece(u, u + 0.6, z1 - 2.5, z1 - 1.9, 1.4, H, T + O, 0.2);
    } else if (genre === "tiroir" || genre === "bas") {
      // tiroir haut de plus de 12 po (poubelle, casseroles, range-épices) : poignée en haut, comme une porte du bas
      const zc = genre === "tiroir" && z1 - z0 <= 12 ? (z0 + z1) / 2 : z1 - 3;
      piece((a + b) / 2 - 3, (a + b) / 2 + 3, zc - hd / 2, zc + hd / 2, hd, H, off, RAYONS.poignee);
    } else {
      const u = cote ? a + 1.6 : b - 2.1;
      const zA = genre === "haut" ? z0 + 2.5 : Math.min(34, z1 - 14);
      piece(u, u + hd, zA, zA + (genre === "haut" ? 6 : 12), hd, H, off, RAYONS.poignee);
    }
  };
  // Fond sombre : ce qu'on voit dans les joints (la caisse est 0,01 po derrière). Un morceau par façade (même union
  // que l'ancien fond d'un seul tenant), caché quand sa façade s'ouvre.
  const N = ctx.materiau("noir", e.zone);
  const sortie: FacadeConstruite[] = [];
  const empilee = facadeEmpilee(e);
  for (const o of facadesDe(e, ctx.cle ?? e.module ?? "_")) {
    const ua = Math.max(start, o.a - J), ub = Math.min(start + len, o.b + J);
    // tiroir du bas d'un aménagement (poubelle, casseroles) : son fond s'arrête sous le tiroir du haut
    let za = o.genre === "tiroir" ? o.z0 - J : bas, zb = o.genre === "tiroir" ? (o.z0 <= bas + 0.01 && o.z1 < top - 0.01 ? o.z1 + J : top) : o.z1 === top ? top : o.z1 + J;
    // banc de tiroirs : chaque fond couvre son tiroir et la moitié des joints voisins
    if (empilee) { za = Math.max(bas, o.z0 - J); zb = Math.min(top, o.z1 + J); }
    parent = ctx.groupe; ouvrant = o.id; derniere = null;
    piece(ua, ub, za, zb, 0.04, N, 0.01, 0, false);
    const fond: THREE.Mesh | null = derniere;
    const g = new THREE.Group();
    g.userData = { ouvrant: o.id };
    if (o.genre !== "tiroir") {
      // charnière (porte) ou axe du bas (lave-vaisselle) ; les pièces sont posées relativement : fermé, rien ne bouge
      const [px, py, pz] = pivotOuvrant(e, o, AVANCE_FACADES);
      g.position.set(px, py, pz);
    }
    ctx.groupe.add(g);
    parent = g;
    if (e.k === "lv") porte(o.a, o.b, o.z0, o.z1, "bas", false);
    else porte(o.a, o.b, o.z0, o.z1, o.facade, o.charniere === "b");
    parent = ctx.groupe; ouvrant = undefined;
    sortie.push({ o, groupe: g, fond });
  }
  return sortie;
}
