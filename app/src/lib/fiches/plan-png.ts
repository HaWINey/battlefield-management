/**
 * Plan 2D → image PNG, côté SERVEUR (pour les PDF : react-pdf n'accepte pas une chaîne SVG).
 *
 * Le SVG vient tel quel de rendrePlanCalculeSvg (inchangé) ; on lui donne seulement une taille
 * en pixels sur une COPIE (le SVG d'origine dit width="100%" et un viewBox en millimètres :
 * converti tel quel, il sortirait à plus de 10 000 px de large).
 * Le texte (cotes, numéros, légende) exige une police dans le conteneur : fontconfig +
 * ttf-dejavu (Dockerfile). « Arial, Helvetica, sans-serif » y retombe sur DejaVu Sans.
 */

import sharp from "sharp";

/** Taille en pixels pour une largeur donnée, en gardant les proportions du viewBox. */
export function taillePlan(svg: string, largeurPx: number): { largeur: number; hauteur: number } {
  const vb = /viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/.exec(svg);
  if (!vb) throw new Error("Plan SVG sans viewBox.");
  const [l, h] = [Number(vb[3]), Number(vb[4])];
  if (!(l > 0 && h > 0)) throw new Error("Plan SVG : viewBox invalide.");
  return { largeur: Math.round(largeurPx), hauteur: Math.round((largeurPx * h) / l) };
}

/**
 * Marge de 4 % de chaque côté, sur la COPIE seulement : la police du serveur (DejaVu) est plus
 * large que celle du navigateur, et la fin de la légende (« début du mur ») sortait du cadre.
 */
const MARGE = 0.04;
export function elargirPourImage(svg: string): string {
  return svg.replace(/viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/, (_, x, y, l, h) => {
    const dl = Number(l) * MARGE;
    return `viewBox="${Number(x) - dl} ${y} ${Number(l) + 2 * dl} ${h}"`;
  });
}

/** SVG du plan → PNG sur fond blanc, `largeurPx` de large (1600 px ≈ 16 cm à 254 ppp). */
export async function planPng(svg: string, largeurPx = 1600): Promise<Buffer> {
  const copie = elargirPourImage(svg);
  const { largeur, hauteur } = taillePlan(copie, largeurPx);
  const dimensionne = copie.replace(/^<svg ([^>]*?)width="100%"/, `<svg $1width="${largeur}" height="${hauteur}"`);
  if (dimensionne === copie) throw new Error("Plan SVG : en-tête inattendu (width=\"100%\" absent).");
  return sharp(Buffer.from(dimensionne)).flatten({ background: "#ffffff" }).png({ compressionLevel: 9 }).toBuffer();
}
