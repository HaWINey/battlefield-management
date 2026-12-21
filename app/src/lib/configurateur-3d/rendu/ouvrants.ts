/**
 * Portes et tiroirs qui s'ouvrent (F1 + F2 du plan « options du configurateur ») : description PURE (sans three.js,
 * testable) de ce qui s'ouvre dans une armoire et de son caisson creux.
 *
 *  - repereFace : repère de la face avant d'une boîte d'armoire (axe, plan de la face, sens vers la pièce, début et
 *    longueur le long de la face, bas et haut des façades). Mêmes calculs que portesShakerV2 (découpage identique).
 *  - ouvrantsDe : chaque porte (charnière « a » = début de la face, « b » = fin) et chaque tiroir d'une armoire.
 *    Charnières : paires de portes = charnières à l'extérieur (elles s'ouvrent au centre) ; porte seule = du côté
 *    opposé à sa poignée d'origine (bas : début ; haut et colonne : fin). Lave-vaisselle : porte qui bascule vers le bas.
 *  - ouvrantsElectro / piecesElectro (F4) : frigo (portes françaises + tiroir congélateur, intérieur clair, tablettes,
 *    bacs, lumière), four (porte qui bascule vers le bas, cavité émaillée, grilles, lampe) ; lave-vaisselle : cuve et
 *    deux paniers (piecesLaveVaisselle).
 *  - piecesCaisson / piecesTiroir : boîtes du caisson creux (côtés, fond, dessus, dessous, coup-de-pied, tablettes,
 *    traverse sous les tiroirs) et de la boîte d'un tiroir, en coordonnées du PLAN (comme les Boite du build).
 *  - pivotPorte / mouvement : axe de la charnière (devant la caisse, au bord de la porte) et sens de rotation pour que
 *    la porte s'ouvre VERS la pièce ; course d'un tiroir (70 % de sa profondeur).
 *
 * Unité : pouces. Coordonnées locales d'une face : u le long de la face, t perpendiculaire (0 = plan de la caisse,
 * positif = vers la pièce, négatif = dans l'armoire), z = hauteur.
 */

import type { Boite } from "../build";
import { facadeAmenagee } from "../scene/amenagements";

/** Angle d'ouverture d'une porte (≈ 100°). */
export const ANGLE_PORTE = (100 * Math.PI) / 180;
/** Porte qui bascule vers le bas (four, lave-vaisselle) : à l'horizontale. */
export const ANGLE_ABATTANT = Math.PI / 2;
/** Part de la profondeur d'un tiroir qui sort. */
export const COURSE_TIROIR = 0.7;
/** Durée de l'animation d'ouverture (ms). */
export const DUREE_OUVERTURE = 350;
/** Demi-joint entre façades (1/16 po) : le même que portesShakerV2. */
export const DEMI_JOINT = 1 / 16;
/** Les façades sont posées à 0,06 po devant la caisse (fond sombre entre les deux). */
export const AVANCE_FACADES = 0.06;
const PLINTHE = 4, RETRAIT_PLINTHE = 3;
/** Épaisseur des panneaux du caisson. */
const PANNEAU = 0.75;
/** Hauteur de la façade d'un tiroir (haut d'un caisson). */
export const HAUTEUR_TIROIR = 6;

export type GenreFacade = "tiroir" | "bas" | "haut" | "colonne";

export interface RepereFace {
  axe: "x" | "z";
  /** Plan de la face (coordonnée x ou y du plan). */
  pos: number;
  /** +1 ou −1 : sens vers la pièce le long de l'axe. */
  out: 1 | -1;
  start: number;
  len: number;
  /** Bas et haut des façades (z). */
  bas: number;
  top: number;
  /** Profondeur de la caisse (perpendiculaire à la face). */
  prof: number;
}

export interface Ouvrant {
  /**
   * Identifiant stable : `<clé de la boîte>:p<i>` (porte), `:t<i>` (tiroir), `:lv` (lave-vaisselle) ; électros :
   * `:eg` / `:ed` (portes du frigo), `:ec` (congélateur), `:four`.
   */
  id: string;
  /** porte : pivote autour de la verticale ; tiroir : glisse ; abattant : bascule vers le bas (four, lave-vaisselle). */
  genre: "porte" | "tiroir" | "abattant";
  /** Genre de façade (poignées) : tiroir, bas, haut, colonne. */
  facade: GenreFacade;
  /** Rang de la colonne de portes. */
  i: number;
  /** Façade (sans les joints) : u de a à b, z de z0 à z1. */
  a: number;
  b: number;
  z0: number;
  z1: number;
  /** Porte : côté de la charnière. */
  charniere?: "a" | "b";
}

/** Boîte d'armoire qui porte des façades (et peut donc s'ouvrir). */
export function estArmoire(b: Boite): boolean {
  return b.k === "caisson" || b.k === "haut" || b.k === "colonne" || b.k === "lv";
}

/** Traverse fixe au-dessus des portes d'une armoire d'évier encastré (po). */
export const TRAVERSE_EVIER = 1.5;

