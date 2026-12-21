import { describe, expect, it, vi } from "vitest";

// Coordonnées internes fictives : notify-admin les lit à l'import (aucun défaut codé en dur).
vi.hoisted(() => {
  process.env.NOTIFY_ADMIN_PHONE = "+14185550100,+14185550142";
  process.env.NOTIFY_ADMIN_EMAIL = "admin@exemple.ca";
  process.env.NOTIFY_EXTRA_EMAILS = "jean@exemple.ca";
});
import { estAccuseSansAction } from "./accuse";

describe("accusés sans action", () => {
  it("merci, ok, emojis, réactions → pas d'alerte", () => {
    for (const t of ["Merci", "merci!", "Ok merci", "👍", "🙏🙏", "Parfait.", "a attribué la mention « Adore » à « Merci Louis-O »", "Loved “See you Monday”", "Bonne journée!"]) {
      expect(estAccuseSansAction(t), t).toBe(true);
    }
  });
  it("vraie réponse → alerte", () => {
    for (const t of ["Je suis dans ma voiture, rappelez-moi à 17 h", "514-555-0167", "Je suis libre lundi", "A tu de photos de projet déjà réaliser", "Merci, mais c'est combien pour la cuisine?", "Non"]) {
      expect(estAccuseSansAction(t), t).toBe(false);
    }
  });
});

import { estContactInterne } from "@/lib/notify-admin";

describe("contacts internes (aucune relance client)", () => {
  it("numéro et courriel de l'admin / Jean, peu importe le format", () => {
    expect(estContactInterne("+14185550100", null)).toBe(true);
    expect(estContactInterne("(418) 555-0100", null)).toBe(true);
    expect(estContactInterne("418 555-0142", null)).toBe(true);
    expect(estContactInterne(null, "admin@exemple.ca")).toBe(true);
    expect(estContactInterne(null, "admin+essai@exemple.ca")).toBe(true);
    expect(estContactInterne(null, "jean@exemple.ca")).toBe(true);
  });
  it("vrai client → non", () => {
    expect(estContactInterne("+15815550188", "client@videotron.ca")).toBe(false);
    expect(estContactInterne(null, null)).toBe(false);
  });
});
