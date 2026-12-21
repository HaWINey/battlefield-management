import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { reencoderSansMetadonnees } from "./file-serve";

/**
 * BLOQUANT (parcours matériaux lot 4) : les photos montrées aux sous-traitants (et sur les autres pages publiques)
 * ne doivent garder aucune métadonnée de la photo d'origine (EXIF, GPS de la maison du client, appareil).
 */
describe("réencodage des photos publiques", () => {
  it("retire EXIF / GPS / ICC / XMP", async () => {
    const origine = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#c08080" } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Make: "Apple", Model: "iPhone 15", Artist: "Julie Tremblay" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "46/1 48/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "71/1 12/1 0/1" } } })
      .toBuffer();
    const avant = await sharp(origine).metadata();
    expect(avant.exif?.length ?? 0).toBeGreaterThan(0);
    const apres = await sharp(await reencoderSansMetadonnees(origine, 1600)).metadata();
    expect(apres.format).toBe("webp");
    expect(apres.exif).toBeUndefined();
    expect(apres.xmp).toBeUndefined();
    expect(apres.iptc).toBeUndefined();
    expect(apres.icc).toBeUndefined();
  });
});
