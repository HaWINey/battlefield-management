/**
 * Module 13 R19 : variables CSS calculées de Exemple AVANT / APRÈS (globals.css de main avant la passe :
 * variables-css-operatrice.json) ; jetons ajoutés = mêmes couleurs que les classes qu'ils remplacent ; aucune injection
 * pour Exemple ; thème dérivé (clair + sombre) pour une autre organisation.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import colors from "tailwindcss/colors";
import AVANT from "./variables-css-operatrice.json";
import { IDENTITE_FICTIVE, IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { NEUTRES_CLAIR, NEUTRES_SOMBRE, themeOrganisation, variablesTheme } from "./theme";
import { marqueDepuis, BRANDKIT_OPERATEUR } from "./marque";
import { contraste, hexVersRvbCss, rvbVersHex, tslVersRvb } from "./couleurs";

const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
function bloc(sel: string): Record<string, string> {
  const i = css.indexOf(`${sel} {`);
  const corps = css.slice(i, css.indexOf("\n  }", i)).replace(/\/\*[\s\S]*?\*\//g, "");
  return Object.fromEntries([...corps.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}
const RACINE = bloc("  :root");
const SOMBRE = bloc("  .dark");
const AJOUTS_ETATS = ["success", "warning", "info"].flatMap((n) => ["", "-foreground", "-texte", "-doux", "-bord"].map((x) => `--${n}${x}`)).concat(["--destructive-doux", "--destructive-bord"]);
const AJOUTS = ["--marque-fonce", "--marque-halo", "--marque-lueur", "--bandeau-de", "--bandeau-via", "--bandeau-a", ...AJOUTS_ETATS];

describe("Exemple : variables CSS identiques à avant", () => {
  it(":root et .dark : chaque variable d'avant a la même valeur ; seuls les jetons de T13.8 sont ajoutés", () => {
    for (const [k, v] of Object.entries(AVANT.racine)) expect(RACINE[k], k).toBe(v);
    for (const [k, v] of Object.entries(AVANT.sombre)) expect(SOMBRE[k], k).toBe(v);
    expect(Object.keys(RACINE).filter((k) => !(k in AVANT.racine)).sort()).toEqual([...AJOUTS].sort());
    expect(Object.keys(SOMBRE).filter((k) => !(k in AVANT.sombre)).sort()).toEqual([...AJOUTS_ETATS].sort());
  });
  it("socle de design : texte d'état lisible (AA) sur le fond de page et sur son fond doux, en clair et en sombre", () => {
    const vers = (x: string) => { const [h, s, l] = x.replace(/%/g, "").split(" ").map(Number); return rvbVersHex(tslVersRvb({ h, s, l })); };
    for (const v of [RACINE, SOMBRE]) for (const n of ["success", "warning", "info", "destructive"]) {
      expect(contraste(vers(v[`--${n}-texte`]), vers(v["--background"])), n).toBeGreaterThanOrEqual(4.5);
      expect(contraste(vers(v[`--${n}-texte`]), vers(v[`--${n}-doux`])), `${n} doux`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("jetons ajoutés = couleurs des classes remplacées (to-pink-700, bg-fuchsia-600, rgba(236,72,153), bandeau)", () => {
    expect(RACINE["--marque-fonce"]).toBe(hexVersRvbCss(colors.pink[700]));
    expect(RACINE["--marque-halo"]).toBe(hexVersRvbCss(colors.fuchsia[600]));
    expect(RACINE["--marque-lueur"]).toBe("236 72 153");
    expect(RACINE["--marque-lueur"]).toBe(hexVersRvbCss(colors.pink[500]));
    expect([RACINE["--bandeau-de"], RACINE["--bandeau-via"], RACINE["--bandeau-a"]]).toEqual(["#241c28", "#1c1822", "#2a1d29"].map(hexVersRvbCss));
  });
  it("L11-11 : petits textes du bandeau « poste de commande » (text-encre/NN) lisibles (AA ≥ 4,5:1), clair et sombre", () => {
    // Encre = --foreground posée à l'opacité NN sur le fond réel : carte (+ teinte primaire /7 du dégradé) en clair,
    // les trois arrêts --bandeau-* en sombre ; et sur la tuile (encre /3, /6 au survol) par-dessus.
    const vers = (x: string) => { const [h, s, l] = x.replace(/%/g, "").split(" ").map(Number); return tslVersRvb({ h, s, l }); };
    const rvb = (x: string) => { const [r, g, b] = x.split(" ").map(Number); return { r, g, b }; };
    type C = { r: number; g: number; b: number };
    const melange = (haut: C, bas: C, a: number): C => ({ r: Math.round(haut.r * a + bas.r * (1 - a)), g: Math.round(haut.g * a + bas.g * (1 - a)), b: Math.round(haut.b * a + bas.b * (1 - a)) });
    const encreClair = vers(RACINE["--foreground"]), encreSombre = vers(SOMBRE["--foreground"]);
    const carte = vers(RACINE["--card"]);
    const fondsClair = [carte, melange(vers(RACINE["--primary"]), carte, 0.07)];
    const fondsSombre = ["--bandeau-de", "--bandeau-via", "--bandeau-a"].map((k) => rvb(RACINE[k]));
    const avecTuiles = (fonds: C[], encre: C) => fonds.flatMap((f) => [f, melange(encre, f, 0.03), melange(encre, f, 0.06)]);
    const src = path.resolve(__dirname, "../..");
    const opacites = ["components/poste/bandeau.tsx", "components/poste/tuile-stat.tsx"].flatMap((f) =>
      [...readFileSync(path.join(src, f), "utf8").matchAll(/text-encre\/(\d+)/g)].map((m) => ({ f, a: Number(m[1]) / 100 })));
    expect(opacites.length).toBeGreaterThanOrEqual(4);
    for (const { f, a } of opacites) {
      for (const fond of avecTuiles(fondsClair, encreClair)) expect(contraste(rvbVersHex(melange(encreClair, fond, a)), rvbVersHex(fond)), `${f} encre/${a * 100} (clair)`).toBeGreaterThanOrEqual(4.5);
      for (const fond of avecTuiles(fondsSombre, encreSombre)) expect(contraste(rvbVersHex(melange(encreSombre, fond, a)), rvbVersHex(fond)), `${f} encre/${a * 100} (sombre)`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("le thème recalculé repart des mêmes jetons neutres que globals.css", () => {
    for (const [k, v] of Object.entries(NEUTRES_CLAIR)) expect(RACINE[k], k).toBe(v);
    for (const [k, v] of Object.entries(NEUTRES_SOMBRE)) expect(SOMBRE[k], k).toBe(v);
  });
  it("aucune feuille injectée pour l'organisation opératrice", () => {
    expect(themeOrganisation(IDENTITE_OPERATRICE.marque, () => "x")).toEqual({ css: null, googleFonts: null });
  });
  it("plus aucune couleur de marque codée en dur dans les composants remplacés", () => {
    const src = path.resolve(__dirname, "../..");
    for (const f of ["components/app-shell.tsx", "components/poste/bandeau.tsx", "components/poste/tuile-stat.tsx", "app/(app)/dashboard/page.tsx", "components/chargement-page.tsx", "app/(auth)/login/login-form.tsx", "app/partenaire/cadre.tsx", "app/infolettre/cadre.tsx"]) {
      const code = readFileSync(path.join(src, f), "utf8");
      expect(code, f).not.toMatch(/to-pink-700|bg-fuchsia-600|rgba\(236,72,153|#241c28|#1c1822|#2a1d29/);
    }
  });
});

describe("autre organisation", () => {
  const F = IDENTITE_FICTIVE.marque;
  it("feuille :root + .dark, primaire de la marque, polices de la liste", () => {
    const t = themeOrganisation(F, (d) => `/api/marque/x/police-texte?v=${d}`);
    expect(t.css).toContain(":root{");
    expect(t.css).toContain(".dark{");
    expect(t.css).toContain("--primary:210 60% 33.3%");
    expect(t.css).toContain('html:root{--font-sans:"Inter"');
    expect(t.googleFonts).toBe("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap");
    expect(t.css).not.toMatch(/339 64\.7% 46\.7%|#e0346f|224 52 111/);
  });
  it("R20 : marque jaune pâle → texte noir sur le bouton, texte coloré assombri (AA sur le fond)", () => {
    const m = marqueDepuis({ ...BRANDKIT_OPERATEUR, couleurPrimaire: "#fff3b0", couleurTexteSurPrimaire: "", couleurAccent: null, nuances: null }, { operatrice: false });
    const v = variablesTheme(m);
    expect(v.clair["--primary-foreground"]).toBe("0 0% 0%");
    const vers = (x: string) => { const [h, s, l] = x.replace(/%/g, "").split(" ").map(Number); return rvbVersHex(tslVersRvb({ h, s, l })); };
    expect(contraste(vers(v.clair["--primary-texte"]), vers(v.clair["--background"]))).toBeGreaterThanOrEqual(4.4);
    expect(contraste(vers(v.sombre["--primary-texte"]), vers(v.sombre["--background"]))).toBeGreaterThanOrEqual(4.4);
  });
  it("police inconnue ou fichier invalide : ignorée (rien de libre n'atteint le CSS)", () => {
    const m = marqueDepuis({ ...BRANDKIT_OPERATEUR, policeTexte: "Comic\"}body{", policeTitres: "fichier:../../x" }, { operatrice: false });
    const t = themeOrganisation(m, () => "x");
    expect(t.css).not.toContain("font-sans");
    expect(t.css).not.toContain("@font-face");
    expect(t.googleFonts).toBeNull();
  });
  it("police téléversée : @font-face vers l'adresse fournie", () => {
    const m = marqueDepuis({ ...BRANDKIT_OPERATEUR, policeTexte: "fichier:cdoc123456789012345678901", policeTitres: null }, { operatrice: false });
    const t = themeOrganisation(m, (d) => `/api/marque/o/police-texte?v=${d}`);
    expect(t.css).toContain('@font-face{font-family:"marque-texte";src:url("/api/marque/o/police-texte?v=cdoc123456789012345678901") format("woff2")');
  });
});