export function repereFace(e: Boite): RepereFace {
  const face = e.face ?? e.electro?.face ?? "y+";
  const axe: "x" | "z" = face[0] === "x" ? "x" : "z";
  const pos = face === "x-" ? e.x : face === "x+" ? e.x + e.w : face === "y+" ? e.y + e.d : e.y;
  const out: 1 | -1 = face.endsWith("+") ? 1 : -1;
  const len = axe === "x" ? e.d : e.w;
  const start = axe === "x" ? e.y : e.x;
  // armoire d'évier encastré : portes jusqu'à la mince traverse sous le comptoir, devant la caisse abaissée
  const top = e.portesHautes && e.hauteurCaisse ? e.z + e.hauteurCaisse - TRAVERSE_EVIER : e.z + e.h - 0.125;
  const bas = e.k === "haut" ? e.z + 0.125 : e.z + PLINTHE;
  return { axe, pos, out, start, len, bas, top, prof: axe === "x" ? e.w : e.d };
}

/** Une porte seule ne dépasse pas ~24 po : au-delà, une paire (une porte par 20 po environ, sans porte de plus de 24 po). */
export const PORTE_LARGEUR_MAX = 24;
export function portesParDefaut(len: number): number {
  return Math.max(1, Math.round(len / 20), Math.ceil(len / PORTE_LARGEUR_MAX - 1e-6));
}

/** Nombre de colonnes de portes (même règle que portesShakerV2 et portesTraits). */
export function nombrePortes(e: Boite): number {
  const r = repereFace(e);
  return e.k === "lv" ? 1 : e.portes ?? portesParDefaut(r.len);
}

/** Tiroir en haut d'un caisson (défaut : vrai si h ≤ 36). Un banc de tiroirs n'en a pas de plus (tout est tiroir). */
export function aTiroir(e: Boite): boolean {
  return e.k === "caisson" && !e.sousEvier && !bancTiroirs(e) && (e.tiroir ?? e.h <= 36);
}

/** Nombre de tiroirs d'un banc (caisson du bas, 2 à 5), 0 sinon. */
export function bancTiroirs(e: Pick<Boite, "k" | "tiroirs" | "sousEvier">): number {
  return e.k === "caisson" && !e.sousEvier && e.tiroirs && e.tiroirs >= 2 ? Math.min(5, Math.round(e.tiroirs)) : 0;
}

/** Proportions usuelles des façades d'un banc, du HAUT vers le BAS (le tiroir du haut est le plus mince). */
const PROPORTIONS_BANC: Record<number, number[]> = { 2: [1, 1], 3: [6, 10, 12], 4: [5, 7, 8, 10], 5: [5, 5, 6, 7, 8] };

/**
 * Hauteurs des façades d'un banc de n tiroirs (du haut vers le bas) dans une hauteur H (joints de 1/8 po compris
 * entre deux façades) : 3 tiroirs sur 30 3/8 po ≈ 6 1/2, 10 3/4 et 12 7/8 po.
 */
export function hauteursBanc(n: number, H: number): number[] {
  const p = PROPORTIONS_BANC[n] ?? Array.from({ length: n }, () => 1);
  const utile = H - (n - 1) * 2 * DEMI_JOINT, somme = p.reduce((s, x) => s + x, 0);
  return p.map((x) => (utile * x) / somme);
}

/** Une rangée de façades d'une colonne ou d'une armoire haute : portes (genre de poignée) ou tiroirs. */
export interface Rangee { z0: number; z1: number; facade: GenreFacade; tiroirs?: number }

/** Au-delà, une porte est trop haute (une porte de 90 po n'existe pas) : deux portes empilées. */
export const PORTE_MAX = 80;

/**
 * Rangées de façades d'une colonne (ou d'une armoire du haut très haute) : autour des niches d'électros (tiroirs sous un
 * four, porte sous un micro-ondes, porte au-dessus), ou deux portes empilées quand la façade dépasse 80 po (le bas
 * jusqu'à 84 po environ, le haut au-dessus). null : une seule porte par colonne, comme avant.
 */
export function rangeesFacade(e: Pick<Boite, "k" | "niches" | "amenagements" | "alignementHaut">, bas: number, top: number): Rangee[] | null {
  if ((e.k !== "colonne" && e.k !== "haut") || facadeAmenagee(e.amenagements)) return null;
  const J = DEMI_JOINT;
  const porte = (z0: number, z1: number): Rangee[] => {
    if (z1 - z0 <= PORTE_MAX) return [{ z0, z1, facade: z0 >= 40 ? "haut" : e.k === "haut" ? "haut" : "colonne" }];
    // découpe proportionnée : sur la ligne des hauts voisins (bas, sinon dessus) si la section du haut garde 15 po ;
    // sinon environ 2/3 en bas, 1/3 en haut ; jamais une bande de moins de 15 po en haut
    const ok = (v: number | undefined) => v !== undefined && v >= z0 + 30 && z1 - v >= 15;
    const al = e.alignementHaut;
    let s = al && ok(al[0]) ? al[0] : al && ok(al[1]) ? al[1] : Math.round(z0 + ((z1 - z0) * 2) / 3);
    if (z1 - s < 15) s = z1 - 15;
    return [{ z0, z1: s - J, facade: e.k === "haut" ? "haut" : "colonne" }, { z0: s + J, z1, facade: "haut" }];
  };
  const niches = [...(e.niches ?? [])].sort((p, q) => p.z0 - q.z0);
  if (!niches.length) return top - bas > PORTE_MAX ? porte(bas, top) : null;
  const out: Rangee[] = [];
  let cur = bas;
  niches.forEach((n, k) => {
    const z1 = n.z0 - J;
    if (z1 - cur >= 6) {
      // sous l'électro du bas : tiroirs si c'est bas (four), sinon une porte
      if (k === 0 && z1 - cur <= 32) out.push({ z0: cur, z1, facade: "tiroir", tiroirs: z1 - cur >= 18 ? 2 : 1 });
      else out.push(...porte(cur, z1));
    }
    cur = n.z1 + J;
  });
  if (top - cur >= 6) out.push(...porte(cur, top));
  return out;
}

