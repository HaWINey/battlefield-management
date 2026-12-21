import { describe, expect, it } from "vitest";
import { sansRenvoisImages } from "./images-courriel";

describe("renvois d'images d'un courriel", () => {
  it("remplace les renvois [cid:…] par une mention, sans toucher au reste", () => {
    const t = "[Comptoirs]\nvoici les photos :\n\n[cid:e39306fd-4530@CANP288.PROD.OUTLOOK.COM]\n[cid:8a70573e@CANP288.PROD.OUTLOOK.COM]\n";
    expect(sansRenvoisImages(t)).toBe("[Comptoirs]\nvoici les photos :\n(2 images insérées dans le courriel)");
    expect(sansRenvoisImages("Bonjour [cid:abc123] merci")).toBe("Bonjour merci\n(1 image insérée dans le courriel)");
    expect(sansRenvoisImages("[cid:abc123]")).toBe("(1 image insérée dans le courriel)");
  });
  it("texte sans renvoi : inchangé (y compris les crochets ordinaires)", () => {
    expect(sansRenvoisImages("[Re: Soumission]\nBonjour")).toBe("[Re: Soumission]\nBonjour");
  });
});
