import { describe, expect, it } from "vitest";
import { devinerSeparateur, ecrireCsv, lireCsv } from "./csv";

describe("tableaux CSV", () => {
  it("aller-retour exact, y compris guillemets, point-virgules, retours à la ligne et accents", () => {
    const g = [["Matériau", "Qté", "Note"], ['Pavé "Rinox"', "12;5", "ligne 1\nligne 2"], ["Bordure, béton", "", "été"]];
    expect(lireCsv(ecrireCsv(g))).toEqual(g);
  });
  it("écrit pour Excel français : BOM + point-virgule", () => {
    const s = ecrireCsv([["a", "b"]]);
    expect(s.startsWith("﻿")).toBe(true);
    expect(s).toBe("﻿a;b\r\n");
  });
  it("lit aussi les CSV à virgules ou tabulations", () => {
    expect(devinerSeparateur("a,b,c\n1,2,3")).toBe(",");
    expect(lireCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(lireCsv('x,"y, z"\n')).toEqual([["x", "y, z"]]);
  });
  it("complète les lignes courtes et retire les lignes vides de la fin", () => {
    expect(lireCsv("a;b;c\n1")).toEqual([["a", "b", "c"], ["1", "", ""]]);
    expect(ecrireCsv([["a"], [""], [""]])).toBe("﻿a\r\n");
    expect(lireCsv("")).toEqual([[""]]);
  });
});