/** Façades empilées (banc de tiroirs, rangées d'une colonne) : dessin et fonds par façade. */
export function facadeEmpilee(e: Boite): boolean {
  if (bancTiroirs(e)) return true;
  if (e.k !== "colonne" && e.k !== "haut") return false;
  const r = repereFace(e);
  return !!rangeesFacade(e, r.bas, r.top);
}

/**
 * Charnière de la porte i sur n : paires (0-1, 2-3…) charnières à l'extérieur, la porte qui reste seule du côté
 * opposé à sa poignée d'origine (bas → début « a », haut et colonne → fin « b »).
 */
export function charniereDe(i: number, n: number, genre: GenreFacade): "a" | "b" {
  const seule = n === 1 || (n % 2 === 1 && i === n - 1);
  if (seule) return genre === "bas" ? "a" : "b";
  return i % 2 === 0 ? "a" : "b";
}

/** Façades d'une armoire, avec ce qui s'ouvre. `cle` : identifiant stable de la boîte dans la scène. */
export function facadesDe(e: Boite, cle: string): Ouvrant[] {
  if (!estArmoire(e) || e.sansPortes || Math.min(e.w, e.d) < 3) return [];
  const r = repereFace(e), J = DEMI_JOINT, { start, len, bas, top } = r;
  if (e.k === "lv") return [{ id: `${cle}:lv`, genre: "abattant", facade: "bas", i: 0, a: start + J, b: start + len - J, z0: bas, z1: top }];
  const n = nombrePortes(e), dw = len / n, tiroir = aTiroir(e);
  // banc de tiroirs : chaque colonne en N tiroirs empilés (ids t<i> pour celui du haut, t<i>-<k> pour les autres)
  const nb = bancTiroirs(e);
  if (nb) {
    const hs = hauteursBanc(nb, top - bas), out: Ouvrant[] = [];
    for (let i = 0; i < n; i++) {
      const a = start + i * dw + J, b = start + (i + 1) * dw - J;
      let z1 = top;
      hs.forEach((h, k) => {
        const z0 = k === nb - 1 ? bas : z1 - h;
        out.push({ id: k ? `${cle}:t${i}-${k}` : `${cle}:t${i}`, genre: "tiroir", facade: "tiroir", i, a, b, z0, z1 });
        z1 = z0 - 2 * J;
      });
    }
    return out;
  }
  // colonne à niches d'électros ou trop haute : rangées de portes et de tiroirs (ids p<i>, p<i>-r<k>, t<i>-r<k>-<j>)
  const rangees = rangeesFacade(e, bas, top);
  if (rangees) {
    const out: Ouvrant[] = [];
    for (let i = 0; i < n; i++) {
      const a = start + i * dw + J, b = start + (i + 1) * dw - J;
      let premiere = true;
      rangees.forEach((g, k) => {
        if (g.tiroirs) {
          const h = (g.z1 - g.z0 - (g.tiroirs - 1) * 2 * J) / g.tiroirs;
          for (let j = 0; j < g.tiroirs; j++) {
            const z0 = g.z0 + j * (h + 2 * J);
            out.push({ id: `${cle}:t${i}-r${k}-${j}`, genre: "tiroir", facade: "tiroir", i, a, b, z0, z1: j === g.tiroirs - 1 ? g.z1 : z0 + h });
          }
          return;
        }
        out.push({ id: premiere ? `${cle}:p${i}` : `${cle}:p${i}-r${k}`, genre: "porte", facade: g.facade, i, a, b, z0: g.z0, z1: g.z1, charniere: n === 1 && e.charniere ? e.charniere : charniereDe(i, n, g.facade) });
        premiere = false;
      });
    }
    return out;
  }
  // aménagement (poubelle, casseroles, range-épices) : la porte devient un tiroir qui glisse (même identifiant)
  const enTiroir = !!facadeAmenagee(e.amenagements);
  const out: Ouvrant[] = [];
  for (let i = 0; i < n; i++) {
    const a = start + i * dw + J, b = start + (i + 1) * dw - J;
    const facade: GenreFacade = e.k === "caisson" ? "bas" : e.k === "haut" ? "haut" : "colonne";
    if (tiroir) out.push({ id: `${cle}:t${i}`, genre: "tiroir", facade: "tiroir", i, a, b, z0: top - HAUTEUR_TIROIR, z1: top });
    const z1 = tiroir ? top - HAUTEUR_TIROIR - 2 * J : top;
    if (enTiroir) out.push({ id: `${cle}:p${i}`, genre: "tiroir", facade: "tiroir", i, a, b, z0: bas, z1 });
    else out.push({ id: `${cle}:p${i}`, genre: "porte", facade, i, a, b, z0: bas, z1, charniere: n === 1 && e.charniere ? e.charniere : charniereDe(i, n, facade) });
  }
  return out;
}

