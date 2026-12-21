/**
 * Porte-à-porte, carte : couleurs utilitaires des épingles (plan 18, section 5 « Statuts de porte », ticket T1.5, chantier B).
 *
 * Fonctions PURES, utilisables côté serveur et côté client :
 * - `luminance` / `ratioContraste` : formules WCAG 2.1 ;
 * - `couleurTexteSur(fond)` : noir ou blanc, celui qui contraste le plus (texte d'une bulle, initiales) ;
 * - `assombrir(couleur, part)` / `eclaircir(couleur, part)` : mélange vers le noir ou le blanc ;
 * - `couleurTentatives(base, n)` : « Pas là » plus foncé à chaque tentative (1, 2, 3 et plus).
 * Entrées : « #rgb » ou « #rrggbb » (casse indifférente). Une couleur illisible donne le gris de repli.
 */

export const GRIS_REPLI = "#9ca3af";

type Rgb = [number, number, number];

export function lireHex(couleur: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(couleur.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function versHex([r, g, b]: Rgb): string {
  const x = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0");
  return `#${x(r)}${x(g)}${x(b)}`;
}

/** Luminance relative WCAG (0 = noir, 1 = blanc). */
export function luminance(couleur: string): number {
  const rgb = lireHex(couleur) ?? lireHex(GRIS_REPLI)!;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Ratio de contraste WCAG entre deux couleurs (1 à 21). */
export function ratioContraste(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Noir (#111827) ou blanc (#ffffff) : celui qui contraste le plus avec le fond. */
export function couleurTexteSur(fond: string): "#111827" | "#ffffff" {
  return ratioContraste(fond, "#111827") >= ratioContraste(fond, "#ffffff") ? "#111827" : "#ffffff";
}

function melanger(couleur: string, vers: Rgb, part: number): string {
  const rgb = lireHex(couleur) ?? lireHex(GRIS_REPLI)!;
  const t = Math.max(0, Math.min(1, part));
  return versHex([0, 1, 2].map((i) => rgb[i] + (vers[i] - rgb[i]) * t) as Rgb);
}

/** Mélange vers le noir (`part` de 0 à 1). */
export function assombrir(couleur: string, part: number): string {
  return melanger(couleur, [0, 0, 0], part);
}

/** Mélange vers le blanc (`part` de 0 à 1). */
export function eclaircir(couleur: string, part: number): string {
  return melanger(couleur, [255, 255, 255], part);
}

/**
 * Couleur selon le nombre de tentatives (statut « Pas là ») : 1 = la couleur de base, 2 = 25 % plus foncée,
 * 3 et plus = 45 % plus foncée. 0 ou moins = couleur de base.
 */
export function couleurTentatives(base: string, tentatives: number): string {
  if (tentatives >= 3) return assombrir(base, 0.45);
  if (tentatives === 2) return assombrir(base, 0.25);
  return lireHex(base) ? versHex(lireHex(base)!) : GRIS_REPLI;
}

/**
 * Contour d'une épingle : sombre sur une épingle claire, blanc sur une épingle foncée. En mode plein soleil,
 * toujours noir (le contraste avec un fond de carte délavé par le soleil compte plus que l'esthétique).
 */
export function contourEpingle(fond: string, pleinSoleil: boolean = false): string {
  if (pleinSoleil) return "#000000";
  return luminance(fond) > 0.45 ? "#374151" : "#ffffff";
}
