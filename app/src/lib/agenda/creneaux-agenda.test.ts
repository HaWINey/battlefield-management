/** Plan 27 : effet des événements d'agenda et des horaires par personne sur les créneaux proposés aux clients. */
import { describe, expect, it } from "vitest";
import { occupationsPourCandidat, reglesDePersonne } from "@/lib/availability";
import { memeHoraire } from "@/lib/deplacements/calcul";

const conge = { id: "c", source: "agendaEvent", personneId: "assistant" };
const fermeture = { id: "f", source: "agendaEvent", personneId: null };
const rdv = { id: "r", source: "appointment", personneId: "assistant" };

describe("créneaux et agenda d'équipe", () => {
  it("le congé d'Jean bloque ses visites, pas celles de l'admin", () => {
    const pourAdmin = occupationsPourCandidat([conge], "admin").filter((o) => memeHoraire(o.personneId, "admin"));
    const pourAssistant = occupationsPourCandidat([conge], "assistant").filter((o) => memeHoraire(o.personneId, "assistant"));
    expect(pourAdmin).toHaveLength(0);
    expect(pourAssistant).toHaveLength(1);
  });

  it("lead sans personne : un congé personnel ne bloque pas, une fermeture d'équipe oui, un RDV oui (comme avant)", () => {
    expect(occupationsPourCandidat([conge, fermeture, rdv], null).map((o) => o.id)).toEqual(["f", "r"]);
  });

  it("horaire propre à une personne : il remplace celui de l'entreprise pour elle seulement", () => {
    const regles = [
      { id: "e", userId: null },
      { id: "a", userId: "assistant" },
    ];
    expect(reglesDePersonne(regles, "assistant").map((r) => r.id)).toEqual(["a"]);
    expect(reglesDePersonne(regles, "admin").map((r) => r.id)).toEqual(["e"]);
    expect(reglesDePersonne(regles, null).map((r) => r.id)).toEqual(["e"]);
  });
});
