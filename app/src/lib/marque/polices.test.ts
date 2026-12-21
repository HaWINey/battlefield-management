import { describe, expect, it } from "vitest";
import { estWoff2, lirePolice, policePermise, urlGoogleFonts } from "./polices";

describe("polices (R22)", () => {
  it("liste fermée, casse tolérée ; fichier « fichier:<id> »", () => {
    expect(policePermise("open  sans")).toBe("Open Sans");
    expect(policePermise("Comic Sans MS")).toBeNull();
    expect(lirePolice("Montserrat")).toEqual({ type: "google", nom: "Montserrat" });
    expect(lirePolice("fichier:cdoc123456789012345678901")).toEqual({ type: "fichier", documentId: "cdoc123456789012345678901" });
    expect(lirePolice("fichier:../x")).toBeNull();
    expect(urlGoogleFonts(["Open Sans", "Inter", "Inter"])).toBe("https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;500;600&family=Inter:wght@400;500;600&display=swap");
    expect(urlGoogleFonts([])).toBeNull();
    expect(estWoff2(Buffer.from("wOF2xxxx"))).toBe(true);
    expect(estWoff2(Buffer.from("wOFFxxxx"))).toBe(false);
  });
});
