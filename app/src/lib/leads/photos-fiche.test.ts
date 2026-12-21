import { describe, expect, it } from "vitest";
import { photosParMessage, texteSansMarqueMms } from "./photos-fiche";

const msg = (id: string, heure: string, body: string, direction = "INBOUND") => ({ id, direction, body, createdAt: new Date(`2026-11-26T${heure}Z`) });
const photo = (id: string, heure: string, parTexto = true) => ({ id, nom: `${id}.jpg`, date: `2026-11-26T${heure}Z`, parTexto });

describe("photos du lead dans le fil des textos", () => {
  // Les trois MMS de Sophie Essai du 26 nov. (une photo chacun, à quelques secondes d'écart).
  const messages = [
    msg("a", "21:29:47.723", "Parfait merci"),
    msg("m1", "21:43:37.810", "[1 pièce jointe MMS — voir Twilio]"),
    msg("m2", "21:44:00.433", "[1 pièce jointe MMS — voir Twilio]"),
    msg("m3", "21:44:13.719", "Voici ma cuisine [2 pièces jointes MMS — voir Twilio]"),
    msg("z", "21:44:39.618", "Sommes à l'envers car travaux haha"),
  ];

  it("chaque photo va au dernier MMS reçu avant elle", () => {
    const r = photosParMessage(messages, [photo("p1", "21:43:38.468"), photo("p2", "21:44:01.212"), photo("p3", "21:44:14.441"), photo("p4", "21:44:15.000")]);
    expect(r.get("m1")?.map((p) => p.id)).toEqual(["p1"]);
    expect(r.get("m2")?.map((p) => p.id)).toEqual(["p2"]);
    expect(r.get("m3")?.map((p) => p.id)).toEqual(["p3", "p4"]);
    expect(r.has("a")).toBe(false);
    expect(r.has("z")).toBe(false);
  });

  it("ignore une photo d'une autre origine, trop tardive ou d'avant tout MMS", () => {
    const r = photosParMessage(messages, [photo("equipe", "21:44:02.000", false), photo("tard", "22:30:00.000"), photo("avant", "21:00:00.000")]);
    expect(r.size).toBe(0);
  });

  it("retire la marque « voir Twilio » du texte", () => {
    expect(texteSansMarqueMms("[1 pièce jointe MMS — voir Twilio]")).toBe("");
    expect(texteSansMarqueMms("Voici ma cuisine [2 pièces jointes MMS — voir Twilio]")).toBe("Voici ma cuisine");
    expect(texteSansMarqueMms("Bonjour")).toBe("Bonjour");
  });
});
