/**
 * Moulures choisies par le client (M1 à M7 du plan du lot 3) : couronne, cache-lumière, plinthes, cadrages, corbeaux,
 * cantonnière, panneaux de fin et pilastres. Module PUR : scène + choix → tracés (profils extrudés le long d'un chemin)
 * et pièces (corbeaux, panneaux, pilastres, cantonnière) dessinés par rendu/moulures3d.ts, quantités du métré, textes
 * (récapitulatif, planche, devis), règles du plan et options sans objet.
 *
 * Tout part des boîtes du build (ce que la 3D dessine) :
 *  - « rangées » d'armoires : boîtes d'armoires de même face, même avant, même dessus et même dessous, bout à bout ;
 *    un bout est « exposé » si rien (mur, armoire, électro) ne le touche ; la couronne et le cache-lumière font le
 *    devant et les bouts exposés (retour jusqu'au mur), coins en onglet ;
 *  - plinthes : le long des murs (coupées aux portes et passages, et au cadrage), enchaînées d'un mur au suivant quand
 *    ils se touchent (coins en onglet) ; cadrages : montants et tête de chaque ouverture (sauf passage pleine hauteur) ;
 *  - corbeaux : sous le porte-à-faux de l'îlot ou de la péninsule (10 po et plus), environ un par 36 po ;
 *  - cantonnière : entre les deux armoires du haut qui encadrent la fenêtre au-dessus de l'évier.
 *
 * Convention des tracés : `chemin` en coordonnées du plan [x, y, z] ; le profil (a, b) est posé à a·A + b·B, avec
 * B = `epaisseur` (vers le haut pour un tracé horizontal, la normale du mur pour un cadrage) et A = B × D (D = sens du
 * chemin), qui pointe vers l'EXTÉRIEUR (devant des armoires, pièce, loin de l'ouverture).
 *
 * Défauts = rendu d'avant : aucun tracé ni pièce ; les plinthes et cadrages « d'origine » restent les boîtes de la
 * coquille (scene/moulures-liste.ts : ajusterBoitesMoulures).
 */

import { construireBoites, geometrieMur, modulesActifs, mursActifs, type Boite, type ModuleActif } from "../build";
import { coinsBoite, pointLocal, repereLibre } from "../build/repere";
import { completerChoix, type Choix, type ConfigScene, type Face, type Materiau, type Module, type Point } from "./schema";
import { STYLES, type CleStyle } from "./styles";
import { roleCouleurZone, styleArmoiresDe, type ZoneArmoires } from "./armoires";
import {
  CLES_MOULURES, DIM_PLINTHES, ESPACE_MAX_PLAFOND, HAUTEUR_COURONNE, LARGEUR_CADRAGE, materiauCouleur, PORTE_A_FAUX_MIN_CORBEAUX, type CleMoulure,
} from "./moulures-liste";
import type { Regle } from "./regles";
import type { LigneMetre, Metre } from "../metre";

export type V3 = [number, number, number];

export type GenreTrace = "couronne" | "cacheLumiere" | "plinthe" | "cadrage";
export interface TraceMoulure {
  genre: GenreTrace;
  /** Valeur du style (« etagee », « colonial5 »…). */
  style: string;
  chemin: V3[];
  /** Direction du « b » du profil (haut, ou normale du mur pour un cadrage). */
  epaisseur: V3;
  /** Couronne « jusqu'au plafond » : hauteur totale (bande de remplissage + couronne). */
  hauteur?: number;
  materiau: Materiau;
  /** Mur de chaque segment du chemin (plinthes, cadrages : cachés avec leur mur). */
  murs?: (string | undefined)[];
  longueur: number;
}

export type GenrePiece = "corbeau" | "pilastre" | "panneauFin" | "cantonniere";
export interface PieceMoulure {
  genre: GenrePiece;
  style: string;
  /** Origine dans le plan : pied de la pièce, contre son support. */
  o: Point;
  /** Le long de la pièce (largeur) et vers l'extérieur (saillie), dans le plan. */
  u: Point;
  n: Point;
  z0: number;
  z1: number;
  largeur: number;
  /** Saillie (corbeau : longueur sous le comptoir ; cantonnière : profondeur jusqu'au devant des armoires). */
  saillie: number;
  materiau: Materiau;
  /** Panneau de fin posé sur un panneau d'îlot existant : seulement le cadre shaker. */
  surPanneau?: boolean;
  /** Panneau de fin d'une armoire du bas : cadre au-dessus du coup-de-pied. */
  bas?: boolean;
  /** Panneau de fin posé sur un palier entre deux armoires du haut (panneauxPaliers). */
  palier?: boolean;
}

export interface Moulures { traces: TraceMoulure[]; pieces: PieceMoulure[] }

// ------------------------------------------------------------------ outils

const offert = (scene: ConfigScene, k: CleStyle) => !!scene.styles?.[k];
/** Valeur d'un style de moulure : choisie si le style est offert, sinon son défaut (= rendu d'avant). */
export function valeurMoulure(scene: ConfigScene, choix: Partial<Choix> | null | undefined, k: CleMoulure): string {
  if (!offert(scene, k)) return STYLES[k].defaut;
  const v = choix?.styles?.[k] ?? scene.styles![k]!.defaut;
  return STYLES[k].valeurs.some((x) => x.cle === v) ? v : STYLES[k].defaut;
}
/** La scène offre au moins un style de moulure. */
export const moulureOfferte = (scene: ConfigScene) => CLES_MOULURES.some((k) => offert(scene, k));

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const longueur = (c: V3[]) => c.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1], p[2] - c[i - 1][2]) : 0), 0);
const v3 = (p: Point, z: number): V3 => [p[0], p[1], z];
const HAUT: V3 = [0, 0, 1];

// ------------------------------------------------------------------ rangées d'armoires