/** Ce qui s'ouvre (façades d'armoire et lave-vaisselle). */
export function ouvrantsDe(e: Boite, cle: string): Ouvrant[] {
  return facadesDe(e, cle);
}

/**
 * Mode simple : une porte par colonne, de toute la hauteur dessinée (les traits ne séparent pas le tiroir) ; même
 * identifiant que la porte du rendu réaliste.
 */
export function ouvrantsSimples(e: Boite, cle: string): Ouvrant[] {
  if (!estArmoire(e) || e.sansPortes || Math.min(e.w, e.d) < 3) return [];
  const r = repereFace(e), n = nombrePortes(e), dw = r.len / n;
  const z0 = e.z + (e.k === "caisson" || e.k === "lv" ? 4 : 0.5), z1 = e.portesHautes ? r.top : e.z + e.h - 0.5;
  if (e.k === "lv") return [{ id: `${cle}:lv`, genre: "abattant", facade: "bas", i: 0, a: r.start + 0.6, b: r.start + r.len - 0.6, z0, z1 }];
  const facade: GenreFacade = e.k === "caisson" ? "bas" : e.k === "haut" ? "haut" : "colonne";
  if (facadeEmpilee(e)) {
    // mêmes tiroirs et rangées que le rendu réaliste, en traits (bords de la colonne comme les portes du mode simple)
    return facadesDe(e, cle).map((o) => ({ ...o, a: r.start + o.i * dw + 0.6, b: r.start + (o.i + 1) * dw - 0.6, z0: Math.max(z0, o.z0), z1: Math.min(z1, o.z1) }));
  }
  if (facadeAmenagee(e.amenagements)) {
    return Array.from({ length: n }, (_, i) => ({ id: `${cle}:p${i}`, genre: "tiroir" as const, facade: "tiroir" as const, i, a: r.start + i * dw + 0.6, b: r.start + (i + 1) * dw - 0.6, z0, z1 }));
  }
  return Array.from({ length: n }, (_, i) => ({
    id: `${cle}:p${i}`, genre: "porte" as const, facade, i, a: r.start + i * dw + 0.6, b: r.start + (i + 1) * dw - 0.6, z0, z1, charniere: n === 1 && e.charniere ? e.charniere : charniereDe(i, n, facade),
  }));
}

// ------------------------------------------------------------------ boîtes en coordonnées du plan

/** Boîte du plan (comme Boite : coin minimal, w le long de x, d le long de y, h en hauteur). */
export interface BoitePlan { x: number; y: number; z: number; w: number; d: number; h: number; role: RolePiece }
/**
 * Rôle d'une pièce (matériau du moteur) : caisse et tablette = matériau de la boîte ; tiroir = bois ; interieur =
 * plastique blanc éclairé (frigo) ; verreClair = tablette de verre ; bac = plastique translucide ; lumiere / lampe =
 * lumière froide (frigo) ou chaude (four) ; email = émail foncé du four ; grille = inox ; panier = fil gainé gris.
 */
export type RolePiece = "caisse" | "tablette" | "tiroir" | "interieur" | "verreClair" | "bac" | "lumiere" | "lampe" | "email" | "grille" | "panier"
  // aménagements intérieurs (rendu/amenagements.ts) : bacs de plastique gris pâle, bac de recyclage bleu, pièces foncées
  | "plastique" | "recyclage" | "fonce";

/** Boîte locale (u, t, z) → boîte du plan. */
export function boiteFace(r: RepereFace, u0: number, u1: number, t0: number, t1: number, z0: number, z1: number, role: BoitePlan["role"]): BoitePlan {
  const ta = r.pos + r.out * t0, tb = r.pos + r.out * t1;
  const n0 = Math.min(ta, tb), n1 = Math.max(ta, tb);
  return r.axe === "z"
    ? { x: u0, w: u1 - u0, y: n0, d: n1 - n0, z: z0, h: z1 - z0, role }
    : { x: n0, w: n1 - n0, y: u0, d: u1 - u0, z: z0, h: z1 - z0, role };
}

/** Caisse au-dessus d'un coup-de-pied en retrait (même règle que corpsArmoire). */
function aPlinthe(e: Boite): boolean {
  return (e.k === "caisson" || e.k === "lv") && !!e.face && e.z <= 1 && e.h >= PLINTHE + 6;
}

/**
 * Caisson creux d'une armoire : coup-de-pied (si la caisse en a un), dessous, dessus, deux côtés, fond, traverse sous
 * les tiroirs et tablettes (≈ une aux 14 po). Même enveloppe extérieure que le corps plein.
 */
