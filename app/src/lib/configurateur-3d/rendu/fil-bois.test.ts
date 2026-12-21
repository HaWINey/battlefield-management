import { describe, expect, it } from "vitest";
import { boiteArrondie } from "./geometrie";

describe("fil du bois des façades (QA 2026-12-05)", () => {
  it("les UV tournées échangent u et v (fil horizontal), sans toucher la géométrie d'origine en cache", () => {
    const droit = boiteArrondie(10, 2.5, 0.75, 0.1);
    const tourne = boiteArrondie(10, 2.5, 0.75, 0.1, true);
    expect(tourne).not.toBe(droit);
    expect(boiteArrondie(10, 2.5, 0.75, 0.1)).toBe(droit);
    const a = droit.attributes.uv, b = tourne.attributes.uv;
    expect(b.count).toBe(a.count);
    for (let i = 0; i < a.count; i += 7) { expect(b.getX(i)).toBeCloseTo(a.getY(i)); expect(b.getY(i)).toBeCloseTo(a.getX(i)); }
  });
});
