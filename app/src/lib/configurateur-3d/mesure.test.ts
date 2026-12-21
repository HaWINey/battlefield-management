import { describe, expect, it } from "vitest";
import { distance, mesurer, piPoFraction } from "./mesure";

describe("mesure entre deux points (I2)", () => {
  it("pieds-pouces au quart de pouce", () => {
    expect(piPoFraction(0)).toBe("0 po");
    expect(piPoFraction(0.5)).toBe("½ po");
    expect(piPoFraction(11.9)).toBe("1 pi");
    expect(piPoFraction(40.5)).toBe("3 pi 4 ½ po");
    expect(piPoFraction(36)).toBe("3 pi");
    expect(piPoFraction(36.26)).toBe("3 pi ¼ po");
    expect(piPoFraction(95.8)).toBe("7 pi 11 ¾ po");
  });
  it("distance droite, horizontale et verticale", () => {
    expect(distance([0, 0, 0], [30, 40, 0])).toBe(50);
    const m = mesurer([0, 0, 36], [30, 40, 36]);
    expect(m.texte).toBe("≈ 4 pi 2 po");
    expect(m.detail).toBeNull();
    const v = mesurer([0, 0, 0], [48, 0, 36]);
    expect(v.texte).toBe("≈ 5 pi");
    expect(v.detail).toBe("horizontal 4 pi, vertical 3 pi");
  });
});