export function piecesCaisson(e: Boite): BoitePlan[] {
  const r = repereFace(e), P = PANNEAU, D = r.prof;
  const { start, len } = r, fin = start + len;
  const ztop = e.z + e.h, plinthe = aPlinthe(e);
  const zb = e.z + (plinthe ? PLINTHE : 0);
  const out: BoitePlan[] = [];
  const B = (u0: number, u1: number, t0: number, t1: number, z0: number, z1: number, role: BoitePlan["role"] = "caisse") => {
    if (u1 - u0 > 0.01 && t1 - t0 > 0.01 && z1 - z0 > 0.01) out.push(boiteFace(r, u0, u1, t0, t1, z0, z1, role));
  };
  if (plinthe) B(start, fin, -D, -RETRAIT_PLINTHE, e.z, e.z + PLINTHE);
  const dessous = Math.max(zb + P, r.bas);
  B(start + P, fin - P, -D, 0, zb, dessous);
  B(start + P, fin - P, -D, 0, ztop - P, ztop);
  B(start, start + P, -D, 0, zb, ztop);
  B(fin - P, fin, -D, 0, zb, ztop);
  B(start + P, fin - P, -D, -D + 0.5, dessous, ztop - P);
  let plafond = ztop - P;
  const banc = bancTiroirs(e);
  if (banc) {
    // banc de tiroirs : une traverse sous chaque tiroir (sauf le plus bas), aucune tablette
    for (const o of facadesDe(e, "_").filter((x) => x.i === 0 && x.z0 > r.bas + 0.01)) B(start + P, fin - P, -D + 0.5, 0, o.z0 - DEMI_JOINT - P, o.z0 - DEMI_JOINT);
    return out;
  }
  const rangees = e.k === "colonne" || e.k === "haut" ? rangeesFacade(e, r.bas, r.top) : null;
  if (rangees) {
    // rangées : une tablette fixe sous chaque rangée (au-dessus du bas), dessus et dessous de chaque niche, et des
    // tablettes dans les portes de plus de 28 po
    for (const g of rangees) if (g.z0 > r.bas + 0.5) B(start + P, fin - P, -D + 0.5, 0, g.z0 - DEMI_JOINT - P, g.z0 - DEMI_JOINT);
    for (const ni of e.niches ?? []) { B(start + P, fin - P, -D + 0.5, 0, ni.z0 - P, ni.z0); B(start + P, fin - P, -D + 0.5, 0, ni.z1, ni.z1 + P); }
    for (const g of rangees) {
      if (g.tiroirs || g.z1 - g.z0 <= 28) continue;
      const k = Math.max(1, Math.round((g.z1 - g.z0) / 14) - 1);
      for (let j = 1; j <= k; j++) { const zt = g.z0 + ((g.z1 - g.z0) * j) / (k + 1) - P / 2; B(start + P, fin - P, -D + 0.5, -1, zt, zt + P, "tablette"); }
    }
    return out;
  }
  if (aTiroir(e)) {
    const zr = r.top - HAUTEUR_TIROIR - DEMI_JOINT;
    B(start + P, fin - P, -D + 0.5, 0, zr - P, zr);
    plafond = zr - P;
  }
  const libre = plafond - dessous;
  const n = Math.max(0, Math.round(libre / 14) - 1);
  for (let k = 1; k <= n; k++) {
    const zt = dessous + (libre * k) / (n + 1) - P / 2;
    B(start + P, fin - P, -D + 0.5, -1, zt, zt + P, "tablette");
  }
  return out;
}

/** Profondeur d'une boîte de tiroir (la caisse moins 2 po). */
export function profondeurTiroir(e: Boite): number {
  return Math.max(4, repereFace(e).prof - 2);
}

/** Boîte d'un tiroir (côtés, fond, arrière, devant intérieur), derrière sa façade, en position FERMÉE. */
export function piecesTiroir(e: Boite, o: Ouvrant): BoitePlan[] {
  const r = repereFace(e), P = PANNEAU, D = profondeurTiroir(e), m = 0.5, f = 0.5;
  const u0 = Math.max(o.a, r.start + P) + m, u1 = Math.min(o.b, r.start + r.len - P) - m;
  const z0 = o.z0 + 0.5, z1 = o.z1 - 1.25;
  if (u1 - u0 < 2 || z1 - z0 < 1) return [];
  const out: BoitePlan[] = [];
  const B = (a: number, b: number, t0: number, t1: number, za: number, zb: number) => out.push(boiteFace(r, a, b, t0, t1, za, zb, "tiroir"));
  B(u0, u0 + f, -D, 0, z0, z1);
  B(u1 - f, u1, -D, 0, z0, z1);
  B(u0 + f, u1 - f, -D, -D + f, z0, z1);
  B(u0 + f, u1 - f, -f, 0, z0, z1);
  B(u0 + f, u1 - f, -D + f, -f, z0, z0 + 0.25);
  return out;
}

/** Axe de la charnière d'une porte, en coordonnées du plan [x, y] (au dos de la façade, au bord de la porte). */
export function pivotPorte(e: Boite, o: Ouvrant, t = AVANCE_FACADES): [number, number] {
  const r = repereFace(e), u = o.charniere === "b" ? o.b : o.a, n = r.pos + r.out * t;
  return r.axe === "z" ? [u, n] : [n, u];
}

/**
 * Pivot d'un ouvrant en coordonnées de three.js (x, hauteur, z) : charnière d'une porte (hauteur 0), axe du bas d'un
 * abattant (au dos de sa façade, à t), origine d'un tiroir (0, 0, 0 : il glisse).
 */
export function pivotOuvrant(e: Boite, o: Ouvrant, t = AVANCE_FACADES): [number, number, number] {
  if (o.genre === "tiroir") return [0, 0, 0];
  if (o.genre === "porte") { const [x, y] = pivotPorte(e, o, t); return [x, 0, y]; }
  const r = repereFace(e), n = r.pos + r.out * t;
  return r.axe === "z" ? [o.a, o.z0, n] : [n, o.z0, o.a];
}

