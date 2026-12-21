/**
 * DÉBORD DES COMPTOIRS (règle de placement, toutes les scènes) : comme en vrai, le comptoir dépasse un peu les armoires.
 * Module PUR (boîtes du build, modifiées après la construction).
 *
 *  - Devant : ~1 po devant la FACE des portes (0,06 po d'écart + 0,75 po de porte + 1 po) ; îlot et péninsule aussi,
 *    du côté des portes (leurs côtés gardent `debordLateral`, le porte-à-faux reste `debord`).
 *  - Bout de rangée exposé : 1/2 po ; au ras contre un mur, une colonne, un électro, une autre armoire ou un comptoir.
 *  - Deux comptoirs qui se rencontrent (coin en L) : le débord de l'un ne recouvre pas l'autre (aucune double épaisseur).
 * La cuisinière et le lave-vaisselle restent sous / entre les comptoirs ; le métré du comptoir suit les boîtes.
 */

import { soustraireRect } from "./repere";
import type { Boite } from "./types";

/** Débord devant la caisse : écart des portes (0,06) + porte (0,75) + 1 po. */
export const DEBORD_AVANT = 1.81;
/** Débord sur un bout de rangée exposé. */
export const DEBORD_BOUT = 0.5;

const SOLIDES = new Set<Boite["k"]>(["caisson", "lv", "electro", "colonne", "haut", "comptoir", "mur", "boite", "porte"]);

export function deborderComptoirs(boites: Boite[]): Boite[] {
  // face avant de chaque module (caisse, lave-vaisselle, coin) : le comptoir du module déborde de ce côté
  const faceDe = new Map<string, Boite>();
  // aussi par module ET face : la 2e jambe d'un coin en L (face perpendiculaire) a son propre front (QA 2026-12-05 : sans
  // débord sur cette jambe, celui du remplissage voisin dépassait seul, un petit cube de comptoir à côté de la cuisinière)
  const parFace = new Map<string, Boite>();
  for (const b of boites) if (b.module && b.face && (b.k === "caisson" || b.k === "lv") && !b.rot) {
    if (!faceDe.has(b.module)) faceDe.set(b.module, b);
    if (!parFace.has(`${b.module}|${b.face}`)) parFace.set(`${b.module}|${b.face}`, b);
  }
  const comptoirs = boites.filter((b) => b.k === "comptoir" && !b.rot && b.module);
  const origines = comptoirs.map((c) => ({ c, x0: c.x, x1: c.x + c.w, y0: c.y, y1: c.y + c.d }));
  // un point est-il occupé (à côté d'un bout de comptoir) ?
  const occupe = (x: number, y: number, z: number, sauf: Boite) => boites.some((o) => o !== sauf && o.module !== sauf.module && SOLIDES.has(o.k) && !o.rot && !o.lampe && o.m !== "dosseret"
    && (o.k !== "boite" || o.h > 6) && z >= o.z - 0.01 && z <= o.z + o.h + 0.01 && x >= o.x - 0.3 && x <= o.x + o.w + 0.3 && y >= o.y - 0.3 && y <= o.y + o.d + 0.3);
  const out: Boite[] = [];
  // bandes déjà ajoutées : deux débords qui se rencontrent (coin en L) ne se recouvrent pas
  const ajoutees: { a0: number; a1: number; b0: number; b1: number; z: number }[] = [];
  for (const b of boites) {
    if (b.k !== "comptoir" || b.rot || !b.module) { out.push(b); continue; }
    const face = b.face ?? faceDe.get(b.module)?.face;
    const caisse = (face && parFace.get(`${b.module}|${face}`)) || faceDe.get(b.module);
    if (!face) { out.push(b); continue; }
    const axeX = face[0] === "y"; // la rangée court le long de x
    const plus = face.endsWith("+");
    // front de la caisse sous ce comptoir (îlot : la caisse, coin : la jambe)
    const front = caisse ? (axeX ? (plus ? caisse.y + caisse.d : caisse.y) : (plus ? caisse.x + caisse.w : caisse.x)) : null;
    const bord = axeX ? (plus ? b.y + b.d : b.y) : (plus ? b.x + b.w : b.x);
    let n = { ...b };
    const z = b.z + b.h / 2;
    // bouts exposés de la rangée (pas pour l'îlot : son débord latéral est réglé par le module)
    if (!caisse?.ilot) {
      const mid = axeX ? b.y + b.d / 2 : b.x + b.w / 2;
      const a0 = axeX ? b.x : b.y, a1 = axeX ? b.x + b.w : b.y + b.d;
      const libre = (a: number) => {
        const p = (t: number): [number, number] => (axeX ? [a, t] : [t, a]);
        return ![z, 30].some((zz) => occupe(...p(mid), zz, b));
      };
      if (libre(a0 - 0.6)) { if (axeX) { n.x -= DEBORD_BOUT; n.w += DEBORD_BOUT; } else { n.y -= DEBORD_BOUT; n.d += DEBORD_BOUT; } }
      if (libre(a1 + 0.6)) { if (axeX) n.w += DEBORD_BOUT; else n.d += DEBORD_BOUT; }
    }
    // devant : seulement si le comptoir arrive au front de la caisse (pas un comptoir déjà en porte-à-faux de ce côté)
    if (front === null || Math.abs(bord - front) > 0.5) { out.push(n); continue; }
    const bande = axeX
      ? { a0: n.x, a1: n.x + n.w, b0: plus ? bord : bord - DEBORD_AVANT, b1: plus ? bord + DEBORD_AVANT : bord }
      : { a0: plus ? bord : bord - DEBORD_AVANT, a1: plus ? bord + DEBORD_AVANT : bord, b0: n.y, b1: n.y + n.d };
    // la bande ne recouvre pas un autre comptoir (coin en L)
    // (rectangles du plan : a = x, b = y)
    const autres = [...origines.filter((o) => o.c !== b && Math.abs(o.c.z - b.z) < 0.01).map((o) => ({ a0: o.x0, a1: o.x1, b0: o.y0, b1: o.y1 })), ...ajoutees.filter((q) => Math.abs(q.z - b.z) < 0.01)];
    // ni sur un appareil ou une armoire voisine qui monte à la hauteur du comptoir (cuisinière, colonne)
    const solides = boites.filter((o) => o.module !== b.module && !o.rot && (o.k === "electro" || o.k === "colonne" || o.k === "caisson" || o.k === "lv" || o.k === "haut") && o.z < b.z + b.h - 0.01 && o.z + o.h > b.z + 0.01)
      .map((o) => ({ a0: o.x, a1: o.x + o.w, b0: o.y, b1: o.y + o.d }));
    const restes = soustraireRect(bande, [...autres, ...solides]);
    out.push(n);
    for (const q of restes) {
      if (q.a1 - q.a0 < 0.05 || q.b1 - q.b0 < 0.05) continue;
      out.push({ ...n, x: q.a0, w: q.a1 - q.a0, y: q.b0, d: q.b1 - q.b0, debordComptoir: true });
      ajoutees.push({ ...q, z: b.z });
    }
  }
  return out;
}
