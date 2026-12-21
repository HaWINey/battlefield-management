import { describe, it, expect } from "vitest";
import { readdirSync } from "node:fs";
import os from "node:os";
import sharp from "sharp";
import { dpiPour, ErreurPdf, lirePdfinfo, pdfEnImages } from "./pdf-images";
import { CUISINE } from "./fiches/exemples";
import { rendrePlanSvg } from "./fiches/plan-svg";
import { planPng } from "./fiches/plan-png";
import { resumePiece } from "./fiches/dossier-resume";
import { rendreDossierPdf } from "./fiches/dossier-pdf";
import { construireScene3d } from "./fiches/scene-3d";
import { FINIS_DEFAUT } from "./fiches/finis";
import { IDENTITE_OPERATRICE } from "./organisation/identites.test.data";

// Exige pdftoppm (poppler-utils, installé dans l'image) et sharp (Node ≥ 20) : exclu sur l'hôte.
async function dossierPdf(): Promise<Buffer> {
  const png = await planPng(rendrePlanSvg(CUISINE, { unite: "cm" }), 800);
  return rendreDossierPdf({
    client: { nom: "Client Test", adresse: "1 rue Test" }, projet: "Rénovation — Cuisine", date: "9 octobre 2026",
    pieces: [resumePiece(CUISINE, "cm")],
    plans: [{ cle: "a", titre: "Cuisine", details: [], png, scene: construireScene3d(CUISINE), finis: FINIS_DEFAUT }],
  }, IDENTITE_OPERATRICE);
}

describe("PDF de plan → images", () => {
  it("résolution : 200 dpi pour un format lettre ; abaissée pour un grand format (≤ 4200 px) ; jamais < 72", () => {
    expect(dpiPour(792)).toBe(200); // lettre 8,5 × 11 po
    expect(dpiPour(36 * 72)).toBe(116); // 24 × 36 po → 4176 px
    expect(dpiPour(100 * 72)).toBe(72);
    expect(lirePdfinfo("Pages:          29\nPage    1 size: 612 x 792 pts (letter)\nPage    2 size: 1728 x 2592 pts\n")).toEqual({ pages: 29, grandCotePts: 2592 });
  });

  it("vrai PDF de plan coté produit par le CRM (dossier de plans) : une image par page, 200 dpi, rien de laissé dans /tmp", async () => {
    const pdf = await dossierPdf();
    const avant = readdirSync(os.tmpdir()).filter((f) => f.startsWith("pdf-images-")).length;
    const pages = await pdfEnImages(pdf);
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
    for (const p of pages) {
      expect([p.largeurPx, p.hauteurPx, p.dpi]).toEqual([1700, 2200, 200]);
      expect((await sharp(p.png).metadata()).format).toBe("png");
      const { channels } = await sharp(p.png).stats();
      expect(channels[0].stdev).toBeGreaterThan(0); // pas une page blanche
    }
    expect(readdirSync(os.tmpdir()).filter((f) => f.startsWith("pdf-images-")).length).toBe(avant);
  });

  it("limite de pages respectée ; un fichier qui n'est pas un PDF est refusé en français", async () => {
    expect((await pdfEnImages(await dossierPdf(), 2)).map((p) => p.page)).toEqual([1, 2]);
    await expect(pdfEnImages(Buffer.from("pas un pdf"))).rejects.toThrow(new ErreurPdf("Ce fichier n'est pas un PDF."));
  });
});