type GenreRangee = "haut" | "colonne" | "bas";
export interface Rangee {
  genre: GenreRangee;
  zone: ZoneArmoires;
  o: Point; u: Point; n: Point;
  L: number; D: number;
  z0: number; z1: number;
  /** Bout exposé sur toute la hauteur (panneaux de fin). */
  gauche: boolean; droite: boolean;
  /** Bout exposé près du dessus (couronne) et près du dessous (cache-lumière). */
  gaucheHaut: boolean; droiteHaut: boolean; gaucheBas: boolean; droiteBas: boolean;
  boites: Boite[];
}

const ARMOIRE_BAS = (b: Boite) => b.k === "caisson" && !b.ilot && b.h >= 20 && b.z <= 1;
function genreRangee(b: Boite): GenreRangee | null {
  if (!b.face || b.rot) return null;
  if (b.k === "haut") return "haut";
  if (b.k === "colonne") return b.h >= 60 ? "colonne" : null;
  return ARMOIRE_BAS(b) ? "bas" : null;
}

/** Boîte qui « ferme » le bout d'une rangée (rien à finir de ce côté). */
const bloquante = (b: Boite) => !b.sousPlancher && b.k !== "dalle" && b.k !== "comptoir" && !b.lampe && b.m !== "dosseret" && b.m !== "moulures" && b.k !== "fenetre" && b.h > 2;

function occupe(boites: Boite[], exclues: Set<Boite>, p: Point, z: number): boolean {
  for (const b of boites) {
    if (exclues.has(b) || !bloquante(b) || z < b.z - 0.01 || z > b.z + b.h + 0.01) continue;
    const cs = b.rot ? coinsBoite(b) : null;
    const x0 = cs ? Math.min(...cs.map((c) => c[0])) : b.x, x1 = cs ? Math.max(...cs.map((c) => c[0])) : b.x + b.w;
    const y0 = cs ? Math.min(...cs.map((c) => c[1])) : b.y, y1 = cs ? Math.max(...cs.map((c) => c[1])) : b.y + b.d;
    if (p[0] >= x0 - 0.01 && p[0] <= x1 + 0.01 && p[1] >= y0 - 0.01 && p[1] <= y1 + 0.01) return true;
  }
  return false;
}

/** Rangées d'armoires (haut, colonnes, bas) avec leurs bouts exposés. */
export function rangees(boites: Boite[]): Rangee[] {
  const groupes = new Map<string, { genre: GenreRangee; face: Face; u: Point; n: Point; back: number; D: number; z0: number; z1: number; items: { s0: number; s1: number; b: Boite }[]; ilot: boolean }>();
  for (const b of boites) {
    const g = genreRangee(b);
    if (!g) continue;
    const r = repereLibre(b.x, b.y, b.w, b.d, b.face!);
    const s0 = dot(r.o, r.u), back = dot(r.o, r.n);
    const k = [g === "bas" ? "bas" : "haut", b.face, Math.round(back * 2), Math.round(r.D * 2), Math.round(b.z * 2), Math.round((b.z + b.h) * 2)].join("|");
    const gr = groupes.get(k) ?? { genre: g, face: b.face!, u: r.u, n: r.n, back, D: r.D, z0: b.z, z1: b.z + b.h, items: [], ilot: !!b.ilot };
    gr.items.push({ s0, s1: s0 + r.L, b });
    groupes.set(k, gr);
  }
  const out: Rangee[] = [];
  for (const gr of groupes.values()) {
    gr.items.sort((a, c) => a.s0 - c.s0);
    let cur: { s0: number; s1: number; bs: Boite[] } | null = null;
    const fermer = () => {
      if (!cur) return;
      const o: Point = [gr.u[0] * cur.s0 + gr.n[0] * gr.back, gr.u[1] * cur.s0 + gr.n[1] * gr.back];
      const L = cur.s1 - cur.s0;
      const r = { o, u: gr.u, n: gr.n };
      const exclues = new Set(cur.bs);
      const zt = gr.genre === "bas" ? gr.z0 + (gr.z1 - gr.z0) / 2 : gr.z1 - 2;
      const zb = gr.z0 + 2;
      const libreA = (s: number, z: number) => !occupe(boites, exclues, pointLocal(r, s, gr.D / 2), z);
      const zone: ZoneArmoires = gr.genre === "bas" ? "bas" : "haut";
      const gH = libreA(-1.5, zt), dH = libreA(L + 1.5, zt), gB = libreA(-1.5, zb), dB = libreA(L + 1.5, zb);
      out.push({ genre: gr.genre, zone, o, u: gr.u, n: gr.n, L, D: gr.D, z0: gr.z0, z1: gr.z1, gauche: gH && gB, droite: dH && dB, gaucheHaut: gH, droiteHaut: dH, gaucheBas: gB, droiteBas: dB, boites: cur.bs });
      cur = null;
    };
    for (const it of gr.items) {
      if (cur && it.s0 <= cur.s1 + 0.6) { cur.s1 = Math.max(cur.s1, it.s1); cur.bs.push(it.b); continue; }
      fermer();
      cur = { s0: it.s0, s1: it.s1, bs: [it.b] };
    }
    fermer();
  }
  return out;
}

/** Chemin du devant d'une rangée (plan), avec retour au mur des bouts exposés ; A = extérieur. */
function cheminDevant(r: Rangee, z: number, ou: "haut" | "bas"): V3[] {
  const g = ou === "haut" ? r.gaucheHaut : r.gaucheBas, d = ou === "haut" ? r.droiteHaut : r.droiteBas;
  const loc: [number, number][] = [];
  if (g) loc.push([0, 0]);
  loc.push([0, r.D], [r.L, r.D]);
  if (d) loc.push([r.L, 0]);
  const pts = loc.map(([s, t]) => v3(pointLocal(r, s, t), z));
  // A = haut × D = rot90(D) doit sortir de la rangée : vrai si n = rot90(u), sinon on renverse le chemin
  const direct = r.u[0] * r.n[1] - r.u[1] * r.n[0] > 0;
  return direct ? pts : pts.reverse();
}

