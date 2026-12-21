/**
 * Thème dynamique (module 13 R19, R20, R22) — module PUR : Marque → feuille de style injectée au rendu serveur
 * (`<style>` posé après globals.css, voir components/marque/theme-organisation.tsx).
 *
 * Organisation opératrice (Exemple) : AUCUNE injection — son thème est globals.css, tel quel (rendu identique, test
 * theme.test.ts). Autres organisations : les jetons du thème de Exemple (globals.css) sont recalculés autour de la
 * couleur de la marque — teinte des neutres décalée de la même façon, saturation ramenée à celle de la marque —,
 * puis primaire / accent / anneau / texte sur primaire / texte coloré posés directement (contraste AA, R20).
 * Mode sombre : même dérivation sur le bloc `.dark`. Toutes les valeurs viennent de couleurs hex validées et de
 * noms de polices d'une liste fermée : aucune chaîne libre n'atteint le CSS.
 */
import { hexVersRvb, hexVersTslCss, hexVersRvbCss, rvbVersTsl, tslVersRvb, rvbVersHex, avecLuminosite, texteSur, variantePourTexte } from "./couleurs";
import type { Marque } from "./marque";
import { familleCss, lirePolice, urlGoogleFonts, type GoogleFont } from "./polices";

/** Teinte de référence du thème de Exemple (--primary : 339 64.7% 46.7%). */
const TEINTE_OPERATRICE = 339;
const SATURATION_OPERATRICE = 64.7;

/** Jetons NEUTRES de globals.css (:root) — recalculés autour de la teinte de la marque. */
export const NEUTRES_CLAIR: Record<string, string> = {
  "--background": "336 38.5% 97.5%",
  "--foreground": "290 18.8% 12.5%",
  "--card": "280 23.1% 97.5%",
  "--card-foreground": "290 18.8% 12.5%",
  "--popover": "300 33.3% 98.8%",
  "--popover-foreground": "290 18.8% 12.5%",
  "--secondary": "321.8 33.3% 93.5%",
  "--secondary-foreground": "290 18.8% 12.5%",
  "--muted": "291.4 21.2% 93.5%",
  "--muted-foreground": "288.8 9.8% 32.2%",
  "--border": "294.5 18.6% 88.4%",
  "--input": "291.4 17.9% 84.7%",
};
/** Jetons NEUTRES de globals.css (.dark). */
export const NEUTRES_SOMBRE: Record<string, string> = {
  "--background": "282 41.7% 4.7%",
  "--foreground": "0 0% 100%",
  "--card": "280 17.6% 10%",
  "--card-foreground": "0 0% 100%",
  "--popover": "280 17.6% 10%",
  "--popover-foreground": "0 0% 100%",
  "--secondary": "277.5 20% 15.7%",
  "--secondary-foreground": "0 0% 100%",
  "--muted": "280 17.6% 13.3%",
  "--muted-foreground": "280 7.8% 69.8%",
  "--border": "281.5 14.9% 17.1%",
  "--input": "281.2 14.5% 21.6%",
};

type Tsl = { h: number; s: number; l: number };
const lireTsl = (v: string): Tsl => {
  const [h, s, l] = v.replace(/%/g, "").split(/\s+/).map(Number);
  return { h, s, l };
};
const ecrireTsl = ({ h, s, l }: Tsl) => `${Math.round(h * 10) / 10} ${Math.round(s * 10) / 10}% ${Math.round(l * 10) / 10}%`;

interface Decalage { teinte: number; facteurSaturation: number }

function decalageDe(primaire: string): Decalage {
  const t = rvbVersTsl(hexVersRvb(primaire));
  return { teinte: t.h - TEINTE_OPERATRICE, facteurSaturation: Math.min(1.2, t.s / SATURATION_OPERATRICE) };
}
const tourner = (t: Tsl, d: Decalage): Tsl => ({ h: (((t.h + d.teinte) % 360) + 360) % 360, s: Math.min(100, t.s * d.facteurSaturation), l: t.l });
const tournerHex = (hex: string, d: Decalage) => rvbVersHex(tslVersRvb(tourner(rvbVersTsl(hexVersRvb(hex)), d)));
const tslVersHex = (v: string) => rvbVersHex(tslVersRvb(lireTsl(v)));
const rgba = (hex: string, a: number) => {
  const { r, g, b } = hexVersRvb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};
const rgbAlpha = (hex: string, a: number) => `rgb(${hexVersRvbCss(hex)} / ${a})`;

export interface VariablesTheme { clair: Record<string, string>; sombre: Record<string, string> }

