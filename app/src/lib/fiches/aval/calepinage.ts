/**
 * Calepinage — géométrie PURE partagée par les quantités (céramique de plancher et de mur).
 *
 * On pose une grille de carreaux (joint compris) sur une zone polygonale, on mesure pour chaque carreau la part
 * réellement couverte (intersection avec la zone, moins les trous : bain, douche, fenêtre…) et on compte les carreaux
 * entiers, coupés et les petites coupes (≤ 50 %) dont deux sortent d'un même carreau (chute réutilisée).
 * Repère quelconque en mm (le plan de la fiche : y vers le sud ; un mur déplié : x le long du mur, y en hauteur).
 */

export type Pt = [number, number];

/** Aire (mm², valeur absolue) d'un polygone. */
export function airePolygone(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

/**
 * Polygone (convexe ou non) découpé par un rectangle aligné (Sutherland–Hodgman : la fenêtre de découpe est convexe,
 * l'aire du résultat est juste même pour un polygone concave).
 */
export function decouperParRectangle(poly: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[] {
  type Bord = { dedans: (p: Pt) => boolean; coupe: (a: Pt, b: Pt) => Pt };
  const surX = (x: number) => (a: Pt, b: Pt): Pt => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
  const surY = (y: number) => (a: Pt, b: Pt): Pt => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  const bords: Bord[] = [
    { dedans: (p) => p[0] >= x0, coupe: surX(x0) },
    { dedans: (p) => p[0] <= x1, coupe: surX(x1) },
    { dedans: (p) => p[1] >= y0, coupe: surY(y0) },
    { dedans: (p) => p[1] <= y1, coupe: surY(y1) },
  ];
  let out = poly;
  for (const b of bords) {
    const entree = out;
    out = [];
    if (!entree.length) break;
    for (let i = 0; i < entree.length; i++) {
      const cur = entree[i], prev = entree[(i - 1 + entree.length) % entree.length];
      if (b.dedans(cur)) {
        if (!b.dedans(prev)) out.push(b.coupe(prev, cur));
        out.push(cur);
      } else if (b.dedans(prev)) out.push(b.coupe(prev, cur));
    }
  }
  return out;
}

export const aireDansRectangle = (poly: Pt[], x0: number, y0: number, x1: number, y1: number) => airePolygone(decouperParRectangle(poly, x0, y0, x1, y1));

export type Pose = "DROITE" | "DECALEE" | "DIAGONALE";
export const LIBELLE_POSE: Record<Pose, string> = { DROITE: "Pose droite", DECALEE: "Pose décalée (1/2)", DIAGONALE: "Pose en diagonale" };

export interface Carreau {
  /** Dimensions du carreau (mm), sans le joint. */
  largeurMm: number;
  longueurMm: number;
}

export interface ResultatCalepinage {
  /** Aire nette de la zone (mm²), trous retirés. */
  aireMm2: number;
  /** Carreaux touchés par la zone. */
  poses: number;
  entiers: number;
  coupes: number;
  /** Coupes de 50 % ou moins : deux par carreau (la chute de l'une sert à l'autre). */
  petitesCoupes: number;
  /** Carreaux à sortir des boîtes AVANT les pertes de casse. */
  carreaux: number;
  /** « grille » : carreau par carreau ; « surface » : diagonale ou zone trop grande (aire ÷ aire d'un carreau). */
  methode: "grille" | "surface";
}

const MAX_CELLULES = 200_000;

/**
 * Calepinage d'une zone. `trous` : surfaces sans carreau (dans la zone). `origine` CENTRE (défaut) : la grille part
 * du centre de la zone, coupes égales des deux côtés ; COIN : elle part du coin haut-gauche (carreaux entiers d'un côté).
 */
export function calepiner(zone: Pt[], trous: Pt[][], carreau: Carreau, jointMm: number, pose: Pose, origine: "CENTRE" | "COIN" = "CENTRE"): ResultatCalepinage {
  const aireBrute = airePolygone(zone);
  const aireTrous = trous.reduce((s, t) => s + airePolygone(t), 0);
  const aireMm2 = Math.max(0, aireBrute - aireTrous);
  const l = Math.max(1, carreau.largeurMm), h = Math.max(1, carreau.longueurMm);
  const px = l + Math.max(0, jointMm), py = h + Math.max(0, jointMm);
  const vide: ResultatCalepinage = { aireMm2, poses: 0, entiers: 0, coupes: 0, petitesCoupes: 0, carreaux: 0, methode: "grille" };
  if (zone.length < 3 || aireMm2 <= 0) return vide;
  const xs = zone.map((p) => p[0]), ys = zone.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const nx = Math.ceil((maxX - minX) / px) + 2, ny = Math.ceil((maxY - minY) / py) + 2;
  if (pose === "DIAGONALE" || nx * ny > MAX_CELLULES) {
    const n = Math.ceil(aireMm2 / (px * py));
    return { ...vide, poses: n, carreaux: n, methode: "surface" };
  }
  const depart = (min: number, max: number, pas: number) => {
    if (origine === "COIN") return min;
    const c = (min + max) / 2 - pas / 2;
    return c - Math.ceil((c - min) / pas) * pas;
  };
  const x0 = depart(minX, maxX, px), y0 = depart(minY, maxY, py);
  const aireCarreau = l * h;
  let poses = 0, entiers = 0, coupes = 0, petites = 0;
  for (let j = 0; y0 + j * py < maxY; j++) {
    const y = y0 + j * py;
    const decal = pose === "DECALEE" && j % 2 === 1 ? px / 2 : 0;
    for (let i = -1; x0 + decal + i * px < maxX; i++) {
      const x = x0 + decal + i * px;
      if (x + l <= minX) continue;
      let a = aireDansRectangle(zone, x, y, x + l, y + h);
      if (a <= 0) continue;
      for (const t of trous) a -= aireDansRectangle(t, x, y, x + l, y + h);
      const part = a / aireCarreau;
      if (part <= 0.02) continue;
      poses++;
      if (part >= 0.98) entiers++;
      else { coupes++; if (part <= 0.5) petites++; }
    }
  }
  const carreaux = entiers + (coupes - petites) + Math.ceil(petites / 2);
  return { aireMm2, poses, entiers, coupes, petitesCoupes: petites, carreaux, methode: "grille" };
}

/** Pertes de casse par défaut selon la pose (%), en plus du calepinage. */
export const PERTE_POSE_DEFAUT: Record<Pose, number> = { DROITE: 5, DECALEE: 8, DIAGONALE: 15 };