// ------------------------------------------------------------------ plan : ce qui est possible

export interface AnalysePlan {
  /** Espace au-dessus de chaque rangée du haut ou de colonnes (po). */
  espaces: number[];
  hauts: Rangee[];
  /** Rangées du haut dont le dessous est au-dessus du comptoir (cache-lumière). */
  sousHauts: Rangee[];
  /** Îlots et péninsules : porte-à-faux (0 si double face). */
  ilots: { m: Extract<Module, { type: "ilot" | "peninsule" }>; debord: number }[];
  cantonnieres: PieceMoulure[];
  boites: Boite[];
  actifs: ModuleActif[];
}

export function analysePlan(scene: ConfigScene, choix: Choix, boites?: Boite[], actifs?: ModuleActif[]): AnalysePlan {
  const bs = boites ?? construireBoites(scene, choix);
  const act = actifs ?? modulesActifs(scene, choix);
  const rs = rangees(bs);
  const hauts = rs.filter((r) => r.genre !== "bas" && r.z1 > 60);
  const ilots = act.map((a) => a.module).filter((m): m is Extract<Module, { type: "ilot" | "peninsule" }> => m.type === "ilot" || m.type === "peninsule")
    .map((m) => ({ m, debord: m.type === "ilot" && m.doubleFace ? 0 : m.debord ?? 17 }));
  return {
    espaces: hauts.map((r) => scene.plafond - r.z1), hauts,
    sousHauts: rs.filter((r) => r.genre === "haut" && r.z0 >= 45),
    ilots, cantonnieres: cantonnieresPossibles(scene, choix, bs, act, "droite", "blanc"), boites: bs, actifs: act,
  };
}

/** Cantonnières possibles : fenêtre au-dessus d'un évier, entre deux armoires du haut collées au mur. */
function cantonnieresPossibles(scene: ConfigScene, choix: Choix, boites: Boite[], actifs: ModuleActif[], style: string, materiau: Materiau): PieceMoulure[] {
  const out: PieceMoulure[] = [];
  const murs = new Map(mursActifs(scene, choix).map(({ mur }) => [mur.id, mur]));
  for (const { module: m } of actifs) {
    if (m.type !== "evier" || !("mur" in m) || typeof m.mur !== "string") continue;
    const mur = murs.get(m.mur);
    if (!mur) continue;
    const g = geometrieMur(mur);
    const sc = (m.de + m.a) / 2;
    const f = (mur.ouvertures ?? []).find((o) => o.type === "fenetre" && o.debut <= sc && o.debut + o.largeur >= sc);
    if (!f) continue;
    const proj = boites.filter((b) => b.k === "haut" && !b.rot).map((b) => {
      const cs = coinsBoite(b);
      const ss = cs.map((p) => (p[0] - mur.de[0]) * g.u[0] + (p[1] - mur.de[1]) * g.u[1]);
      const ts = cs.map((p) => (p[0] - mur.de[0]) * g.n[0] + (p[1] - mur.de[1]) * g.n[1]);
      return { s0: Math.min(...ss), s1: Math.max(...ss), t0: Math.min(...ts), t1: Math.max(...ts), z1: b.z + b.h };
    }).filter((p) => p.t0 >= -0.5 && p.t0 <= 1.5);
    const g0 = proj.filter((p) => p.s1 <= f.debut + 1).sort((a, b) => b.s1 - a.s1)[0];
    const d0 = proj.filter((p) => p.s0 >= f.debut + f.largeur - 1).sort((a, b) => a.s0 - b.s0)[0];
    if (!g0 || !d0 || d0.s0 - g0.s1 > 84 || d0.s0 - g0.s1 < 12) continue;
    const z1 = Math.min(g0.z1, d0.z1, scene.plafond);
    const h = style === "arquee" ? 7 : 5;
    out.push({
      genre: "cantonniere", style, o: [mur.de[0] + g.u[0] * g0.s1, mur.de[1] + g.u[1] * g0.s1], u: g.u, n: g.n,
      z0: z1 - h, z1, largeur: d0.s0 - g0.s1, saillie: Math.min(g0.t1, d0.t1), materiau,
    });
  }
  return out;
}

// ------------------------------------------------------------------ calcul

