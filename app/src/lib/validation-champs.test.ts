import { describe, expect, it } from "vitest";
import { z } from "zod";
import { courrielFacultatif } from "./validation-champs";

const s = z.object({ email: courrielFacultatif() });

describe("courrielFacultatif", () => {
  it("vide, absent ou valide → accepté (espaces retirés)", () => {
    expect(s.safeParse({ email: "" }).success).toBe(true);
    expect(s.safeParse({}).success).toBe(true);
    expect(s.safeParse({ email: "  jean@exemple.ca " })).toEqual({ success: true, data: { email: "jean@exemple.ca" } });
  });
  it("invalide → « Courriel invalide » (plus « Invalid input »)", () => {
    const r = s.safeParse({ email: "jean@exemple" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Courriel invalide");
  });
});
