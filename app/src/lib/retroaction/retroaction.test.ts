import { describe, expect, it } from "vitest";
import { urlSignalee } from "./retroaction";

describe("rétroaction (module 13 R26)", () => {
  it("page signalée : chemin du site seulement, jamais une URL externe", () => {
    expect(urlSignalee("/devis/abc?onglet=2")).toBe("/devis/abc?onglet=2");
    expect(urlSignalee("https://ailleurs.invalid/piege?x=1")).toBe("/piege?x=1");
    expect(urlSignalee(null)).toBe("/");
    expect(urlSignalee("/" + "a".repeat(2000)).length).toBe(1000);
  });
});