/** Tracés et pièces de moulures pour ces choix (vides si rien n'est choisi). */
export function calculerMoulures(scene: ConfigScene, choixPartiel?: Partial<Choix> | null, boites?: Boite[]): Moulures {
  const traces: TraceMoulure[] = [], pieces: PieceMoulure[] = [];
  // paliers entre armoires du haut : panneau de fin automatique, même sans moulures offertes
  if (!moulureOfferte(scene)) return { traces, pieces: panneauxPaliers(scene, completerChoix(scene, choixPartiel), boites) };
  const choix = completerChoix(scene, choixPartiel);
  const v = (k: CleMoulure) => valeurMoulure(scene, choix, k);
  const couleur = v("couleurMoulures"), couleurP = v("couleurPlinthes");
  const matZone = (z: ZoneArmoires) => materiauCouleur(couleur, roleCouleurZone(scene, z));
  const P = scene.plafond;
  const plan = analysePlan(scene, choix, boites);

  // M1 couronne
  const cou = v("couronne");
  if (cou !== "aucune") {
    for (const r of plan.hauts) {
      const espace = P - r.z1;
      if (espace < 0.75) continue;
      let style = cou;
      if (style === "plafond" && espace >= ESPACE_MAX_PLAFOND) style = "etagee";
      const hc = HAUTEUR_COURONNE[style];
      if (style !== "plafond" && espace < hc - 0.01) continue;
      const chemin = cheminDevant(r, r.z1, "haut");
      traces.push({ genre: "couronne", style, chemin, epaisseur: HAUT, hauteur: style === "plafond" ? espace : hc, materiau: matZone("haut"), longueur: longueur(chemin) });
    }
  }
  // M2 cache-lumière
  const cache = v("cacheLumiere");
  if (cache !== "aucun") {
    for (const r of plan.sousHauts) {
      const chemin = cheminDevant(r, r.z0, "bas");
      traces.push({ genre: "cacheLumiere", style: cache, chemin, epaisseur: HAUT, materiau: matZone("haut"), longueur: longueur(chemin) });
    }
  }
  // M3 / M4 plinthes et cadrages (profils) : seulement hors « origine » (sinon les boîtes de la coquille)
  const pli = v("plinthes"), cad = v("cadrages");
  const matP = materiauCouleur(couleurP, "moulures");
  if (pli !== "origine" || cad !== "origine") {
    const W = LARGEUR_CADRAGE[cad] ?? 2.5;
    const H = DIM_PLINTHES[pli]?.h ?? 4.5;
    // segments de plinthe par mur, puis chaînes d'un mur au suivant
    const segs: { id: string; de: Point; a: Point; u: Point; L: number; s0: number; s1: number }[] = [];
    for (const { mur } of mursActifs(scene, choix)) {
      if (mur.moulures === false || (mur.z0 ?? 0) < -1) continue;
      let g;
      try { g = geometrieMur(mur); } catch { continue; }
      const z1 = mur.z1 ?? P;
      const ouv = mur.ouvertures ?? [];
      if (cad !== "origine" && cad !== "sans") {
        for (const o of ouv) {
          const zb = o.allege ?? 0, haut = zb + o.hauteur;
          if (haut + W > z1 - 0.5 && zb < 1) continue; // passage pleine hauteur : pas de cadrage
          const p = (s: number, z: number): V3 => [mur.de[0] + g.u[0] * s, mur.de[1] + g.u[1] * s, z];
          // montant de droite (monte), tête (vers la gauche), montant de gauche (descend) : A sort de l'ouverture
          const a0 = o.debut, a1 = o.debut + o.largeur;
          const chemin: V3[] = haut + W <= z1 ? [p(a1, zb), p(a1, haut), p(a0, haut), p(a0, zb)] : [p(a1, zb), p(a1, z1)];
          traces.push({ genre: "cadrage", style: cad, chemin, epaisseur: [g.n[0], g.n[1], 0], materiau: matP, murs: chemin.slice(1).map(() => mur.id), longueur: longueur(chemin) });
          if (haut + W > z1) {
            const c2: V3[] = [p(a0, z1), p(a0, zb)];
            traces.push({ genre: "cadrage", style: cad, chemin: c2, epaisseur: [g.n[0], g.n[1], 0], materiau: matP, murs: [mur.id], longueur: longueur(c2) });
          }
        }
      }
      if (pli === "origine") continue;
      const coupes = ouv.filter((o) => (o.allege ?? 0) < H).map((o) => {
        const zb = o.allege ?? 0, avecCadre = cad !== "sans" && !(zb + o.hauteur + W > z1 - 0.5 && zb < 1);
        const w = avecCadre ? (cad === "origine" ? 2.5 : W) : 0;
        return [o.debut - w, o.debut + o.largeur + w] as [number, number];
      }).sort((a, b) => a[0] - b[0]);
      let s = 0;
      for (const [c0, c1] of coupes) {
        if (c0 > s + 0.5) segs.push({ id: mur.id, de: mur.de, a: mur.a, u: g.u, L: g.L, s0: s, s1: Math.min(c0, g.L) });
        s = Math.max(s, c1);
      }
      if (s < g.L - 0.5) segs.push({ id: mur.id, de: mur.de, a: mur.a, u: g.u, L: g.L, s0: Math.max(0, s), s1: g.L });
    }
    if (pli !== "origine") {
      const pt = (sg: (typeof segs)[number], s: number): V3 => [sg.de[0] + sg.u[0] * s, sg.de[1] + sg.u[1] * s, 0];
      const proche = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.6;
      const utilise = new Set<number>();
      const suivant = (i: number) => {
        const sg = segs[i];
        if (sg.s1 < sg.L - 0.01) return -1;
        return segs.findIndex((x, j) => j !== i && !utilise.has(j) && x.s0 < 0.01 && x.id !== sg.id && proche(x.de, sg.a));
      };
      const precedent = (i: number) => segs.findIndex((x, j) => j !== i && x.s1 >= x.L - 0.01 && segs[i].s0 < 0.01 && proche(segs[i].de, x.a));
      // départs : segments sans précédent (ou boucles : n'importe lequel)
      const ordre = [...segs.keys()].sort((a, b) => (precedent(a) < 0 ? 0 : 1) - (precedent(b) < 0 ? 0 : 1));
      for (const i0 of ordre) {
        if (utilise.has(i0)) continue;
        const chaine = [i0];
        utilise.add(i0);
        for (let j = suivant(i0); j >= 0 && !utilise.has(j); j = suivant(j)) { chaine.push(j); utilise.add(j); }
        const chemin: V3[] = [pt(segs[chaine[0]], segs[chaine[0]].s0)];
        const murs: string[] = [];
        for (const j of chaine) { chemin.push(pt(segs[j], segs[j].s1)); murs.push(segs[j].id); }
        traces.push({ genre: "plinthe", style: pli, chemin, epaisseur: HAUT, materiau: matP, murs, longueur: longueur(chemin) });
      }
    }
  }
  // M5 corbeaux, M7 pilastres (îlot, péninsule)
  const cor = v("corbeaux"), pil = v("pilastres");
  for (const { m, debord } of plan.ilots) {
    const r = repereLibre(m.x, m.y, m.w, m.d, m.face ?? "y+");
    const h = m.hauteur ?? 34.5;
    const panneaux = m.type === "peninsule" ? m.panneaux !== false : m.panneaux !== false && !m.doubleFace;
    const mat = matZone("ilot");
    if (cor !== "aucun" && debord >= PORTE_A_FAUX_MIN_CORBEAUX) {
      const tDos = panneaux ? -1 : 0;
      const saillie = Math.min(debord + tDos - 1.5, 12);
      const n = Math.max(1, Math.floor(r.L / 36));
      const largeur = cor === "equerres" ? 1.5 : 3;
      const H = Math.min(cor === "volutes" ? 13 : 12, h - 8);
      const dehors: Point = [-r.n[0], -r.n[1]];
      for (let i = 0; i < n; i++) {
        const s = (r.L * (i + 1)) / (n + 1);
        pieces.push({ genre: "corbeau", style: cor, o: pointLocal(r, s - largeur / 2, tDos), u: r.u, n: dehors, z0: h - H, z1: h, largeur, saillie, materiau: cor === "equerres" ? "noir" : mat });
      }
    }
    if (pil === "oui") {
      const sFace = panneaux ? [-3, r.L + 3] : [0, r.L];
      const tAvant = r.D, tArriere = panneaux ? -debord : m.type === "ilot" && m.doubleFace ? -m.doubleFace : 0;
      for (const [k, s] of sFace.entries()) {
        const dehors: Point = k === 0 ? [-r.u[0], -r.u[1]] : r.u;
        for (const t of [tArriere + 0.25, tAvant - 3.75]) {
          pieces.push({ genre: "pilastre", style: "oui", o: pointLocal(r, s, t), u: r.n, n: dehors, z0: 0, z1: h, largeur: 3.5, saillie: 0.75, materiau: mat });
        }
      }
    }
  }
  // M7 panneaux de fin
  const pan = v("panneauxFin");
  if (pan !== "aucun") {
    for (const r of rangees(plan.boites)) {
      const mat = materiauCouleur("armoires", roleCouleurZone(scene, r.zone));
      for (const [cote, s] of [[r.gauche, 0], [r.droite, r.L]] as const) {
        if (!cote) continue;
        const dehors: Point = s === 0 ? [-r.u[0], -r.u[1]] : r.u;
        pieces.push({ genre: "panneauFin", style: pan, o: pointLocal(r, s, 0), u: r.n, n: dehors, z0: r.z0, z1: r.z1, largeur: r.D + 0.75, saillie: 0.75, materiau: mat, bas: r.genre === "bas" });
      }
    }
    for (const { m, debord } of plan.ilots) {
      const r = repereLibre(m.x, m.y, m.w, m.d, m.face ?? "y+");
      const h = m.hauteur ?? 34.5;
      const panneaux = m.panneaux !== false && !(m.type === "ilot" && m.doubleFace);
      const df = m.type === "ilot" ? m.doubleFace ?? 0 : 0;
      const mat = materiauCouleur("armoires", roleCouleurZone(scene, "ilot"));
      const t0 = panneaux ? -debord : -df;
      for (const [k, s] of [[0, panneaux ? -3 : 0], [1, panneaux ? r.L + 3 : r.L]] as const) {
        if (panneaux && pan !== "shaker") continue; // panneau plat : celui de l'îlot suffit
        const dehors: Point = k === 0 ? [-r.u[0], -r.u[1]] : r.u;
        pieces.push({ genre: "panneauFin", style: pan, o: pointLocal(r, s, t0), u: r.n, n: dehors, z0: 0, z1: h, largeur: r.D - t0, saillie: 0.75, materiau: mat, surPanneau: panneaux, bas: true });
      }
    }
  }
  // paliers entre armoires du haut (style des panneaux de fin offert ; « aucun » = pas de panneau)
  pieces.push(...panneauxPaliers(scene, choix, plan.boites));
  // M6 cantonnière
  const can = v("cantonniere");
  if (can !== "aucune") pieces.push(...cantonnieresPossibles(scene, choix, plan.boites, plan.actifs, can, matZone("haut")));
  // les pièces gardent leur orientation : u, n unitaires
  for (const p of pieces) { p.u = norm(p.u); p.n = norm(p.n); }
  return { traces, pieces };
}