/**
 * Mouvement complet d'un ouvrant ouvert, en coordonnées de three.js (x, z = x, y du plan) : rotation autour de la
 * verticale (porte, signée pour que la porte aille vers la pièce) ou translation (tiroir).
 */
export function mouvement(e: Boite, o: Ouvrant): { angle: number; course: [number, number]; axe: "x" | "y" | "z" } {
  const r = repereFace(e);
  const n: [number, number] = r.axe === "z" ? [0, r.out] : [r.out, 0];
  if (o.genre === "tiroir") {
    const c = (e.electro ? r.prof * 0.6 : profondeurTiroir(e)) * COURSE_TIROIR;
    return { angle: 0, course: [n[0] * c, n[1] * c], axe: "y" };
  }
  if (o.genre === "abattant") {
    // axe horizontal le long de la face ; le haut de la porte descend vers la pièce
    // autour de x (face y±) : (y, z) → z' = y sin θ ; autour de z (face x±) : (x, y) → x' = −y sin θ
    return r.axe === "z" ? { angle: r.out * ANGLE_ABATTANT, course: [0, 0], axe: "x" } : { angle: -r.out * ANGLE_ABATTANT, course: [0, 0], axe: "z" };
  }
  // bord libre depuis la charnière (le long de u)
  const su = o.charniere === "b" ? -1 : 1;
  const rv: [number, number] = r.axe === "z" ? [su, 0] : [0, su];
  // rotation de three autour de y d'un petit angle θ : (x, z) → (x + θ z, z − θ x) ; on veut aller vers n
  const signe = Math.sign(rv[1] * n[0] - rv[0] * n[1]) || 1;
  return { angle: signe * ANGLE_PORTE, course: [0, 0], axe: "y" };
}