/** Variables CSS d'une marque (organisation non opératrice). */
export function variablesTheme(m: Marque): VariablesTheme {
  const d = decalageDe(m.primaire);
  const clair: Record<string, string> = {};
  for (const [k, v] of Object.entries(NEUTRES_CLAIR)) clair[k] = ecrireTsl(tourner(lireTsl(v), d));
  const fondClair = tslVersHex(clair["--background"]);
  clair["--primary"] = hexVersTslCss(m.primaire);
  clair["--primary-foreground"] = hexVersTslCss(m.texteSurPrimaire);
  clair["--primary-texte"] = hexVersTslCss(variantePourTexte(m.primaire, fondClair));
  clair["--accent"] = hexVersTslCss(m.accent);
  clair["--accent-foreground"] = hexVersTslCss(texteSur(m.accent));
  clair["--ring"] = hexVersTslCss(m.primaire);
  if (m.rayon) clair["--radius"] = m.rayon;
  const ombre = tournerHex("#622a4c", d);
  clair["--verre-ombre"] = `0 20px 50px ${rgba(ombre, 0.1)}`;
  clair["--verre-ombre-survol"] = `0 26px 60px ${rgba(ombre, 0.14)}`;
  clair["--page-degrade"] = `linear-gradient(170deg, ${tournerHex("#fbf6f8", d)} 0%, ${tournerHex("#f2ecf4", d)} 55%, ${tournerHex("#efe9f3", d)} 100%)`;
  clair["--halo-1"] = rgbAlpha(m.accent, 0.154);
  clair["--halo-2"] = rgbAlpha(tournerHex("#9b7bff", d), 0.14);
  clair["--halo-3"] = rgbAlpha(tournerHex("#ffae7a", d), 0.154);
  clair["--jauge"] = `linear-gradient(90deg, ${m.accent}, ${tournerHex("#9b7bff", d)})`;
  // Jetons ajoutés à globals.css (T13.8) à la place des couleurs codées en dur des composants.
  clair["--marque-fonce"] = hexVersRvbCss(tournerHex("#be185d", d));
  clair["--marque-halo"] = hexVersRvbCss(tournerHex("#c026d3", d));
  clair["--marque-lueur"] = hexVersRvbCss(tournerHex("#ec4899", d));
  clair["--bandeau-de"] = hexVersRvbCss(tournerHex("#241c28", d));
  clair["--bandeau-via"] = hexVersRvbCss(tournerHex("#1c1822", d));
  clair["--bandeau-a"] = hexVersRvbCss(tournerHex("#2a1d29", d));

  const sombre: Record<string, string> = {};
  for (const [k, v] of Object.entries(NEUTRES_SOMBRE)) sombre[k] = ecrireTsl(tourner(lireTsl(v), d));
  const fondSombre = tslVersHex(sombre["--background"]);
  const lPrim = rvbVersTsl(hexVersRvb(m.primaire)).l;
  const primSombre = lPrim < 58 ? avecLuminosite(m.primaire, 62) : m.primaire;
  const accSombre = rvbVersTsl(hexVersRvb(m.accent)).l < 58 ? avecLuminosite(m.accent, 62) : m.accent;
  sombre["--primary"] = hexVersTslCss(primSombre);
  sombre["--primary-foreground"] = hexVersTslCss(texteSur(primSombre));
  sombre["--primary-texte"] = hexVersTslCss(variantePourTexte(avecLuminosite(primSombre, 78), fondSombre));
  sombre["--accent"] = hexVersTslCss(accSombre);
  sombre["--accent-foreground"] = hexVersTslCss(texteSur(accSombre));
  sombre["--ring"] = hexVersTslCss(primSombre);
  sombre["--page-degrade"] = `linear-gradient(170deg, ${tournerHex("#0e0711", d)} 0%, ${tournerHex("#0e0711", d)} 100%)`;
  sombre["--halo-1"] = rgbAlpha(accSombre, 0.21);
  sombre["--halo-2"] = rgbAlpha(tournerHex("#7a4dff", d), 0.182);
  sombre["--halo-3"] = rgbAlpha(tournerHex("#ff8a5c", d), 0.112);
  sombre["--jauge"] = `linear-gradient(90deg, ${accSombre}, ${tournerHex("#7a4dff", d)})`;
  return { clair, sombre };
}

const bloc = (sel: string, v: Record<string, string>) => `${sel}{${Object.entries(v).map(([k, x]) => `${k}:${x}`).join(";")}}`;

export interface ThemeOrganisation {
  /** Feuille à injecter (null : organisation opératrice ou rien à changer). */
  css: string | null;
  /** Feuille Google Fonts à charger (<link>), ou null. */
  googleFonts: string | null;
}

/**
 * Feuille de style d'une organisation. `urlPolice(documentId)` : adresse publique d'un .woff2 téléversé.
 * Opératrice : rien (globals.css).
 */
export function themeOrganisation(m: Marque, urlPolice: (documentId: string) => string): ThemeOrganisation {
  if (m.operatrice) return { css: null, googleFonts: null };
  const v = variablesTheme(m);
  const parties = [bloc(":root", v.clair), bloc(".dark", v.sombre)];
  const google: GoogleFont[] = [];
  const famille = (valeur: string | null, nomFichier: string): string | null => {
    const p = lirePolice(valeur);
    if (!p) return null;
    if (p.type === "google") google.push(p.nom);
    else parties.push(`@font-face{font-family:"${nomFichier}";src:url("${urlPolice(p.documentId)}") format("woff2");font-display:swap}`);
    return familleCss(p, nomFichier);
  };
  const texte = famille(m.policeTexte, "marque-texte");
  const titres = famille(m.policeTitres, "marque-titres");
  // html:root (0,1,1) passe devant la classe de next/font (0,1,0) qui pose --font-sans sur <html>.
  if (texte) parties.push(`html:root{--font-sans:${texte}}`);
  if (titres) parties.push(`h1,h2,h3{font-family:${titres}}`);
  return { css: parties.join(""), googleFonts: urlGoogleFonts(google) };
}
