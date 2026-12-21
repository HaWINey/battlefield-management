/**
 * Traits d'une façade du RENDU SIMPLE (portes en traits du moteur) : le style des portes, la vitre et la poignée choisis
 * se lisent aussi en mode simple (QA du 2026-12-05 : toutes les portes y étaient des shaker sans poignée, quel que soit
 * le choix). Module PUR (pas de three.js) : segments dans le repère de la face, u le long de la face, z en hauteur (po).
 *
 *  - shaker : cadre de 2,2 po ; shaker mince : 1,1 po ; plate : le contour seul ; cannelée : cannelures verticales
 *    (une ligne aux 2 po) ; traditionnelle : cadre + panneau surélevé (deux rectangles) ; vitrée : cadre + reflet.
 *  - Poignées (mêmes places que le rendu réaliste, rendu/geometrie.ts) : barre = petit rectangle, bouton = carré de
 *    1 po, encastrée = ligne le long du bord (haut des bas et tiroirs, bas des hauts). Rien sans forme.
 */

export type Segment = [number, number, number, number];

export interface CaseTraits {
  a: number; b: number; z0: number; z1: number;
  /** Genre de façade (poignée) : tiroir, bas, haut, colonne ; absent = pas de poignée. */
  genre?: "tiroir" | "bas" | "haut" | "colonne";
  /** Poignée du côté « a » (charnière du côté « b »). */
  cote?: boolean;
}

function rect(out: Segment[], a: number, b: number, c: number, d: number): void {
  if (b - a <= 0 || d - c <= 0) return;
  out.push([a, c, b, c], [b, c, b, d], [b, d, a, d], [a, d, a, c]);
}

/** Segments d'une façade du rendu simple. */
export function traitsFacade(f: CaseTraits, o: { style?: string; vitree?: boolean; forme?: string } = {}): Segment[] {
  const out: Segment[] = [];
  const { a, b, z0, z1 } = f;
  rect(out, a, b, z0, z1);
  const m = Math.min(2.2, (z1 - z0) / 4, (b - a) / 4);
  const style = o.style ?? "shaker";
  if (o.vitree) {
    const s = style === "shakerMince" ? Math.min(1.1, m) : m;
    rect(out, a + s, b - s, z0 + s, z1 - s);
    // reflet : deux traits obliques courts dans la vitre
    const w = b - a - 2 * s, h = z1 - z0 - 2 * s;
    if (w > 4 && h > 6) for (const k of [0.3, 0.45]) out.push([a + s + w * k, z1 - s - h * 0.15, a + s + w * (k + 0.2), z1 - s - h * 0.45]);
  } else if (style === "shakerMince") rect(out, a + Math.min(1.1, m), b - Math.min(1.1, m), z0 + Math.min(1.1, m), z1 - Math.min(1.1, m));
  else if (style === "rainure") {
    const n = Math.min(24, Math.floor((b - a) / 2));
    for (let i = 1; i < n; i++) { const u = a + ((b - a) * i) / n; out.push([u, z0 + 0.4, u, z1 - 0.4]); }
  } else if (style === "traditionnel") {
    rect(out, a + m, b - m, z0 + m, z1 - m);
    const k = m + Math.min(1.1, (z1 - z0) / 8);
    rect(out, a + k, b - k, z0 + k, z1 - k);
  } else if (style !== "plat") rect(out, a + m, b - m, z0 + m, z1 - m);
  poignee(out, f, o.forme);
  return out;
}

function poignee(out: Segment[], f: CaseTraits, forme?: string): void {
  const { a, b, z0, z1, genre, cote } = f;
  if (!genre || !forme) return;
  if (forme === "encastree") {
    if (genre === "haut") out.push([a + 0.1, z0 + 0.7, b - 0.1, z0 + 0.7]);
    else if (genre === "colonne") { const u = cote ? a + 0.7 : b - 0.7; out.push([u, Math.min(30, z1 - 20), u, Math.min(46, z1 - 4)]); }
    else out.push([a + 0.1, z1 - 0.7, b - 0.1, z1 - 0.7]);
    return;
  }
  if (forme === "bouton") {
    let u: number, zc: number;
    if (genre === "tiroir") { u = (a + b) / 2; zc = z1 - z0 <= 12 ? (z0 + z1) / 2 : z1 - 2.6; }
    else if (genre === "bas") { u = cote ? a + 2.6 : b - 2.6; zc = z1 - 2.6; }
    else if (genre === "haut") { u = cote ? a + 2.6 : b - 2.6; zc = z0 + 2.6; }
    else { u = cote ? a + 2.6 : b - 2.6; zc = Math.min(36, z1 - 14); }
    rect(out, u - 0.5, u + 0.5, zc - 0.5, zc + 0.5);
    return;
  }
  // barre
  if (genre === "tiroir" || genre === "bas") {
    const zc = genre === "tiroir" && z1 - z0 <= 12 ? (z0 + z1) / 2 : z1 - 3, uc = (a + b) / 2;
    rect(out, uc - 3, uc + 3, zc - 0.25, zc + 0.25);
  } else {
    const u = cote ? a + 1.6 : b - 2.1, zA = genre === "haut" ? z0 + 2.5 : Math.min(34, z1 - 14);
    rect(out, u, u + 0.5, zA, zA + (genre === "haut" ? 6 : 12));
  }
}
