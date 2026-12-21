/**
 * Voisins d'une armoire de coin (règle de placement, toutes les scènes) : une armoire à UNE porte collée au coin a sa
 * charnière du côté opposé au coin, pour que sa porte et celle du coin (diagonale, carrousel, aveugle) ne se cognent
 * pas. Une charnière imposée (`charniere`) est gardée. Module PUR (boîtes du build).
 */

import type { Boite } from "./types";

export function charnieresPresDesCoins(boites: Boite[]): void {
  for (const k of boites) {
    const c = k.coin;
    if (!c) continue;
    const genre = c.niveau === "bas" ? "caisson" : "haut";
    for (const b of boites) {
      if (b.k !== genre || b.coin || b.coinPart || b.charniere || !b.surMur || !b.face) continue;
      if (b.surMur !== c.mur && b.surMur !== c.murCoin) continue;
      const axeX = b.face[0] === "y"; // face y± : la façade court le long de x
      const start = axeX ? b.x : b.y, len = axeX ? b.w : b.d;
      const cu = axeX ? c.cadre.c[0] : c.cadre.c[1];
      const dStart = Math.abs(cu - start), dFin = Math.abs(cu - (start + len));
      const attendu = b.surMur === c.mur ? c.LA : c.LB;
      if (Math.abs(Math.min(dStart, dFin) - attendu) > 1.5) continue;
      b.charniere = dStart < dFin ? "b" : "a";
    }
  }
}

/**
 * Colonnes : ligne des armoires du haut voisines (même mur, à 48 po au plus) pour aligner la découpe haut / bas de leurs
 * portes (rendu/ouvrants.ts : rangeesFacade).
 */
export function alignerColonnes(boites: Boite[]): void {
  for (const c of boites) {
    if (c.k !== "colonne" || !c.surMur || !c.face) continue;
    const axeX = c.face[0] === "y";
    const a0 = axeX ? c.x : c.y, a1 = axeX ? c.x + c.w : c.y + c.d;
    let best: { b: Boite; d: number } | null = null;
    for (const b of boites) {
      if (b.k !== "haut" || b.surMur !== c.surMur || b.coinPart || b.z < 40) continue;
      const b0 = axeX ? b.x : b.y, b1 = axeX ? b.x + b.w : b.y + b.d;
      const d = Math.max(0, b0 - a1, a0 - b1);
      if (d <= 48 && (!best || d < best.d)) best = { b, d };
    }
    if (best) c.alignementHaut = [best.b.z, best.b.z + best.b.h];
  }
}

/**
 * Porte seule collée à un mur perpendiculaire (bout de rangée contre un mur) : charnière du côté du mur, la porte s'ouvre
 * vers la pièce sans buter (cadre de porte, fenêtre). Une charnière déjà donnée est gardée.
 */
export function charnieresCoteMur(boites: Boite[]): void {
  const murs = boites.filter((b) => b.k === "mur" && b.estMur);
  const dans = (x: number, y: number, z: number) => murs.some((m) => z >= m.z && z <= m.z + m.h && x >= m.x - 0.01 && x <= m.x + m.w + 0.01 && y >= m.y - 0.01 && y <= m.y + m.d + 0.01);
  for (const b of boites) {
    if ((b.k !== "caisson" && b.k !== "haut" && b.k !== "colonne") || b.charniere || b.coin || b.coinPart || !b.face || b.rot) continue;
    const axeX = b.face[0] === "y";
    const mid = axeX ? b.y + b.d / 2 : b.x + b.w / 2, z = b.z + b.h / 2;
    const a0 = axeX ? b.x : b.y, a1 = axeX ? b.x + b.w : b.y + b.d;
    const p = (a: number): [number, number] => (axeX ? [a, mid] : [mid, a]);
    const debut = dans(...p(a0 - 0.5), z), fin = dans(...p(a1 + 0.5), z);
    if (debut !== fin) b.charniere = debut ? "a" : "b";
  }
}
