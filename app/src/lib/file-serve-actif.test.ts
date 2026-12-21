import { describe, expect, it } from "vitest";
import { typeActifNavigateur } from "./file-serve";

describe("R15 — fichiers actifs jamais servis inline", () => {
  it("R15 — HTML/SVG/XML/JS par type ou par extension", () => {
    expect(typeActifNavigateur("text/html", "a.txt")).toBe(true);
    expect(typeActifNavigateur("image/svg+xml", "logo")).toBe(true);
    expect(typeActifNavigateur("image/jpeg", "piege.html")).toBe(true);
    expect(typeActifNavigateur("application/pdf", "plan.pdf")).toBe(false);
    expect(typeActifNavigateur("image/jpeg", "photo.jpg")).toBe(false);
  });
});
