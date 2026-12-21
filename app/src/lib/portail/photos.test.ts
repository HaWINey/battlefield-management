import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { estPdf, formatImage, nomPhoto, preparerPhoto, preparerPiece, TAILLE_MAX_PHOTO } from "./photos";

const png = () => sharp({ create: { width: 40, height: 30, channels: 3, background: "#d04c6c" } }).png().toBuffer();

describe("photos venues du portail", () => {
  it("reconnaît le format au CONTENU, pas au nom", async () => {
    expect(formatImage(await png())).toBe("png");
    expect(formatImage(Buffer.from("<html>pas une image</html>"))).toBeNull();
    expect(formatImage(Buffer.from("%PDF-1.7"))).toBeNull();
    expect(estPdf(Buffer.from("%PDF-1.7 …"))).toBe(true);
    expect(estPdf(Buffer.from("PK\x03\x04"))).toBe(false);
  });

  it("ré-encode en JPEG et retire les métadonnées (GPS compris)", async () => {
    const avecExif = await sharp(await png())
      .withExif({ IFD0: { Copyright: "secret", ImageDescription: "position 46.8,-71.2" } })
      .jpeg()
      .toBuffer();
    expect((await sharp(avecExif).metadata()).exif).toBeDefined();
    const r = await preparerPhoto(avecExif);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(formatImage(r.jpeg)).toBe("jpeg");
    expect((await sharp(r.jpeg).metadata()).exif).toBeUndefined();
  });

  it("refuse ce qui n'est pas une photo, un fichier vide ou trop lourd", async () => {
    expect((await preparerPhoto(Buffer.from("#!/bin/sh\nrm -rf /"))).ok).toBe(false);
    expect((await preparerPhoto(Buffer.alloc(0))).ok).toBe(false);
    const gros = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(TAILLE_MAX_PHOTO)]);
    expect((await preparerPhoto(gros)).ok).toBe(false);
    // Signature JPEG mais contenu bidon : illisible → refus (pas d'exception).
    expect((await preparerPhoto(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from("bidon")]))).ok).toBe(false);
  });

  it("pièce de conformité : PDF gardé, image ré-encodée, le reste refusé", async () => {
    const pdf = await preparerPiece(Buffer.from("%PDF-1.4\n%…"));
    expect(pdf.ok && pdf.type).toBe("application/pdf");
    const img = await preparerPiece(await png());
    expect(img.ok && img.type).toBe("image/jpeg");
    expect((await preparerPiece(Buffer.from("PK\x03\x04zip"))).ok).toBe(false);
  });

  it("nom affiché propre, toujours en .jpg", () => {
    expect(nomPhoto("IMG_1234.HEIC")).toBe("IMG_1234.jpg");
    expect(nomPhoto("../../etc/passwd")).toBe("passwd.jpg");
    expect(nomPhoto("<script>.png")).toBe("script.jpg");
  });
});
