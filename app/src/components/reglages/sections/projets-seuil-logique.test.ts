import { describe, expect, it } from "vitest";
import { erreurSeuil } from "./projets-seuil-logique";

describe("seuil d'écart de marge (Réglages → Projets)", () => {
  it("accepte un nombre dans les bornes, virgule ou point", () => {
    expect(erreurSeuil("5", 1, 50)).toBeNull();
    expect(erreurSeuil("7,5", 1, 50)).toBeNull();
    expect(erreurSeuil(" 2.5 ", 1, 50)).toBeNull();
    expect(erreurSeuil("50", 1, 50)).toBeNull();
  });
  it("refuse vide, texte et hors bornes", () => {
    expect(erreurSeuil("", 1, 50)).toBe("Entre un nombre de points.");
    expect(erreurSeuil("abc", 1, 50)).toBe("Entre un nombre de points.");
    expect(erreurSeuil("0,5", 1, 50)).toBe("Entre 1 et 50 points.");
    expect(erreurSeuil("51", 1, 50)).toBe("Entre 1 et 50 points.");
  });
});