/** Courbe douce (début et fin lents). */
export function adoucir(k: number): number {
  const x = Math.max(0, Math.min(1, k));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/**
 * Avance l'état d'ouverture (0 fermé … 1 ouvert) d'un pas de temps vers sa cible ; renvoie le nouvel état.
 * `duree` en ms ; 0 = saut immédiat.
 */
export function avancer(t: number, cible: 0 | 1, dtMs: number, duree = DUREE_OUVERTURE): number {
  if (duree <= 0) return cible;
  const pas = dtMs / duree;
  return cible > t ? Math.min(cible, t + pas) : Math.max(cible, t - pas);
}

/** Clé stable d'une boîte d'armoire (ou d'un électroménager qui s'ouvre) : module + rang de la boîte dans le module. */
export function clesBoites(boites: Boite[]): Map<Boite, string> {
  const rangs = new Map<string, number>(), out = new Map<Boite, string>();
  for (const b of boites) {
    const m = b.module ?? "_";
    const k = rangs.get(m) ?? 0;
    rangs.set(m, k + 1);
    if (estArmoire(b) || b.electro) out.set(b, `${m}#${k}`);
  }
  return out;
}

// ------------------------------------------------------------------ électroménagers (F4)

/** Épaisseur des portes du frigo et hauteur du bas (grille) sous le tiroir congélateur. */
const PORTE_FRIGO = 2, BAS_FRIGO = 3.25, PAROI_FRIGO = 1;

/** Portes et tiroirs d'un électroménager (boîte du corps portant `electro`). */
export function ouvrantsElectro(e: Boite, cle: string): Ouvrant[] {
  const el = e.electro;
  if (!el || e.rot || Math.min(e.w, e.d) < 3) return [];
  const { start, len } = repereFace(e), fin = start + len, top = e.z + e.h;
  if (el.genre === "frigo") {
    const mi = start + len / 2, zt = e.z + el.zt;
    return [
      { id: `${cle}:eg`, genre: "porte", facade: "colonne", i: 0, a: start, b: mi, z0: zt, z1: top, charniere: "a" },
      { id: `${cle}:ed`, genre: "porte", facade: "colonne", i: 1, a: mi, b: fin, z0: zt, z1: top, charniere: "b" },
      { id: `${cle}:ec`, genre: "tiroir", facade: "tiroir", i: 0, a: start, b: fin, z0: e.z + BAS_FRIGO, z1: zt },
    ];
  }
  return [{ id: `${cle}:four`, genre: "abattant", facade: "bas", i: 0, a: start + el.marge, b: fin - el.marge, z0: e.z + el.z0, z1: e.z + el.z1 }];
}

/** Profondeur de la face (t) où pivote un ouvrant d'électro : devant du corps (frigo), dos du panneau (four). */
export function tPivotElectro(e: Boite): number {
  const el = e.electro;
  return el?.genre === "four" ? -el.retrait : 0;
}

/** Fabrique de pièces en coordonnées locales (u le long, t vers la pièce, z) → plan. */
function fabrique(r: RepereFace, out: BoitePlan[]) {
  return (u0: number, u1: number, t0: number, t1: number, z0: number, z1: number, role: RolePiece) => {
    if (u1 - u0 > 0.01 && t1 - t0 > 0.01 && z1 - z0 > 0.01) out.push(boiteFace(r, u0, u1, t0, t1, z0, z1, role));
  };
}

/** Panier de fil (lave-vaisselle) ou grille (four) : fils du fond, cadre, et dents verticales (panier). */
function fils(B: ReturnType<typeof fabrique>, u0: number, u1: number, t0: number, t1: number, z: number, h: number, role: RolePiece, dents: number): void {
  const f = role === "grille" ? 0.22 : 0.18, pas = role === "grille" ? 1.4 : 1.6;
  // cadre du fond et du haut
  for (const zz of h > 0 ? [z, z + h - f] : [z]) {
    B(u0, u1, t0, t0 + f, zz, zz + f, role); B(u0, u1, t1 - f, t1, zz, zz + f, role);
    B(u0, u0 + f, t0, t1, zz, zz + f, role); B(u1 - f, u1, t0, t1, zz, zz + f, role);
  }
  if (h > 0) for (const [u, t] of [[u0, t0], [u1 - f, t0], [u0, t1 - f], [u1 - f, t1 - f]] as const) B(u, u + f, t, t + f, z, z + h, role);
  // fils du fond, d'avant en arrière
  const n = Math.max(2, Math.floor((u1 - u0) / pas));
  for (let i = 1; i < n; i++) { const u = u0 + ((u1 - u0) * i) / n; B(u - f / 2, u + f / 2, t0, t1, z, z + f, role); }
  // dents (assiettes) : rangées le long de u
  for (let k = 1; k <= dents; k++) {
    const t = t0 + ((t1 - t0) * k) / (dents + 1);
    for (let i = 1; i < n; i++) { const u = u0 + ((u1 - u0) * i) / n; B(u - f / 2, u + f / 2, t - f / 2, t + f / 2, z, z + h * 0.75, role); }
  }
}

/**
 * Corps ouvert d'un électroménager (remplace le corps plein dès qu'une porte s'ouvre) : même enveloppe extérieure.
 *  - frigo : coque, intérieur clair (paroi, cloison du congélateur), 3 tablettes de verre, 2 bacs, lumière ;
 *  - four : caisse percée de la cavité (coup-de-pied gardé), émail foncé, 2 grilles, lampe.
 */
export function piecesElectro(e: Boite): BoitePlan[] {
  const el = e.electro;
  if (!el) return [];
  const r = repereFace(e), out: BoitePlan[] = [], B = fabrique(r, out);
  const D = r.prof, s = r.start, f = s + r.len, z = e.z, top = e.z + e.h;
  if (el.genre === "frigo") {
    const P = PAROI_FRIGO, T = PORTE_FRIGO, L = 0.15, zb = z + BAS_FRIGO, zt = z + el.zt;
    // coque
    B(s, s + P, -D, -T, zb, top, "caisse"); B(f - P, f, -D, -T, zb, top, "caisse");
    B(s + P, f - P, -D, -T, top - P, top, "caisse");
    B(s + P, f - P, -D, -D + P, zb, top - P, "caisse");
    B(s, f, -D, 0, z, zb, "caisse");
    // intérieur clair : parois, cloison du congélateur, fond
    const i0 = s + P, i1 = f - P, tf = -D + P, ta = -T;
    B(i0, i1, tf, tf + L, zb, top - P, "interieur");
    B(i0, i0 + L, tf, ta, zb, top - P, "interieur"); B(i1 - L, i1, tf, ta, zb, top - P, "interieur");
    B(i0, i1, tf, ta, top - P - L, top - P, "interieur");
    B(i0, i1, tf, ta, zb, zb + L, "interieur");
    B(i0, i1, tf, ta, zt - 1, zt, "interieur");
    // bacs à légumes (2, côte à côte) et 3 tablettes de verre au-dessus
    const hb = Math.min(8, (top - zt) * 0.2), mi = (i0 + i1) / 2;
    for (const [a, b] of [[i0 + L + 0.3, mi - 0.25], [mi + 0.25, i1 - L - 0.3]]) {
      const b0 = tf + 1, b1 = ta - 0.8, e2 = 0.2;
      B(a, b, b1 - e2, b1, zt, zt + hb, "bac"); B(a, b, b0, b0 + e2, zt, zt + hb, "bac");
      B(a, a + e2, b0, b1, zt, zt + hb, "bac"); B(b - e2, b, b0, b1, zt, zt + hb, "bac");
      B(a, b, b0, b1, zt, zt + e2, "bac");
    }
    const z1 = zt + hb + 0.5, z2 = top - P - 4;
    for (let k = 0; k < 3; k++) {
      const zz = z1 + ((z2 - z1) * k) / 2.6;
      B(i0 + L, i1 - L, tf + 0.5, ta - 1.5, zz, zz + 0.25, "verreClair");
      B(i0 + L, i1 - L, ta - 2.1, ta - 1.5, zz - 0.35, zz + 0.3, "interieur");
    }
    // lumière au plafond, vers l'avant
    B(mi - 5, mi + 5, ta - 4, ta - 1.5, top - P - L - 0.3, top - P - L, "lumiere");
    return out;
  }
  // four : cavité derrière la porte
  const ret = el.retrait, m = el.marge, zp0 = z + el.z0, zp1 = z + el.z1;
  const c = { u0: s + m + 0.5, u1: f - m - 0.5, z0: zp0 + 0.5, z1: zp1 - 0.5, tf: -D + 3, ta: -ret };
  const plinthe = aPlinthe(e);
  if (plinthe) B(s, f, -D, -RETRAIT_PLINTHE, z, z + PLINTHE, "caisse");
  B(s, f, -D, 0, plinthe ? z + PLINTHE : z, zp0, "caisse");
  B(s, f, -D, 0, zp1, top, "caisse");
  B(s, s + m, -D, 0, zp0, zp1, "caisse"); B(f - m, f, -D, 0, zp0, zp1, "caisse");
  // cadre de la cavité (derrière le panneau de la porte) et fond
  B(s + m, c.u0, -D, c.ta, zp0, zp1, "caisse"); B(c.u1, f - m, -D, c.ta, zp0, zp1, "caisse");
  B(c.u0, c.u1, -D, c.ta, zp0, c.z0, "caisse"); B(c.u0, c.u1, -D, c.ta, c.z1, zp1, "caisse");
  B(c.u0, c.u1, -D, c.tf, c.z0, c.z1, "caisse");
  // émail
  const L = 0.2;
  B(c.u0, c.u1, c.tf, c.tf + L, c.z0, c.z1, "email");
  B(c.u0, c.u0 + L, c.tf, c.ta, c.z0, c.z1, "email"); B(c.u1 - L, c.u1, c.tf, c.ta, c.z0, c.z1, "email");
  B(c.u0, c.u1, c.tf, c.ta, c.z0, c.z0 + L, "email"); B(c.u0, c.u1, c.tf, c.ta, c.z1 - L, c.z1, "email");
  // 2 grilles et la lampe (coin arrière en haut)
  const hc = c.z1 - c.z0;
  for (const k of [0.3, 0.6]) fils(B, c.u0 + L + 0.1, c.u1 - L - 0.1, c.tf + L + 0.3, c.ta - 0.6, c.z0 + hc * k, 0, "grille", 0);
  B(c.u1 - L - 3, c.u1 - L - 0.8, c.tf + L, c.tf + L + 0.1, c.z1 - 3, c.z1 - 1, "lampe");
  return out;
}

/**
 * Pièces qui bougent avec un ouvrant d'électro, visibles seulement quand l'appareil est ouvert (fermé, le corps plein
 * et les pièces rapportées gardent le rendu d'origine) : panneau de porte du frigo, contre-porte et balconnets, bac
 * du congélateur. Le four n'en a pas (son panneau existe déjà).
 */
export function piecesOuvrantElectro(e: Boite, o: Ouvrant): BoitePlan[] {
  if (e.electro?.genre !== "frigo") return [];
  const r = repereFace(e), out: BoitePlan[] = [], B = fabrique(r, out), T = PORTE_FRIGO, D = r.prof, P = PAROI_FRIGO;
  B(o.a, o.b, -T, 0, o.z0, o.z1, "caisse");
  if (o.genre === "porte") {
    B(o.a + 0.8, o.b - 0.8, -T - 0.6, -T, o.z0 + 1, o.z1 - 1, "interieur");
    const h = o.z1 - o.z0;
    for (const k of [0.12, 0.42, 0.7]) {
      const zz = o.z0 + h * k;
      B(o.a + 1.6, o.b - 1.6, -T - 3.4, -T - 0.6, zz, zz + 0.25, "bac");
      B(o.a + 1.6, o.b - 1.6, -T - 3.4, -T - 3.15, zz, zz + 3, "bac");
      B(o.a + 1.6, o.a + 1.85, -T - 3.4, -T - 0.6, zz, zz + 3, "bac"); B(o.b - 1.85, o.b - 1.6, -T - 3.4, -T - 0.6, zz, zz + 3, "bac");
    }
  } else {
    // bac du congélateur, derrière la façade du tiroir
    const u0 = r.start + P + 0.4, u1 = r.start + r.len - P - 0.4, t0 = -T - D * 0.55, z0 = o.z0 + 0.4, z1 = o.z1 - 1.5, e2 = 0.2;
    B(u0, u1, t0, -T, z0, z0 + e2, "interieur");
    B(u0, u0 + e2, t0, -T, z0, z1, "interieur"); B(u1 - e2, u1, t0, -T, z0, z1, "interieur");
    B(u0, u1, t0, t0 + e2, z0, z1, "interieur");
  }
  return out;
}

/** Lave-vaisselle ouvert : caisse (comme un caisson, sans tablettes), cuve d'inox, deux paniers de fil. */
export function piecesLaveVaisselle(e: Boite): BoitePlan[] {
  const out = piecesCaisson(e).filter((p) => p.role !== "tablette");
  const r = repereFace(e), B = fabrique(r, out), P = PANNEAU, L = 0.15;
  const s = r.start + P, f = r.start + r.len - P, D = r.prof, top = e.z + e.h - P;
  const zb = Math.max(e.z + (aPlinthe(e) ? PLINTHE : 0) + P, r.bas);
  // cuve
  B(s, f, -D + 0.5, -D + 0.5 + L, zb, top, "grille");
  B(s, s + L, -D + 0.5, 0, zb, top, "grille"); B(f - L, f, -D + 0.5, 0, zb, top, "grille");
  B(s, f, -D + 0.5, 0, top - L, top, "grille"); B(s, f, -D + 0.5, 0, zb, zb + L, "grille");
  // paniers : le bas (assiettes) et le haut (tasses)
  const h = top - zb, u0 = s + 0.8, u1 = f - 0.8, t0 = -D + 1.5, t1 = -1;
  fils(B, u0, u1, t0, t1, zb + 1.2, Math.min(7, h * 0.28), "panier", 3);
  fils(B, u0, u1, t0, t1, zb + h * 0.55, Math.min(5, h * 0.2), "panier", 2);
  return out;
}
