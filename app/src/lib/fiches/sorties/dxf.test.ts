import { describe, expect, it } from "vitest";
import type { FicheSaisie, Mesure } from "../types";
import { NON_MESUREE } from "../types";
import { CUISINE } from "../exemples";
import { calculerPlan } from "../geometrie";
import { arcDeMur } from "../forme";
import { exporterDxf, texteDxf } from "./dxf";

const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });

/** Lecteur DXF minimal : paires (code, valeur) → sections et entités avec leurs codes. */
function lireDxf(texte: string) {
  const l = texte.split(/\r?\n/);
  if (l[l.length - 1] === "") l.pop();
  expect(l.length % 2).toBe(0);
  const paires: [number, string][] = [];
  for (let i = 0; i < l.length; i += 2) paires.push([Number(l[i].trim()), l[i + 1]]);
  const entites: { type: string; codes: Map<number, string[]> }[] = [];
  const sections: string[] = [];
  let dansEntites = false;
  for (let i = 0; i < paires.length; i++) {
    const [c, v] = paires[i];
    if (c === 0 && v === "SECTION") { sections.push(paires[i + 1][1]); dansEntites = paires[i + 1][1] === "ENTITIES"; continue; }
    if (c === 0 && v === "ENDSEC") { dansEntites = false; continue; }
    if (dansEntites && c === 0) entites.push({ type: v, codes: new Map() });
    else if (dansEntites && entites.length) {
      const e = entites[entites.length - 1];
      e.codes.set(c, [...(e.codes.get(c) ?? []), v]);
    }
  }
  const n = (e: (typeof entites)[number], c: number) => Number(e.codes.get(c)![0]);
  const s = (e: (typeof entites)[number], c: number) => e.codes.get(c)?.[0] ?? "";
  return { paires, sections, entites, n, s };
}

describe("exporterDxf", () => {
  it("fichier R12 complet : en-tête, calques, entités, EOF ; unités en mm", () => {
    const dxf = exporterDxf(CUISINE);
    const { paires, sections, entites } = lireDxf(dxf);
    expect(sections).toEqual(["HEADER", "TABLES", "ENTITIES"]);
    expect(paires[paires.length - 1]).toEqual([0, "EOF"]);
    const i = paires.findIndex(([c, v]) => c === 9 && v === "$ACADVER");
    expect(paires[i + 1]).toEqual([1, "AC1009"]);
    const u = paires.findIndex(([c, v]) => c === 9 && v === "$INSUNITS");
    expect(paires[u + 1]).toEqual([70, "4"]);
    const calques = paires.filter(([c], k) => c === 2 && paires[k - 1]?.[1] === "LAYER").map(([, v]) => v);
    expect(calques).toEqual(["MURS", "OUVERTURES", "ELEMENTS", "COTES", "TEXTES"]);
    // Toutes les entités sont sur un calque déclaré.
    for (const e of entites) expect(calques).toContain(e.codes.get(8)![0]);
    expect(dxf).toContain("\r\n");
    // Rien que de l'ASCII (accents échappés).
    expect(/^[\x00-\x7f]*$/.test(dxf)).toBe(true);
  });

  it("relu, chaque mur a sa longueur exacte en mm (Y inversé, sans effet sur les longueurs)", () => {
    const dxf = exporterDxf(CUISINE);
    const { entites, n, s } = lireDxf(dxf);
    const murs = entites.filter((e) => e.type === "LINE" && s(e, 8) === "MURS");
    const longueurs = murs.map((e) => Math.round(Math.hypot(n(e, 11) - n(e, 10), n(e, 21) - n(e, 20))));
    expect(longueurs).toEqual(calculerPlan(CUISINE).murs.map((m) => Math.round(m.longueurMm)));
    expect(longueurs).toEqual([1360, 980, 1850, 2990, 3210, 3970]);
    // Le premier mur part de l'origine vers l'est ; le deuxième descend (Y négatif en DXF).
    expect([n(murs[0], 10), n(murs[0], 20), n(murs[0], 11), n(murs[0], 21)]).toEqual([0, 0, 1360, 0]);
    expect(n(murs[1], 21)).toBe(-980);
  });

  it("cotes dessinées : une valeur par mur mesuré, « ~ » si estimée ; ouvertures sur leur calque", () => {
    const { entites, s } = lireDxf(exporterDxf(CUISINE));
    const cotes = entites.filter((e) => e.type === "TEXT" && s(e, 8) === "COTES").map((e) => s(e, 1));
    for (const v of ["1360", "980", "1850", "~2990", "3210", "3970"]) expect(cotes).toContain(v);
    expect(cotes).toContain("1130"); // largeur de la fenêtre
    expect(entites.filter((e) => s(e, 8) === "OUVERTURES").length).toBeGreaterThan(0);
    expect(entites.filter((e) => s(e, 8) === "ELEMENTS").length).toBeGreaterThan(0);
    // Un mur non mesuré n'a pas de cote.
    const sansMesure: FicheSaisie = { ...CUISINE, murs: CUISINE.murs.map((m, i) => (i === 0 ? { ...m, longueur: NON_MESUREE } : m)) };
    const c2 = lireDxf(exporterDxf(sansMesure)).entites.filter((e) => e.type === "TEXT" && s(e, 8) === "COTES").map((e) => s(e, 1));
    expect(c2).not.toContain("1360");
  });

  it("mur courbe : un ARC qui passe par les deux coins, de la bonne longueur", () => {
    const piece: FicheSaisie = {
      type: "SALON", nom: "Salon", hauteurPlafond: C(2438), elements: [],
      murs: [
        { ref: "m1", direction: "E", longueur: C(4000), flecheMm: 500 },
        { ref: "m2", direction: "S", longueur: C(3000) },
        { ref: "m3", direction: "O", longueur: C(4000) },
        { ref: "m4", direction: "N", longueur: C(3000) },
      ],
    };
    const { entites, n, s } = lireDxf(exporterDxf(piece));
    const arcs = entites.filter((e) => e.type === "ARC" && s(e, 8) === "MURS");
    expect(arcs).toHaveLength(1);
    const a = arcs[0];
    const [cx, cy, r, de, fin] = [n(a, 10), n(a, 20), n(a, 40), n(a, 50), n(a, 51)];
    const pt = (deg: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
    const extremites = [pt(de), pt(fin)].map((p) => p.map((v) => Math.round(v) + 0));
    expect(extremites).toEqual(expect.arrayContaining([[0, 0], [4000, 0]]));
    // Bombé vers l'extérieur (le nord : Y positif en DXF) : le sommet est à +500.
    const balayage = ((fin - de + 360) % 360) * (Math.PI / 180);
    expect(Math.round(r * balayage)).toBe(Math.round(arcDeMur(4000, 500).longueurMm));
    const milieu = pt(de + ((fin - de + 360) % 360) / 2);
    expect(Math.round(milieu[1])).toBe(500);
    expect(entites.filter((e) => e.type === "LINE" && s(e, 8) === "MURS")).toHaveLength(3);
  });

  it("titre neutre et accents échappés", () => {
    expect(texteDxf("Îlot")).toBe("\\U+00CElot");
    const { entites, s } = lireDxf(exporterDxf(CUISINE, { titre: "Cuisine" }));
    expect(entites.some((e) => e.type === "TEXT" && s(e, 1) === "Cuisine")).toBe(true);
  });
});
