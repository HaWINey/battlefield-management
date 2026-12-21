import { describe, expect, it } from "vitest";
import { analyserEtage, preparerPiece, type PieceMaison } from "./assemblage";
import { bornesEtage, cadreEtage, rendrePlanEtageSvg } from "./plan-etage-svg";
import { porte, rectangle } from "./fixtures.test-utils";
import type { ElementEtendu } from "./commun";
import type { FicheSaisie } from "../types";

const piece = (id: string, saisie: FicheSaisie, x = 0, rotationDeg = 0): PieceMaison => ({
  id, ficheId: id, nom: saisie.nom, type: saisie.type, etageId: "e1", placement: { xMm: x, yMm: 0, rotationDeg, miroir: false }, locale: preparerPiece(saisie),
});

const battant: ElementEtendu = { ...porte("pa", "m2", 1000), charniere: "DEBUT", ouvreVers: "INTERIEUR" };
const cuisine = rectangle("Cuisine", 3000, 4000, { m1: { statut: "A_DEMOLIR" } }, [battant]);
const salon = rectangle("Salon & séjour", 2000, 4000, { m2: { statut: "A_CONSTRUIRE" } }, [porte("pb", "m4", 2190)]);
const analyse = analyserEtage([piece("a", cuisine), piece("b", salon, 3114)]);
const compte = (svg: string, motif: RegExp) => (svg.match(motif) ?? []).length;

describe("plan d'étage en SVG", () => {
  it("SVG bien formé, avec les noms (échappés) et les aires", () => {
    const svg = rendrePlanEtageSvg(analyse, { unite: "cm", mode: "superpose" });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).toContain("Cuisine");
    expect(svg).toContain("Salon &amp; séjour");
    expect(svg).toContain("12 m² · 129 pi²");
    expect(svg).not.toContain("NaN");
  });

  it("superposé : à démolir en rouge pointillé, à construire en vert", () => {
    const svg = rendrePlanEtageSvg(analyse, { unite: "cm", mode: "superpose" });
    expect(compte(svg, /class="pm-mur pm-mur-demolir"[^>]*stroke="#dc2626"[^>]*stroke-dasharray/g)).toBe(1);
    expect(compte(svg, /class="pm-mur pm-mur-construire"[^>]*stroke="#16a34a"/g)).toBe(1);
  });

  it("avant : pas de mur à construire ; après : pas de mur à démolir", () => {
    const avant = rendrePlanEtageSvg(analyse, { unite: "cm", mode: "avant" });
    expect(avant).toContain("pm-mur-demolir");
    expect(avant).not.toContain("pm-mur-construire");
    const apres = rendrePlanEtageSvg(analyse, { unite: "cm", mode: "apres" });
    expect(apres).not.toContain("pm-mur-demolir");
    expect(apres).toContain("pm-mur-construire");
    expect(apres).toContain("Vue : après");
  });

  it("couleurs et classes paramétrables", () => {
    const svg = rendrePlanEtageSvg(analyse, { unite: "cm", mode: "superpose", couleurs: { murDemolir: "#ff00ff" }, prefixeClasse: "x" });
    expect(svg).toContain('class="x-mur x-mur-demolir"');
    expect(svg).toContain("#ff00ff");
    expect(rendrePlanEtageSvg(analyse, { unite: "cm", mode: "avant", prefixeClasse: "" })).not.toContain("class=");
  });

  it("porte : arc seulement si les pentures et le sens sont connus", () => {
    const svg = rendrePlanEtageSvg(analyse, { unite: "cm", mode: "apres" });
    expect(compte(svg, /pm-arc-porte/g)).toBe(1);
    expect(compte(svg, /class="pm-porte"/g)).toBe(1);
  });

  it("cotes hors tout, échelle graphique et nord facultatif", () => {
    const svg = rendrePlanEtageSvg(analyse, { unite: "cm", mode: "apres", nordDeg: 15 });
    // 165 + 3000 + 114 + 2000 + 165 = 5444 mm.
    expect(svg).toContain("544,4 cm");
    expect(svg).toContain("433 cm");
    expect(svg).toContain("pm-echelle");
    expect(svg).toContain("rotate(15 ");
    expect(rendrePlanEtageSvg(analyse, { unite: "po", mode: "apres" })).toMatch(/\d+ pi</);
    expect(rendrePlanEtageSvg(analyse, { unite: "cm", mode: "apres" })).not.toContain("pm-nord");
    expect(rendrePlanEtageSvg(analyse, { unite: "cm", mode: "apres", cotes: false, echelle: false })).not.toMatch(/pm-cote|pm-echelle"/);
  });

  it("éditeur : pièces repérables, cadre imposé, pièce choisie, repères", () => {
    const cadre = { minX: -5000, minY: -5000, maxX: 15000, maxY: 15000 };
    const svg = rendrePlanEtageSvg(analyse, { unite: "cm", mode: "apres", interactif: true, cadre, pieceSelectionnee: "b", marques: [{ lieu: [100, 100], gravite: "erreur" }] });
    expect(svg).toContain('data-piece="a"');
    expect(svg).toContain('viewBox="-5000 -5000 20000 20000"');
    expect(svg).toContain("pm-piece-choisie");
    expect(svg).toContain("pm-marque");
  });

  it("cadre conseillé : englobe tout le dessin", () => {
    const b = bornesEtage(analyse);
    const c = cadreEtage(analyse);
    expect(c.minX).toBeLessThan(b.minX);
    expect(c.maxY).toBeGreaterThan(b.maxY);
    expect(b.maxX - b.minX).toBe(5444);
  });

  it("étage vide : un plan vide mais valide", () => {
    const svg = rendrePlanEtageSvg(analyserEtage([]), { unite: "cm", mode: "apres" });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).not.toContain("NaN");
  });
});
