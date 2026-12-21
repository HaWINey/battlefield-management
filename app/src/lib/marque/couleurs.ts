/**
 * Couleurs (module 13 §7, R19/R20) — module PUR : conversions hex ↔ RVB ↔ TSL, contraste WCAG 2.1, mélanges.
 * Aucune dépendance (utilisé par le thème, les palettes des gabarits et la page /parametres/marque).
 */
export type Rvb = { r: number; g: number; b: number };
export type Tsl = { h: number; s: number; l: number };

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** « #ABC » / « abc » / « #aabbcc » → « #aabbcc » (minuscules) ; invalide → null. */
export function normaliserHex(v: string | null | undefined): string | null {
  if (!v) return null;
  const m = HEX.exec(v.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

/** « #ffffff » → « #fff » quand c'est possible (gabarits HTML : même texte qu'avant pour le blanc et le noir). */
export function hexCourt(hex: string): string {
  const h = normaliserHex(hex) ?? hex;
  return /^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/.test(h) ? `#${h[1]}${h[3]}${h[5]}` : h;
}

export function hexVersRvb(hex: string): Rvb {
  const h = normaliserHex(hex);
  if (!h) throw new Error(`Couleur invalide : ${hex}`);
  return { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) };
}

const borne = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
export function rvbVersHex({ r, g, b }: Rvb): string {
  return `#${[r, g, b].map((v) => borne(v).toString(16).padStart(2, "0")).join("")}`;
}

export function rvbVersTsl({ r, g, b }: Rvb): Tsl {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h *= 60;
  return { h, s: s * 100, l: l * 100 };
}

export function tslVersRvb({ h, s, l }: Tsl): Rvb {
  const S = Math.max(0, Math.min(100, s)) / 100, L = Math.max(0, Math.min(100, l)) / 100;
  const k = (n: number) => (n + ((((h % 360) + 360) % 360) / 30)) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: borne(f(0) * 255), g: borne(f(8) * 255), b: borne(f(4) * 255) };
}

const arrondi1 = (v: number) => Math.round(v * 10) / 10;
/** Format des variables du thème shadcn : « 339 64.7% 46.7% » (sans hsl()). */
export function hexVersTslCss(hex: string): string {
  const { h, s, l } = rvbVersTsl(hexVersRvb(hex));
  return `${arrondi1(h)} ${arrondi1(s)}% ${arrondi1(l)}%`;
}
/** Triplet « r g b » (variables utilisées par rgb(var(--x) / <alpha>) de Tailwind). */
export function hexVersRvbCss(hex: string): string {
  const { r, g, b } = hexVersRvb(hex);
  return `${r} ${g} ${b}`;
}

/** Mélange : t = 0 → a, t = 1 → b (composantes RVB, arrondi à l'entier). */
export function melanger(a: string, b: string, t: number): string {
  const A = hexVersRvb(a), B = hexVersRvb(b);
  return rvbVersHex({ r: A.r + (B.r - A.r) * t, g: A.g + (B.g - A.g) * t, b: A.b + (B.b - A.b) * t });
}
export const eclaircir = (hex: string, t: number) => melanger(hex, "#ffffff", t);
export const assombrir = (hex: string, t: number) => melanger(hex, "#000000", t);

/** Teinte TSL remplacée (luminosité donnée), saturation gardée. */
export function avecLuminosite(hex: string, l: number, s?: number): string {
  const t = rvbVersTsl(hexVersRvb(hex));
  return rvbVersHex(tslVersRvb({ h: t.h, s: s ?? t.s, l }));
}

// ─── Contraste WCAG 2.1 ─────────────────────────────────────────────────────────────────────────
function canal(c: number): number {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
export function luminanceRelative(hex: string): number {
  const { r, g, b } = hexVersRvb(hex);
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}
export function contraste(a: string, b: string): number {
  const la = luminanceRelative(a), lb = luminanceRelative(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Seuil AA pour du texte courant. */
export const SEUIL_AA = 4.5;

/** R20 : texte posé sur la couleur (bouton primaire) — blanc ou noir, celui qui contraste le plus. */
export function texteSur(fond: string): "#ffffff" | "#000000" {
  return contraste(fond, "#ffffff") >= contraste(fond, "#000000") ? "#ffffff" : "#000000";
}

/**
 * R20 : variante de la couleur lisible en texte (liens) sur `fond` (blanc par défaut) : la couleur elle-même si
 * elle passe AA, sinon assombrie (ou éclaircie sur fond sombre) pas à pas jusqu'à AA.
 */
export function variantePourTexte(couleur: string, fond = "#ffffff"): string {
  const hex = normaliserHex(couleur) ?? "#000000";
  if (contraste(hex, fond) >= SEUIL_AA) return hex;
  const versNoir = luminanceRelative(fond) > 0.5;
  for (let t = 0.05; t <= 1.0001; t += 0.05) {
    const c = versNoir ? assombrir(hex, t) : eclaircir(hex, t);
    if (contraste(c, fond) >= SEUIL_AA) return c;
  }
  return versNoir ? "#000000" : "#ffffff";
}

export interface DiagnosticContraste {
  texteSurPrimaire: "#ffffff" | "#000000";
  ratioTexteSurPrimaire: number;
  /** La couleur primaire passe AA comme texte sur fond blanc. */
  primaireLisibleSurBlanc: boolean;
  ratioPrimaireSurBlanc: number;
  /** Couleur des liens et du texte coloré (primaire, ou variante assombrie). */
  lien: string;
  avertissements: string[];
}

/** Diagnostic R20 affiché dans l'aperçu. */
export function diagnostiquerContraste(primaire: string): DiagnosticContraste {
  const p = normaliserHex(primaire) ?? "#000000";
  const texteSurPrimaire = texteSur(p);
  const ratioTexteSurPrimaire = contraste(p, texteSurPrimaire);
  const ratioPrimaireSurBlanc = contraste(p, "#ffffff");
  const primaireLisibleSurBlanc = ratioPrimaireSurBlanc >= SEUIL_AA;
  const lien = variantePourTexte(p, "#ffffff");
  const avertissements: string[] = [];
  if (!primaireLisibleSurBlanc) {
    avertissements.push(
      `La couleur primaire est peu lisible en texte sur fond blanc (contraste ${ratioPrimaireSurBlanc.toFixed(2)}:1, minimum 4,5:1) : les liens et le texte coloré utiliseront ${lien}.`,
    );
  }
  if (ratioTexteSurPrimaire < SEUIL_AA) {
    avertissements.push(
      `Le texte des boutons (${texteSurPrimaire === "#ffffff" ? "blanc" : "noir"}) contraste peu avec la couleur primaire (${ratioTexteSurPrimaire.toFixed(2)}:1).`,
    );
  }
  return { texteSurPrimaire, ratioTexteSurPrimaire, primaireLisibleSurBlanc, ratioPrimaireSurBlanc, lien, avertissements };
}
