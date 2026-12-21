import { describe, expect, it } from "vitest";
import { MAX_IMAGES, separerImages } from "./images";

describe("images des réponses du connecteur", () => {
  it("laisse intact un résultat sans image", () => {
    const d = { ok: true, liste: [1] };
    expect(separerImages(d)).toEqual({ data: d, images: [] });
    expect(separerImages([1, 2]).images).toEqual([]);
    expect(separerImages(null).images).toEqual([]);
  });
  it("retire les images du texte et garde leurs titres", () => {
    const r = separerImages({ nom: "Rendu", _images: [{ mimeType: "image/jpeg", base64: "AAAA", titre: "Cuisine" }, { mimeType: "image/png", base64: "BBBB" }] });
    expect(r.images).toHaveLength(2);
    expect(r.data).toEqual({ nom: "Rendu", images_jointes: ["Cuisine", "image 2"] });
    expect(JSON.stringify(r.data)).not.toContain("AAAA");
  });
  it("refuse ce qui n'est pas une image et plafonne le nombre", () => {
    const img = { mimeType: "image/jpeg", base64: "A" };
    const r = separerImages({ _images: [{ mimeType: "text/html", base64: "x" }, { mimeType: "image/svg+xml", base64: "x" }, null, ...Array(20).fill(img)] });
    expect(r.images).toHaveLength(MAX_IMAGES);
  });
});
