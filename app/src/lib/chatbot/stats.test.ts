import { describe, expect, it } from "vitest";
import { delaisPremiereReponse, mediane, signerOperatrice, statsParCanal, type MessageCbx } from "./stats";

const T0 = Date.parse("2026-11-01T12:00:00Z");
const m = (min: number, messageType: string, senderType: string): MessageCbx => ({
  createdAt: new Date(T0 + min * 60_000).toISOString(),
  messageType,
  senderType,
});

describe("mediane", () => {
  it("vide, impair, pair", () => {
    expect(mediane([])).toBeNull();
    expect(mediane([5, 1, 3])).toBe(3);
    expect(mediane([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("delaisPremiereReponse", () => {
  it("un tour par série de messages clients, bot et humain séparés", () => {
    const msgs = [
      m(0, "incoming", "contact"),
      m(1, "incoming", "contact"),
      m(2, "outgoing", "bot"),
      m(30, "outgoing", "user"),
      m(60, "incoming", "contact"),
      m(70, "outgoing", "user"),
      m(100, "incoming", "contact"),
    ];
    const d = delaisPremiereReponse(msgs, T0);
    expect(d.tous).toEqual([2, 10]);
    expect(d.humains).toEqual([30, 10]);
    expect(d.sansReponse).toBe(1);
  });

  it("ignore les tours commencés avant la période et les activités", () => {
    const msgs = [m(-10, "incoming", "contact"), m(5, "activity", "system"), m(5, "outgoing", "user")];
    expect(delaisPremiereReponse(msgs, T0)).toEqual({ tous: [], humains: [], sansReponse: 0 });
  });
});

describe("statsParCanal", () => {
  it("agrège par canal et total", () => {
    const r = statsParCanal(
      [
        { canal: "messenger", messages: [m(0, "incoming", "contact"), m(4, "outgoing", "bot")] },
        { canal: "instagram", messages: [m(0, "incoming", "contact"), m(8, "outgoing", "user")] },
        { canal: "instagram", messages: [m(-60, "incoming", "contact")] },
      ],
      T0,
    );
    expect(r.messenger).toMatchObject({ conversations: 1, entrants: 1, sortants: 1, sortants_bot: 1, premiere_reponse_mediane_min: 4, premiere_reponse_humaine_mediane_min: null });
    expect(r.instagram).toMatchObject({ conversations: 1, sortants_humain: 1, premiere_reponse_mediane_min: 8 });
    expect(r.total).toMatchObject({ conversations: 2, entrants: 2, sortants: 2, premiere_reponse_mediane_min: 6 });
  });
});

describe("signerOperatrice", () => {
  it("ajoute la signature seulement si absente", () => {
    expect(signerOperatrice("Bonjour!")).toBe("Bonjour!\n\nExemple");
    expect(signerOperatrice("Merci, Exemple")).toBe("Merci, Exemple");
    expect(signerOperatrice("À bientôt\n— Exemple ")).toBe("À bientôt\n— Exemple");
    expect(signerOperatrice("Rosemarie viendra")).toBe("Rosemarie viendra\n\nExemple");
  });
});
