import { describe, expect, it } from "vitest";
import { telephoneAffiche } from "./telephone-affiche";

describe("telephoneAffiche", () => {
  it("met tout au format 1-XXX-XXX-XXXX", () => {
    expect(telephoneAffiche("4185550100")).toBe("1-418-555-0100");
    expect(telephoneAffiche("14185557890")).toBe("1-418-555-7890");
    expect(telephoneAffiche("+1 (418) 555-0177")).toBe("1-418-555-0177");
    expect(telephoneAffiche("418 555-0177")).toBe("1-418-555-0177");
  });
  it("laisse le reste tel quel", () => {
    expect(telephoneAffiche("12345")).toBe("12345");
    expect(telephoneAffiche(null)).toBe("");
  });
});
