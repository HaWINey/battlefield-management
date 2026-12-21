/**
 * Dessin d'une étiquette P1L dans un canvas (navigateur) puis seuillage en points noirs / blancs.
 * Largeur fixe : 384 points (tête de 48 mm à 8 points/mm). Hauteur selon le format (FORMATS_ETIQUETTE).
 * Le code QR est laissé de côté : il demanderait une dépendance (à décider, voir integration/J.md).
 */

import { FORMATS_ETIQUETTE, type FormatEtiquette, type Point } from "./etiquette";

export interface ContenuEtiquette {
  titre: string;
  /** 0 à 3 lignes de texte (les vides sont ignorées). */
  lignes: string[];
}

const MARGE = 14;
const POLICE = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

/** Coupe un texte en lignes qui tiennent dans `largeur` (mots entiers ; un mot trop long est coupé à la lettre). */
function couper(ctx: CanvasRenderingContext2D, texte: string, largeur: number, maxLignes: number): string[] {
  const mots = texte.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let courante = "";
  const pousser = (l: string) => { if (l) out.push(l); };
  for (const mot of mots) {
    const essai = courante ? `${courante} ${mot}` : mot;
    if (ctx.measureText(essai).width <= largeur) { courante = essai; continue; }
    pousser(courante);
    courante = "";
    let reste = mot;
    while (ctx.measureText(reste).width > largeur && reste.length > 1) {
      let k = reste.length - 1;
      while (k > 1 && ctx.measureText(reste.slice(0, k)).width > largeur) k--;
      pousser(reste.slice(0, k));
      reste = reste.slice(k);
    }
    courante = reste;
  }
  pousser(courante);
  if (out.length <= maxLignes) return out;
  const gardees = out.slice(0, maxLignes);
  let derniere = gardees[maxLignes - 1];
  while (derniere.length > 1 && ctx.measureText(`${derniere}…`).width > largeur) derniere = derniere.slice(0, -1);
  gardees[maxLignes - 1] = `${derniere}…`;
  return gardees;
}

interface Mise { taille: number; titre: string[]; lignes: string[][] }

/** Cherche la plus grande taille de police qui fait tout tenir. */
function mettreEnPage(ctx: CanvasRenderingContext2D, c: ContenuEtiquette, largeur: number, hauteur: number): Mise {
  const lignes = c.lignes.map((l) => l.trim()).filter(Boolean).slice(0, 3);
  let derniere: Mise | null = null;
  for (let taille = 40; taille >= 12; taille -= 2) {
    const tTitre = Math.round(taille * 1.35);
    ctx.font = `bold ${tTitre}px ${POLICE}`;
    const titre = c.titre.trim() ? couper(ctx, c.titre, largeur, 2) : [];
    ctx.font = `${taille}px ${POLICE}`;
    const corps = lignes.map((l) => couper(ctx, l, largeur, 2));
    const h = titre.length * tTitre * 1.15 + (titre.length && corps.length ? taille * 0.4 : 0) + corps.flat().length * taille * 1.2;
    derniere = { taille, titre, lignes: corps };
    if (h <= hauteur) return derniere;
  }
  return derniere ?? { taille: 12, titre: [], lignes: [] };
}

/**
 * Dessine l'étiquette dans `canvas` (redimensionné au format) et renvoie l'image seuillée, prête pour
 * `travailImpression`. Texte noir sur blanc, centré.
 */
export function dessinerEtiquette(canvas: HTMLCanvasElement, contenu: ContenuEtiquette, format: FormatEtiquette): Point[][] {
  const { largeur, hauteur } = FORMATS_ETIQUETTE[format];
  canvas.width = largeur;
  canvas.height = hauteur;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Dessin impossible dans ce navigateur.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, largeur, hauteur);
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  const utile = largeur - 2 * MARGE;
  const m = mettreEnPage(ctx, contenu, utile, hauteur - 2 * MARGE);
  const tTitre = Math.round(m.taille * 1.35);
  const total = m.titre.length * tTitre * 1.15 + (m.titre.length && m.lignes.length ? m.taille * 0.4 : 0) + m.lignes.flat().length * m.taille * 1.2;
  let y = Math.max(MARGE, (hauteur - total) / 2);

  ctx.font = `bold ${tTitre}px ${POLICE}`;
  for (const l of m.titre) { ctx.fillText(l, largeur / 2, y, utile); y += tTitre * 1.15; }
  if (m.titre.length && m.lignes.length) {
    y += m.taille * 0.15;
    ctx.fillRect(MARGE, Math.round(y), utile, 2); // filet sous le titre
    y += m.taille * 0.25;
  }
  ctx.font = `${m.taille}px ${POLICE}`;
  for (const l of m.lignes.flat()) { ctx.fillText(l, largeur / 2, y, utile); y += m.taille * 1.2; }

  return seuiller(ctx, largeur, hauteur);
}

/** Pixels du canvas → points (1 = noir) : luminance sous le seuil (0 à 255). */
export function seuiller(ctx: CanvasRenderingContext2D, largeur: number, hauteur: number, seuil = 140): Point[][] {
  const { data } = ctx.getImageData(0, 0, largeur, hauteur);
  const out: Point[][] = [];
  for (let y = 0; y < hauteur; y++) {
    const r: Point[] = new Array<Point>(largeur);
    for (let x = 0; x < largeur; x++) {
      const i = (y * largeur + x) * 4;
      const a = data[i + 3] / 255;
      // Fond transparent = blanc.
      const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * a + 255 * (1 - a);
      r[x] = lum < seuil ? 1 : 0;
    }
    out.push(r);
  }
  return out;
}

/** Aperçu FIDÈLE : redessine exactement les points qui seront imprimés. */
export function dessinerApercu(canvas: HTMLCanvasElement, image: readonly (readonly Point[])[]) {
  const hauteur = image.length;
  const largeur = image[0]?.length ?? 384;
  canvas.width = largeur;
  canvas.height = Math.max(1, hauteur);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(largeur, Math.max(1, hauteur));
  for (let y = 0; y < hauteur; y++) {
    for (let x = 0; x < largeur; x++) {
      const i = (y * largeur + x) * 4;
      const v = image[y][x] === 1 ? 0 : 255;
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