const norm = (p: Point): Point => { const l = Math.hypot(p[0], p[1]) || 1; return [p[0] / l, p[1] / l]; };

// ------------------------------------------------------------------ quantités et textes

export interface QuantitesMoulures {
  /** Pi lin. (po ici) par genre de tracé. */
  couronne: number; remplissage: number; cacheLumiere: number; cantonniere: number;
  corbeaux: number; pilastres: number; panneauxFin: number;
}

/** Quantités (po pour les longueurs, unités pour les pièces) des moulures d'armoires. Plinthes et cadrages : metre.ts. */
export function quantitesMoulures(m: Moulures): QuantitesMoulures {
  const q: QuantitesMoulures = { couronne: 0, remplissage: 0, cacheLumiere: 0, cantonniere: 0, corbeaux: 0, pilastres: 0, panneauxFin: 0 };
  for (const t of m.traces) {
    if (t.genre === "couronne") { q.couronne += t.longueur; if (t.style === "plafond") q.remplissage += t.longueur; }
    if (t.genre === "cacheLumiere") q.cacheLumiere += t.longueur;
  }
  for (const p of m.pieces) {
    if (p.genre === "corbeau") q.corbeaux++;
    if (p.genre === "pilastre") q.pilastres++;
    if (p.genre === "panneauFin") q.panneauxFin++;
    if (p.genre === "cantonniere") q.cantonniere += p.largeur;
  }
  return q;
}

type LigneBrute = Omit<LigneMetre, "quantiteCommande" | "perte">;
const fr = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 1 });

/**
 * Lignes du métré des moulures (metre.ts), seulement si la scène offre un style de moulure (sinon null : la ligne
 * « Moulures (plinthes et cadrages) » d'avant). Pi lin. par type, perte « moulures » ; pièces à l'unité.
 * `base` : longueurs (po) des plinthes et cadrages calculées par le métré ; `finiMoulures` : fini du rôle « moulures ».
 */
