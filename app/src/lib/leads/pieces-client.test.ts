import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));
vi.mock("@/lib/reglages", () => ({ reglagesOrg: vi.fn() }));
vi.mock("@/lib/storage", () => ({ nouvelleCle: vi.fn(), stockage: vi.fn() }));
import { estNoteUtile } from "./pieces-client";

describe("notes du client rangées dans la fiche", () => {
  it("garde les descriptions de projet, pas les « ok », les réactions ni le formulaire Facebook", () => {
    expect(estNoteUtile("J'ai eu un dégât d'eau cet été et mon plancher sera refait début décembre")).toBe(true);
    expect(estNoteUtile("Oui")).toBe(false);
    expect(estNoteUtile("Merci beaucoup!")).toBe(false);
    expect(estNoteUtile("a attribué la mention « Aime » à « Oui »")).toBe(false);
    expect(estNoteUtile("Hello! I filled out your form and would like to know more about your business.")).toBe(false);
  });
});
