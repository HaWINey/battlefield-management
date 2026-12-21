import { describe, expect, it } from "vitest";
import { htDepuisTtc, totalDepuisHt } from "./taxes";

const TPS = 0.05, TVQ = 0.09975;

describe("HT depuis le montant du relevé (TTC)", () => {
  it("sans taxes : HT = TTC", () => {
    expect(htDepuisTtc(5.95, 0, 0)).toEqual({ ht: 5.95, exact: true });
  });
  it("TPS + TVQ : le total recalculé redonne le montant du relevé", () => {
    for (const ttc of [12.3, 37.92, 51.54, 33.07, 14.23, 96.17, 114.98, 1149.75, 210.5, 0.99, 2500]) {
      const { ht, exact } = htDepuisTtc(ttc, TPS, TVQ);
      if (exact) expect(totalDepuisHt(ht, TPS, TVQ)).toBeCloseTo(ttc, 2);
      else expect(Math.abs(totalDepuisHt(ht, TPS, TVQ) - ttc)).toBeLessThanOrEqual(0.011);
      expect(ht).toBeGreaterThan(0);
    }
  });
  it("100 $ HT donne 114,98 $ et se retrouve", () => {
    expect(totalDepuisHt(100, TPS, TVQ)).toBe(114.98);
    expect(htDepuisTtc(114.98, TPS, TVQ)).toEqual({ ht: 100, exact: true });
  });
});