export function lignesMoulures(scene: ConfigScene, choix: Choix, boites: Boite[], base: { plinthes: number; cadrages: number }, finiMoulures: { cle: string; nom: string; details: string[] } | null): { lignes: LigneBrute[]; hypotheses: string[] } | null {
  if (!moulureOfferte(scene)) return null;
  const v = (k: CleMoulure) => valeurMoulure(scene, choix, k);
  const m = calculerMoulures(scene, choix, boites);
  const q = quantitesMoulures(m);
  const lignes: LigneBrute[] = [];
  const couleur = (k: "couleurMoulures" | "couleurPlinthes") => min(nom(k, v(k)));
  const finiP = v("couleurPlinthes") === "origine" && finiMoulures ? { ...finiMoulures, details: [...finiMoulures.details] } : null;
  const lin = (cle: string, poste: string, po: number, style: string, note: string, fini: LigneBrute["fini"] = null, role: LigneBrute["role"] = null) => {
    if (po > 1) lignes.push({ cle: `moulures:${cle}`, poste, role, fini: fini ? { ...fini, details: [...fini.details, style] } : null, quantiteNette: po / 12, clePerte: "moulures", unite: "pi lin.", pourEstimation: true, note: [style, note].filter(Boolean).join(", ") });
  };
  const pli = v("plinthes"), cad = v("cadrages");
  lin("plinthes", "Plinthes", base.plinthes, pli === "origine" ? `plate ${DIM_PLINTHES.origine.h} po` : min(nom("plinthes", pli)), finiP ? "" : couleur("couleurPlinthes"), finiP, finiP ? "moulures" : null);
  if (cad !== "sans") lin("cadrages", "Cadrages des portes et fenêtres", base.cadrages, cad === "origine" ? "plats 2,5 po" : `${min(nom("cadrages", cad))} ${fr(LARGEUR_CADRAGE[cad])} po`, finiP ? "" : couleur("couleurPlinthes"), finiP, finiP ? "moulures" : null);
  const cou = v("couronne");
  if (q.couronne) lin("couronne", "Moulure couronne", q.couronne, min(nom("couronne", cou)), `${couleur("couleurMoulures")}${q.remplissage ? `, bande de remplissage ${fr(q.remplissage / 12)} pi lin.` : ""}`);
  if (q.cacheLumiere) lin("cacheLumiere", "Cache-lumière", q.cacheLumiere, min(nom("cacheLumiere", v("cacheLumiere"))), couleur("couleurMoulures"));
  if (q.cantonniere) lin("cantonniere", "Cantonnière", q.cantonniere, min(nom("cantonniere", v("cantonniere"))), couleur("couleurMoulures"));
  const un = (cle: string, poste: string, n: number, note: string) => { if (n) lignes.push({ cle: `moulures:${cle}`, poste, role: null, fini: null, quantiteNette: n, clePerte: null, unite: "un.", pourEstimation: true, note }); };
  const cor = v("corbeaux");
  un("corbeaux", "Corbeaux", q.corbeaux, `${min(nom("corbeaux", cor))}${cor === "equerres" ? "" : `, ${couleur("couleurMoulures")}`}`);
  un("pilastres", "Pilastres", q.pilastres, `aux bouts de l'îlot, ${couleur("couleurMoulures")}`);
  un("panneauxFin", "Panneaux de fin", q.panneauxFin, `${min(nom("panneauxFin", v("panneauxFin")))}, couleur des armoires`);
  const hypotheses = ["Moulures : plinthes coupées aux portes, aux passages et derrière les armoires ; couronne et cache-lumière sur le devant et les bouts exposés des armoires du haut (coins en onglet)."];
  if (cad === "sans") hypotheses.push("Cadrages : gypse retourné, aucun cadrage à commander.");
  return { lignes, hypotheses };
}

/**
 * Moulures au devis technique (devis-specialites.ts) depuis le métré : ébéniste (couronne, cache-lumière, cantonnière,
 * corbeaux, panneaux de fin, pilastres) et menuisier de finition (plinthes, cadrages). Aucune info du client.
 */
export function devisMoulures(metre: Metre): { ebeniste: string[]; menuisier: string[] } {
  const ebeniste: string[] = [], menuisier: string[] = [];
  const COURT: Record<string, string> = { plinthes: "Plinthes", cadrages: "Cadrages", couronne: "Moulure couronne", cacheLumiere: "Cache-lumière sous les armoires du haut", cantonniere: "Cantonnière au-dessus de l'évier", corbeaux: "Corbeaux", pilastres: "Pilastres", panneauxFin: "Panneaux de fin" };
  for (const l of metre.lignes) {
    if (!l.cle.startsWith("moulures:")) continue;
    const k = l.cle.slice(9);
    const fini = l.fini ? `${l.fini.nom} ; ` : "";
    const texte = l.unite === "un."
      ? `- ${COURT[k] ?? l.poste} : ${l.quantiteNette}${l.note ? `, ${l.note}` : ""}${k === "corbeaux" ? " ; sous le porte-à-faux de l'îlot, fixés au dos de l'îlot" : ""}.`
      : `- ${COURT[k] ?? l.poste} : ${l.note ?? ""} ; ${fini}${fr(l.quantiteNette)} pi lin. net, ${fr(l.quantiteCommande)} pi lin. à commander${l.perte ? ` (+ ${fr(l.perte)} % de perte)` : ""}${k === "couronne" || k === "cacheLumiere" ? ", coins en onglet" : ""}.`;
    (k === "plinthes" || k === "cadrages" ? menuisier : ebeniste).push(texte);
  }
  return { ebeniste, menuisier };
}

