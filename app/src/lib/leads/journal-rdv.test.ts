import { describe, expect, it } from "vitest";
import { nomActeur, quandRdv, texteJournalRdv } from "./journal-rdv";

const LUN_1_DEC_17H30 = new Date("2026-12-01T22:30:00.000Z");
const MAR_2_DEC_9H = new Date("2026-12-02T14:00:00.000Z");

describe("journal des RDV (qui a annulé quoi, 2026-11-26)", () => {
  it("heure de Québec, lisible", () => {
    expect(quandRdv(LUN_1_DEC_17H30)).toBe("mar. 1 déc. 17 h 30");
    expect(quandRdv(MAR_2_DEC_9H)).toBe("mer. 2 déc. 09 h");
  });

  it("annulation : la date du RDV et QUI", () => {
    expect(texteJournalRdv("annule", { user: { id: "u1", name: "Alex Admin" } }, { avant: LUN_1_DEC_17H30 })).toBe(
      "❌ RDV du mar. 1 déc. 17 h 30 annulé — par Alex Admin",
    );
  });

  it("déplacement et prise, acteur automatique", () => {
    expect(texteJournalRdv("deplace", { par: "l'agent IA (messagerie)" }, { avant: LUN_1_DEC_17H30, apres: MAR_2_DEC_9H }, "calendrier")).toBe(
      "🔁 RDV déplacé du mar. 1 déc. 17 h 30 au mer. 2 déc. 09 h — par l'agent IA (messagerie) (calendrier)",
    );
    expect(texteJournalRdv("pris", { par: "l'IA des textos" }, { apres: MAR_2_DEC_9H })).toBe("📅 RDV pris pour le mer. 2 déc. 09 h — par l'IA des textos");
  });

  it("acteur : nom, sinon courriel, sinon libellé, sinon « inconnu »", () => {
    expect(nomActeur({ user: { id: "u", name: null, email: "a@b.c" } })).toBe("a@b.c");
    expect(nomActeur({})).toBe("inconnu");
  });
});
