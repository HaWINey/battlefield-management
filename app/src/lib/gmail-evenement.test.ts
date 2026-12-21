/**
 * L2A-12 — mise à jour d'un événement Google : seuls les champs fournis partent (avant : description et lieu effacés,
 * titre « Visite soumission » forcé à chaque déplacement).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { corpsMajEvenement } from "@/lib/gmail";

describe("corpsMajEvenement", () => {
  it("nouvelle heure seulement : ni titre, ni description, ni lieu", () => {
    const start = new Date("2026-11-12T19:00:00Z");
    expect(corpsMajEvenement({ start, durationMin: 15 })).toEqual({
      start: { dateTime: "2026-11-12T19:00:00.000Z", timeZone: "America/Toronto" },
      end: { dateTime: "2026-11-12T19:15:00.000Z", timeZone: "America/Toronto" },
    });
  });
  it("rien de fourni = rien à envoyer ; un lieu vide est envoyé tel quel (appel)", () => {
    expect(corpsMajEvenement({})).toEqual({});
    expect(corpsMajEvenement({ summary: "📞 Appel — Julie", location: "" })).toEqual({ summary: "📞 Appel — Julie", location: "" });
  });
});
