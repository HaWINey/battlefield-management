import { describe, expect, it } from "vitest";
import { genreMedia } from "./fichiers";

describe("genreMedia", () => {
  it("reconnaît photos et vidéos par type ou extension", () => {
    expect(genreMedia("image/jpeg", "a.jpg")).toBe("photo");
    expect(genreMedia(null, "IMG_1.HEIC")).toBe("photo");
    expect(genreMedia("video/quicktime", "a.mov")).toBe("video");
    expect(genreMedia(null, "clip.mp4")).toBe("video");
  });
  it("refuse le reste", () => {
    expect(genreMedia("application/pdf", "soumission.pdf")).toBeNull();
    expect(genreMedia(null, "notes.txt")).toBeNull();
  });
});
