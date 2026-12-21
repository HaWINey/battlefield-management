import { describe, expect, it } from "vitest";
import { encoderMentions, estEmoji, mentionsDe, morceaux, nettoyerTexte, nomCanal, texteLisible } from "./texte";

const MARC = { id: "cmarc0000001", name: "Marc" };
const MA = { id: "cmarcandre01", name: "Marc-André" };

describe("mentions", () => {
  it("encode le nom le plus long d'abord et seulement en début de mot", () => {
    expect(encoderMentions("@Marc-André et @Marc, courriel a@Marc", [MARC, MA])).toBe(
      "<@cmarcandre01> et <@cmarc0000001>, courriel a@Marc",
    );
  });
  it("ne prend pas un préfixe de nom (@Marcel ≠ @Marc)", () => {
    expect(encoderMentions("@Marcel", [MARC])).toBe("@Marcel");
  });
  it("liste les mentions sans doublon", () => {
    expect(mentionsDe("<@cmarc0000001> <@cmarcandre01> <@cmarc0000001>")).toEqual(["cmarc0000001", "cmarcandre01"]);
  });
  it("rend un texte lisible", () => {
    expect(texteLisible("Salut <@cmarc0000001> et <@cinconnu0001>", new Map([[MARC.id, "Marc"]]))).toBe("Salut @Marc et @quelqu'un");
  });
});

describe("nomCanal", () => {
  it("normalise", () => {
    expect(nomCanal("  #Chantiers  Été 2026 ")).toBe("chantiers-été-2026");
    expect(nomCanal("a__b--c!")).toBe("a-b-c");
  });
  it("refuse vide ou trop long", () => {
    expect(nomCanal("###")).toBeNull();
    expect(nomCanal("x".repeat(41))).toBeNull();
    expect(nomCanal(3)).toBeNull();
  });
});

describe("texte et réactions", () => {
  it("borne la longueur", () => {
    expect(nettoyerTexte("x".repeat(8001))).toBeNull();
    expect(nettoyerTexte("bonjour  \n")).toBe("bonjour");
  });
  it("liste fermée d'emojis", () => {
    expect(estEmoji("👍")).toBe(true);
    expect(estEmoji("<script>")).toBe(false);
  });
  it("découpe liens et mentions, sans ponctuation finale dans le lien", () => {
    expect(morceaux("Voir https://ex.com/a?b=1. Merci <@cmarc0000001>")).toEqual([
      { t: "texte", v: "Voir " },
      { t: "lien", v: "https://ex.com/a?b=1" },
      { t: "texte", v: ". Merci " },
      { t: "mention", id: "cmarc0000001" },
    ]);
  });
});
