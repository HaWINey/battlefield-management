import { describe, expect, it } from "vitest";
import * as ancien from "./file";
import * as socle from "@/lib/hors-ligne/file";

describe("ancien chemin du relevé (lib/fiches/hors-ligne)", () => {
  it("ré-exporte exactement le socle commun", () => {
    expect(Object.keys(ancien).sort()).toEqual(Object.keys(socle).sort());
    expect(ancien.vider).toBe(socle.vider);
    expect(ancien.phraseAttente).toBe(socle.phraseAttente);
  });
});
