import { describe, expect, it } from "vitest";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";
import { elevationEnSvg, elevationMur, elevationsFiche, versEcran, type Primitive } from "./elevation";

const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number | null, extra: Partial<MurSaisie> = {}): MurSaisie => ({ ref, direction, longueur: mm === null ? NON_MESUREE : c(mm), ...extra });
const el = (ref: string, type: ElementSaisie["type"], murRef: string, x: Partial<ElementSaisie> = {}): ElementSaisie => ({
  ref, type, murRef, position: NON_MESUREE, largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, ...x,
});
const fiche = (x: Partial<FicheSaisie> = {}): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: c(2438),
  murs: [mur("m1", "E", 3600), mur("m2", "S", 3000), mur("m3", "O", 3600), mur("m4", "N", 3000)],
  elements: [], ...x,
});
const textes = (p: Primitive[]) => p.filter((q): q is Extract<Primitive, { t: "texte" }> => q.t === "texte").map((q) => q.texte);
const de = (p: Primitive[], role: Primitive["role"]) => p.filter((q) => q.role === role);

describe("élévation d'un mur", () => {
  it("mur simple : contour rectangle, longueur et hauteur cotées", () => {
    const e = elevationMur(fiche(), "m1", { unite: "po" })!;
    expect(e.titre).toBe("1. Mur 1");
    expect(e.schematique).toBe(false);
    const contour = de(e.primitives, "contour")[0];
    expect(contour).toMatchObject({ t: "poly", points: [[0, 0], [3600, 0], [3600, 2438], [0, 2438]] });
    expect(textes(e.primitives)).toContain(`141 3/4"`); // 3600 mm
    expect(textes(e.primitives)).toContain(`96"`); // 2438 mm
    expect(e.manques).toEqual([]);
  });

  it("mur inconnu → null ; mur pas mesuré → schématique, cote « ~ », manque listé", () => {
    expect(elevationMur(fiche(), "zz", { unite: "po" })).toBeNull();
    const e = elevationMur(fiche({ murs: [mur("m1", "E", null)] }), "m1", { unite: "pi-po" })!;
    expect(e.schematique).toBe(true);
    expect(e.longueurMm).toBe(3048);
    expect(textes(e.primitives)).toContain("~10'");
    expect(e.manques.some((m) => /Longueur/.test(m))).toBe(true);
    expect(e.hypotheses.some((h) => /schématiques/.test(h))).toBe(true);
  });

  it("fenêtre : rectangle à l'allège, chaîne de cotes horizontale, allège et hauteur cotées", () => {
    const f = fiche({ elements: [el("f1", "FENETRE", "m1", { position: c(600), largeur: c(900), hauteur: c(1200), hauteurSol: c(900) })] });
    const e = elevationMur(f, "m1", { unite: "cm" })!;
    const r = e.primitives.find((q) => q.t === "rect" && q.ref === "f1");
    expect(r).toMatchObject({ t: "rect", x: 600, y: 900, l: 900, h: 1200, role: "ouverture" });
    expect(r?.pointille).toBeFalsy();
    const t = textes(e.primitives);
    // 600 | 900 | 2100 le long du mur, puis 90 cm d'allège et 120 cm de hauteur.
    expect(t).toEqual(expect.arrayContaining(["60 cm", "90 cm", "210 cm", "120 cm", "360 cm"]));
  });

  it("porte avec sens et cadrage : traits du côté des charnières, cadrage autour", () => {
    const f = fiche({ elements: [el("p1", "PORTE", "m1", { position: c(100), largeur: c(810), hauteur: c(2032), note: "[guide cadrage=70; sens=GAUCHE_TIRANT]" })] });
    const e = elevationMur(f, "m1", { unite: "po" })!;
    const sens = de(e.primitives, "sens");
    expect(sens).toHaveLength(2);
    expect(sens[0]).toMatchObject({ x1: 100, x2: 910 });
    expect(de(e.primitives, "cadrage")[0]).toMatchObject({ x: 30, y: 0, l: 950, h: 2102 });
  });

  it("services : un point à sa hauteur, centres cotés ; hauteur manquante = pointillé + manque", () => {
    const f = fiche({ elements: [
      el("s1", "PRISE", "m1", { position: c(1000), largeur: c(70), hauteurSol: c(450) }),
      el("s2", "DRAIN", "m1", { position: c(2000) }),
    ] });
    const e = elevationMur(f, "m1", { unite: "po" })!;
    const pts = de(e.primitives, "service").filter((q) => q.t === "cercle");
    expect(pts[0]).toMatchObject({ x: 1035, y: 450 });
    expect(pts[0].pointille).toBe(false);
    expect(pts[1].pointille).toBe(true);
    expect(e.manques.some((m) => /Hauteur de « Drain »/.test(m))).toBe(true);
    expect(textes(e.primitives)).toContain("centres");
  });

  it("armoires du bas et du haut : comptoir, dosseret jusqu'au bas des armoires du haut", () => {
    const f = fiche({ elements: [
      el("b", "ARMOIRE_BASSE", "m1", { position: c(0), largeur: c(1800), hauteur: c(876), profondeur: c(610) }),
      el("h", "ARMOIRE_HAUTE", "m1", { position: c(0), largeur: c(1800), hauteur: c(762), hauteurSol: c(1400) }),
    ] });
    const e = elevationMur(f, "m1", { unite: "po" })!;
    expect(de(e.primitives, "comptoir")[0]).toMatchObject({ y: 876, h: 38 });
    expect(de(e.primitives, "dosseret")[0]).toMatchObject({ x: 0, y: 914, l: 1800, h: 486 });
    expect(e.hypotheses.some((h) => /Dosseret/.test(h))).toBe(true);
  });

  it("armoire du haut sans hauteur du bas : 54 po supposés, dessinés en pointillé", () => {
    const f = fiche({ elements: [el("h", "ARMOIRE_HAUTE", "m1", { position: c(0), largeur: c(600), hauteur: c(762) })] });
    const e = elevationMur(f, "m1", { unite: "po" })!;
    expect(e.primitives.find((q) => q.ref === "h")).toMatchObject({ y: 1372, pointille: true });
  });

  it("douche : zone de céramique jusqu'à 84 po", () => {
    const f = fiche({ type: "SALLE_DE_BAIN", elements: [el("d", "DOUCHE", "m1", { position: c(0), largeur: c(1220) })] });
    const e = elevationMur(f, "m1", { unite: "po" })!;
    expect(de(e.primitives, "ceramique")[0]).toMatchObject({ x: 0, y: 0, l: 1220, h: 2134 });
  });

  it("à démolir : mur hachuré ; élément marqué hachuré ; armoires hachurées sur option", () => {
    const f = fiche({
      murs: [mur("m1", "E", 3600, { statut: "A_DEMOLIR" }), mur("m2", "S", 3000), mur("m3", "O", 3600), mur("m4", "N", 3000)],
      elements: [
        el("a", "ARMOIRE_BASSE", "m2", { position: c(0), largeur: c(600) }),
        el("r", "RADIATEUR", "m2", { position: c(1000), largeur: c(600), note: "à démolir" }),
      ],
    });
    const e1 = elevationMur(f, "m1", { unite: "po" })!;
    expect(e1.aDemolir).toBe(true);
    expect(de(e1.primitives, "contour")[0].hachure).toBe(true);
    expect(textes(e1.primitives)).toContain("MUR À DÉMOLIR");
    const e2 = elevationMur(f, "m2", { unite: "po" })!;
    expect(e2.primitives.find((q) => q.ref === "a")?.hachure).toBe(false);
    expect(e2.primitives.find((q) => q.ref === "r")?.hachure).toBe(true);
    const e3 = elevationMur(f, "m2", { unite: "po", armoiresExistantesADemolir: true })!;
    expect(e3.primitives.find((q) => q.ref === "a")?.hachure).toBe(true);
  });

  it("demi-mur : sa hauteur propre, plafond en pointillé", () => {
    const f = fiche({ murs: [mur("m1", "E", 2000, { genre: "DEMI", hauteur: c(1067) }), mur("m2", "S", 3000), mur("m3", "O", 2000), mur("m4", "N", 3000)] });
    const e = elevationMur(f, "m1", { unite: "po" })!;
    expect(de(e.primitives, "contour")[0]).toMatchObject({ points: [[0, 0], [2000, 0], [2000, 1067], [0, 1067]] });
    expect(de(e.primitives, "plafond")[0]).toMatchObject({ y1: 2438, pointille: true });
  });

  it("mur voisin d'un mur nain : profil sous le rampant", () => {
    // Plafond 2438, mur nain de 1219, rampant de 1800 → montée 1219, avancée ≈ 1324.
    const f = fiche({ murs: [mur("m1", "E", 3600, { genre: "NAIN", hauteur: c(1219), rampantMm: 1800 }), mur("m2", "S", 3000), mur("m3", "O", 3600), mur("m4", "N", 3000)] });
    const e = elevationMur(f, "m2", { unite: "po" })!;
    const pts = (de(e.primitives, "contour")[0] as Extract<Primitive, { t: "poly" }>).points;
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[pts.length - 1]).toEqual([0, 1219]);
    expect(pts[pts.length - 2][1]).toBe(2438);
    expect(pts[pts.length - 2][0]).toBeCloseTo(1324, -1);
    // Le mur nain lui-même : rectangle à sa hauteur, rampant écrit.
    const n = elevationMur(f, "m1", { unite: "po" })!;
    expect(textes(n.primitives).some((t) => /Rampant/.test(t))).toBe(true);
  });

  it("poutre : bas = hauteur libre dessous, jusqu'au plafond", () => {
    const f = fiche({ elements: [el("pt", "POUTRE", "m1", { position: c(1000), largeur: c(2000), hauteurSol: c(2134) })] });
    const e = elevationMur(f, "m1", { unite: "po" })!;
    expect(e.primitives.find((q) => q.ref === "pt")).toMatchObject({ t: "rect", y: 2134, h: 304 });
  });

  it("toutes les élévations, dans l'ordre des murs", () => {
    expect(elevationsFiche(fiche(), { unite: "po" }).map((e) => e.murRef)).toEqual(["m1", "m2", "m3", "m4"]);
  });
});

describe("sortie SVG", () => {
  const f = fiche({ elements: [el("f1", "FENETRE", "m1", { position: c(600), largeur: c(900), hauteur: c(1200), hauteurSol: c(900), nom: "Fenêtre <sud>" })] });
  const e = elevationMur(f, "m1", { unite: "po" })!;

  it("chaîne SVG complète, texte échappé, motif de hachures", () => {
    const s = elevationEnSvg(e, { largeurPx: 800 });
    expect(s.startsWith("<svg")).toBe(true);
    expect(s).toContain('width="800"');
    expect(s).toContain("Fenêtre &lt;sud&gt;");
    expect(s).toContain('id="hachure"');
    expect(s).toContain("1. Mur 1");
    expect(s.endsWith("</svg>")).toBe(true);
  });

  it("y vers le bas à l'écran : le plancher est sous le plafond", () => {
    const v = versEcran(e);
    expect(v.y(0)).toBeGreaterThan(v.y(2438));
    expect(v.x(e.cadre.x)).toBe(0);
  });

  it("même entrée → même sortie", () => {
    expect(elevationEnSvg(e)).toBe(elevationEnSvg(elevationMur(f, "m1", { unite: "po" })!));
  });
});
