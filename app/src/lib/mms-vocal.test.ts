import { describe, expect, it } from "vitest";
import { contientVocal, libelleVocal, mediasMms, vocalNonFiable } from "./mms-vocal";

describe("mms-vocal", () => {
  it("repère les médias audio du webhook Twilio", () => {
    const p = { NumMedia: "2", MediaUrl0: "https://a/0", MediaContentType0: "image/jpeg", MediaUrl1: "https://a/1", MediaContentType1: "audio/amr" };
    expect(mediasMms(p)).toHaveLength(2);
    expect(contientVocal(p)).toBe(true);
    expect(contientVocal({ NumMedia: "1", MediaUrl0: "x", MediaContentType0: "image/png" })).toBe(false);
    expect(contientVocal({ NumMedia: "0" })).toBe(false);
  });

  it("transcription fiable : utilisable par l'IA", () => {
    const l = libelleVocal({ texte: " Bonjour, rappelle-moi ", fiabilite: 82 }, 65);
    expect(l).toBe("🎤 [Message vocal, transcription automatique — fiabilité 82/100] « Bonjour, rappelle-moi »");
    expect(vocalNonFiable(l)).toBe(false);
  });

  it("sous le seuil, vide ou en échec : jamais de réponse automatique", () => {
    expect(vocalNonFiable(libelleVocal({ texte: "euh", fiabilite: 40 }, 65))).toBe(true);
    expect(vocalNonFiable(libelleVocal({ texte: "", fiabilite: 0 }, 65))).toBe(true);
    expect(vocalNonFiable(libelleVocal(null, 65))).toBe(true);
    expect(vocalNonFiable("Salut [1 pièce jointe MMS — voir Twilio]")).toBe(false);
  });
});