const nom = (k: CleMoulure, v: string) => STYLES[k].valeurs.find((x) => x.cle === v)?.nom ?? v;
const min = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Moulures choisies, en une phrase (planche, devis) : « couronne étagée (2 pièces), cache-lumière profilé, plinthes
 * coloniales 5 po, cadrages coloniaux, corbeaux à volutes ; couleur : assortie aux armoires ». Seulement les styles
 * offerts et différents d'« aucun » ; vide sinon.
 */
export function texteMoulures(scene: ConfigScene, choix: Partial<Choix> | null): string[] {
  if (!moulureOfferte(scene)) return [];
  const c = completerChoix(scene, choix);
  const v = (k: CleMoulure) => valeurMoulure(scene, c, k);
  const L: string[] = [];
  const ok = (k: CleMoulure, ...rien: string[]) => offert(scene, k) && !rien.includes(v(k));
  if (ok("couronne", "aucune")) L.push(`couronne ${min(nom("couronne", v("couronne")))}`);
  if (ok("cacheLumiere", "aucun")) L.push(`cache-lumière ${min(nom("cacheLumiere", v("cacheLumiere")))}`);
  if (ok("cantonniere", "aucune")) L.push(`cantonnière ${min(nom("cantonniere", v("cantonniere")))} au-dessus de l'évier`);
  if (ok("corbeaux", "aucun")) L.push(`corbeaux ${min(nom("corbeaux", v("corbeaux")))} sous l'îlot`.replace("corbeaux équerres", "équerres"));
  if (ok("panneauxFin", "aucun")) L.push(v("panneauxFin") === "shaker" ? "panneaux de fin shaker" : "panneaux de fin plats");
  if (ok("pilastres", "non")) L.push("pilastres aux bouts de l'îlot");
  if (L.length && offert(scene, "couleurMoulures")) L.push(`couleur ${min(nom("couleurMoulures", v("couleurMoulures")))}`);
  const P: string[] = [];
  if (ok("plinthes", "origine")) P.push(`plinthes ${min(nom("plinthes", v("plinthes")))}`);
  if (ok("cadrages", "origine")) P.push(`cadrages ${min(nom("cadrages", v("cadrages")))}`);
  if (P.length && ok("couleurPlinthes", "origine")) P.push(min(nom("couleurPlinthes", v("couleurPlinthes"))));
  return [L.join(", "), P.join(", ")].filter(Boolean);
}

// ------------------------------------------------------------------ client : options sans objet, section touchée

/** Option de moulure sans objet dans ce plan (cachée au client) : pas d'armoires du haut, pas d'îlot, pas d'évier sous fenêtre. */
export function moulureSansObjet(scene: ConfigScene, choix: Partial<Choix> | null, k: CleStyle): boolean {
  if (!(CLES_MOULURES as readonly string[]).includes(k)) return false;
  let a: AnalysePlan;
  try { a = analysePlan(scene, completerChoix(scene, choix)); } catch { return false; }
  switch (k) {
    case "couronne": return !a.hauts.length;
    case "cacheLumiere": return !a.sousHauts.length;
    case "corbeaux": return !a.ilots.some((i) => i.debord >= PORTE_A_FAUX_MIN_CORBEAUX);
    case "pilastres": return !a.ilots.length;
    case "cantonniere": return !a.cantonnieres.length;
    default: return false;
  }
}

/** Style de moulure d'un élément touché dans la 3D (module « moulures:<genre> »). */
export function styleDuModuleMoulure(module: string | undefined): CleMoulure | null {
  if (!module?.startsWith("moulures:")) return null;
  const g = module.slice(9);
  const k = ({ couronne: "couronne", cacheLumiere: "cacheLumiere", plinthe: "plinthes", cadrage: "cadrages", corbeau: "corbeaux", cantonniere: "cantonniere", panneauFin: "panneauxFin", pilastre: "pilastres" } as Record<string, CleMoulure>)[g];
  return k ?? null;
}

// ------------------------------------------------------------------ règles (scene/regles.ts)

type InterditBrut = { cible: "style"; cle: string; valeur?: string; raison: string; client?: string };

