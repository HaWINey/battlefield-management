import { describe, expect, it } from "vitest";
import { SQL_ACCENTS, SQL_SANS, analyser, chiffresTelephone, contient, echapperLike, motsDe, rang, simplifier } from "./normaliser";

describe("simplifier", () => {
  it("retire accents et majuscules, développe œ et æ", () => {
    expect(simplifier("Lévesque")).toBe("levesque");
    expect(simplifier("  Rue des   ÉRABLES ")).toBe("rue des erables");
    expect(simplifier("Œuvre Cæsar")).toBe("oeuvre caesar");
    expect(simplifier("Ç'a été façonné")).toBe("c'a ete faconne");
  });
  it("la table SQL de translate() a la même longueur des deux côtés et donne le même résultat que le JS", () => {
    expect([...SQL_ACCENTS].length).toBe([...SQL_SANS].length);
    expect(SQL_SANS.toLowerCase()).toBe(simplifier(SQL_ACCENTS));
  });
});

describe("chiffresTelephone", () => {
  it("10 chiffres, formats variés", () => {
    expect(chiffresTelephone("418 555-1234")).toBe("4185551234");
    expect(chiffresTelephone("(418) 555.1234")).toBe("4185551234");
  });
  it("11 chiffres commençant par 1 : le 1 de tête est retiré", () => {
    expect(chiffresTelephone("+1 418 555 1234")).toBe("4185551234");
    expect(chiffresTelephone("14185551234")).toBe("4185551234");
  });
  it("morceau de numéro (au moins 3 chiffres)", () => {
    expect(chiffresTelephone("418-555")).toBe("418555");
    expect(chiffresTelephone("418")).toBe("418");
    expect(chiffresTelephone("41")).toBeNull();
  });
  it("texte avec des lettres : pas un téléphone", () => {
    expect(chiffresTelephone("SOU-2026-0123")).toBeNull();
    expect(chiffresTelephone("123 rue Principale")).toBeNull();
  });
});

describe("mots, numéros et LIKE", () => {
  it("plusieurs mots simplifiés, sans doublon", () => {
    expect(motsDe("Cuisine CHARLESBOURG cuisine")).toEqual(["cuisine", "charlesbourg"]);
  });
  it("un numéro SOU- reste un seul mot (trouvé tel quel ou par sa fin « 0123 »)", () => {
    expect(motsDe("SOU-2026-0123")).toEqual(["sou-2026-0123"]);
    expect(analyser("FAC-000042")).toEqual({ texte: "fac-000042", mots: ["fac-000042"], chiffres: null });
  });
  it("% et _ tapés ne sont pas des jokers", () => {
    expect(echapperLike("50%_a\\b")).toBe("50\\%\\_a\\\\b");
    expect(contient("a%")).toBe("%a\\%%");
  });
  it("moins de 2 caractères utiles : rien à chercher", () => {
    expect(analyser("a")).toBeNull();
    expect(analyser("   ")).toBeNull();
    expect(analyser(null)).toBeNull();
  });
  it("requête analysée : chiffres de téléphone gardés à part", () => {
    expect(analyser("418 555")).toEqual({ texte: "418 555", mots: ["418", "555"], chiffres: "418555" });
  });
});

describe("rang", () => {
  it("égal > début (ou début d'un mot) > ailleurs", () => {
    expect(rang("Lévesque", "levesque")).toBe(0);
    expect(rang("Lévesque Cuisine", "levesque")).toBe(1);
    expect(rang("Cuisine Lévesque", "leve")).toBe(1);
    expect(rang("Bélevesque", "leve")).toBe(2);
  });
});
