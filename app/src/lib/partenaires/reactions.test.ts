import { describe, expect, it } from "vitest";
import { estAvisReservation, estReactionImessage } from "./reactions";

describe("estReactionImessage", () => {
  it("reconnaît les réactions iMessage", () => {
    expect(estReactionImessage("a attribué la mention « Adore » à « Merci Louis-Olivier! Prenez le temps de la lire. »")).toBe(true);
    expect(estReactionImessage("a attribué la mention « Aime » à « Bonjour Constantine, ici l'admin »")).toBe(true);
    expect(estReactionImessage("A aimé « Parfait, à demain »")).toBe(true);
    expect(estReactionImessage("Loved “Thanks!”")).toBe(true);
    expect(estReactionImessage("a réagi avec 👍 à « Bonjour »")).toBe(true);
  });
  it("laisse passer les vraies réponses", () => {
    expect(estReactionImessage("D'accord je regarde ça")).toBe(false);
    expect(estReactionImessage("Ça peut m'intéresser")).toBe(false);
    expect(estReactionImessage("J'ai aimé votre message, appelez-moi")).toBe(false);
    expect(estReactionImessage("Liked your message, call me")).toBe(false);
  });
});

describe("estAvisReservation", () => {
  it("avis Zoho Bookings", () => {
    expect(estAvisReservation("Customer Info Name : Alex Admin Email : info@exemple-construction.ca Contact Number : +14185550100 Booking ID : BL-00398 Servi")).toBe(true);
    expect(estAvisReservation(".zb-email-notification-container header{font-weight: bold;}")).toBe(true);
    expect(estAvisReservation("Allô, lundi il était disponible, est-ce que mardi à 10h conviendrait?")).toBe(false);
  });
});