export const REGLES_MOULURES: readonly Regle[] = [
  {
    id: "moulures-plan",
    phraseClient: "Certaines moulures ne s'appliquent pas à ce plan.",
    genre: "faisabilite",
    titre: "Moulures selon le plan",
    description: `La couronne demande des armoires du haut avec assez d'espace au-dessus (3,5 po simple, 6 po étagée) ; le cache-lumière, des armoires du haut au-dessus du comptoir ; les corbeaux, un porte-à-faux d'îlot d'au moins ${PORTE_A_FAUX_MIN_CORBEAUX} po ; les pilastres, un îlot ; la cantonnière, une fenêtre au-dessus de l'évier entre deux armoires du haut.`,
    interdits: (c) => {
      if (!CLES_MOULURES.some((k) => offert(c.scene, k))) return [];
      let a: AnalysePlan;
      try { a = analysePlan(c.scene, c.choix, undefined, c.actifs); } catch { return []; }
      const out: InterditBrut[] = [];
      const tout = (k: CleMoulure, sauf: string, raison: string) => { for (const x of STYLES[k].valeurs) if (x.cle !== sauf) out.push({ cible: "style", cle: k, valeur: x.cle, raison }); };
      if (offert(c.scene, "couronne")) {
        if (!a.hauts.length) tout("couronne", "aucune", "Il n'y a pas d'armoires du haut dans ce plan.");
        else {
          const max = Math.max(...a.espaces);
          for (const st of ["simple", "etagee"] as const) {
            if (max < HAUTEUR_COURONNE[st] - 0.01) out.push({ cible: "style", cle: "couronne", valeur: st, raison: max < 0.75 ? "Les armoires du haut montent déjà jusqu'au plafond." : `Il reste ${Math.round(max * 10) / 10} po au-dessus des armoires du haut : il en faut ${HAUTEUR_COURONNE[st]} pour cette couronne.` });
          }
          if (max < 0.75) out.push({ cible: "style", cle: "couronne", valeur: "plafond", raison: "Les armoires du haut montent déjà jusqu'au plafond." });
        }
      }
      if (offert(c.scene, "cacheLumiere") && !a.sousHauts.length) tout("cacheLumiere", "aucun", "Il n'y a pas d'armoires du haut au-dessus du comptoir dans ce plan.");
      if (offert(c.scene, "corbeaux") && !a.ilots.some((i) => i.debord >= PORTE_A_FAUX_MIN_CORBEAUX)) {
        tout("corbeaux", "aucun", a.ilots.length ? `Le comptoir de l'îlot dépasse de moins de ${PORTE_A_FAUX_MIN_CORBEAUX} po : pas de corbeaux.` : "Il n'y a pas d'îlot dans ce plan.");
      }
      if (offert(c.scene, "pilastres") && !a.ilots.length) tout("pilastres", "non", "Il n'y a pas d'îlot dans ce plan.");
      if (offert(c.scene, "cantonniere") && !a.cantonnieres.length) tout("cantonniere", "aucune", "La cantonnière se pose au-dessus de l'évier, sous une fenêtre, entre deux armoires du haut.");
      return out;
    },
  },
  {
    id: "couronne-plafond",
    phraseClient: "« Jusqu'au plafond » se fait quand il reste peu d'espace au-dessus des armoires.",
    genre: "gout",
    titre: "Couronne jusqu'au plafond : moins de 18 po",
    description: `« Jusqu'au plafond » (bande de remplissage + couronne) seulement si l'espace au-dessus des armoires du haut est de moins de ${ESPACE_MAX_PLAFOND} po ; plus haut, la bande paraît lourde : une couronne simple ou étagée.`,
    interdits: (c) => {
      if (!offert(c.scene, "couronne")) return [];
      let a: AnalysePlan;
      try { a = analysePlan(c.scene, c.choix, undefined, c.actifs); } catch { return []; }
      // un seul haut avec 18 po et plus au-dessus suffit : la bande serait lourde là (et la couronne inégale ailleurs)
      const esp = a.hauts.map((r, i) => (r.genre === "haut" ? a.espaces[i] : 0));
      const m = esp.length ? Math.max(...esp) : 0;
      return m >= ESPACE_MAX_PLAFOND ? [{ cible: "style" as const, cle: "couronne", valeur: "plafond", raison: `Il reste ${Math.round(m)} po au-dessus des armoires du haut : « jusqu'au plafond » se fait sous ${ESPACE_MAX_PLAFOND} po.` }] : [];
    },
  },
];

// ------------------------------------------------------------------ paliers (règle de placement, toutes les scènes)

/**
 * Panneaux de fin des PALIERS : deux armoires du haut côte à côte dont le bas ou le haut diffère (armoire relevée au-dessus
 * d'une hotte ou d'un micro-hotte, armoire plus courte…) laissent un bout de côté à découvert ; on y pose un panneau de
 * fin, de la couleur des armoires et du style des portes du haut (shaker = cadre, plat = panneau plat). Si l'option
 * panneauxFin est offerte, sa valeur gouverne (« aucun » : pas de panneau).
 */
export function panneauxPaliers(scene: ConfigScene, choix: Choix, boites?: Boite[]): PieceMoulure[] {
  let style: string;
  if (offert(scene, "panneauxFin")) {
    style = valeurMoulure(scene, choix, "panneauxFin");
    if (style === "aucun") return [];
  } else style = ["plat", "rainure"].includes(styleArmoiresDe(choix, "haut")) ? "plat" : "shaker";
  const bs = (boites ?? construireBoites(scene, choix)).filter((b) => b.k === "haut" && b.face && !b.rot);
  const out: PieceMoulure[] = [];
  const axeX = (b: Boite) => b.face![0] === "y";
  for (const a of bs) {
    for (const b of bs) {
      if (a === b || a.face !== b.face) continue;
      const ax = axeX(a);
      const fin = ax ? a.x + a.w : a.y + a.d, debut = ax ? a.x : a.y;
      const bDeb = ax ? b.x : b.y, bFin = ax ? b.x + b.w : b.y + b.d;
      // dos des deux armoires contre le même mur
      const dosA = a.face === "y+" ? a.y : a.face === "y-" ? a.y + a.d : a.face === "x+" ? a.x : a.x + a.w;
      const dosB = b.face === "y+" ? b.y : b.face === "y-" ? b.y + b.d : b.face === "x+" ? b.x : b.x + b.w;
      if (Math.abs(dosA - dosB) > 1) continue;
      let s: number | null = null, dir = 0;
      if (Math.abs(fin - bDeb) < 0.6) { s = fin; dir = 1; } else if (Math.abs(debut - bFin) < 0.6) { s = debut; dir = -1; }
      if (s === null) continue;
      // parties du côté de `a` que `b` ne couvre pas : sous `b` et au-dessus de `b`
      const parts: [number, number][] = [];
      if (b.z > a.z + 0.5) parts.push([a.z, Math.min(b.z, a.z + a.h)]);
      if (a.z + a.h > b.z + b.h + 0.5) parts.push([Math.max(a.z, b.z + b.h), a.z + a.h]);
      const D = ax ? a.d : a.w;
      const n: Point = a.face === "y+" ? [0, 1] : a.face === "y-" ? [0, -1] : a.face === "x+" ? [1, 0] : [-1, 0];
      const o: Point = ax ? [s, dosA] : [dosA, s];
      const dehors: Point = ax ? [dir, 0] : [0, dir];
      for (const [z0, z1] of parts) if (z1 - z0 > 1) out.push({ genre: "panneauFin", style, o, u: n, n: dehors, z0, z1, largeur: D + 0.75, saillie: 0.75, materiau: a.m, palier: true });
    }
  }
  return out;
}
