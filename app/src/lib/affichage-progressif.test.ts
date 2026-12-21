import { describe, expect, it } from "vitest";
import { lotVisible } from "./affichage-progressif";

describe("affichage progressif des longues listes", () => {
  it("rend le premier lot et compte le reste", () => {
    const l = Array.from({ length: 250 }, (_, i) => i);
    expect(lotVisible(l, 100).visibles).toHaveLength(100);
    expect(lotVisible(l, 100).reste).toBe(150);
    expect(lotVisible(l, 300)).toEqual({ visibles: l, reste: 0 });
    expect(lotVisible([], 100)).toEqual({ visibles: [], reste: 0 });
  });
});
