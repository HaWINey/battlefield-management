import { describe, expect, it, vi } from "vitest";
import { avecDelai, choisirChantierInitial, DelaiDepasse, heureQuebec, messageEchec, pointageDejaFait } from "./pointage-client";

const P = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("chantier présélectionné au pointage (L2B-34)", () => {
  it("prend le chantier du programme du jour d'abord", () => {
    expect(choisirChantierInitial(P, { duJour: "b", dernier: "c" })).toBe("b");
  });
  it("sinon le dernier chantier pointé", () => {
    expect(choisirChantierInitial(P, { duJour: null, dernier: "c" })).toBe("c");
  });
  it("ignore un chantier qui n'est plus dans la liste (fermé depuis)", () => {
    expect(choisirChantierInitial(P, { duJour: "ferme", dernier: "a" })).toBe("a");
    expect(choisirChantierInitial(P, { duJour: "ferme", dernier: "vieux" })).toBe("");
  });
  it("sinon rien : la personne doit choisir (jamais le premier par ordre alphabétique)", () => {
    expect(choisirChantierInitial(P, {})).toBe("");
  });
});

describe("pointage quand le réseau coupe (L2B-30)", () => {
  it("un appel qui ne répond pas est abandonné après le délai", async () => {
    vi.useFakeTimers();
    try {
      const jamais = new Promise<never>(() => {});
      const p = avecDelai(jamais, 1000);
      vi.advanceTimersByTime(1000);
      await expect(p).rejects.toBeInstanceOf(DelaiDepasse);
    } finally {
      vi.useRealTimers();
    }
  });
  it("une réponse à temps passe telle quelle, une erreur aussi", async () => {
    await expect(avecDelai(Promise.resolve({ ok: true }), 1000)).resolves.toEqual({ ok: true });
    await expect(avecDelai(Promise.reject(new TypeError("Failed to fetch")), 1000)).rejects.toBeInstanceOf(TypeError);
  });
  it("message lisible : pas de réseau, ou serveur muet", () => {
    expect(messageEchec(new TypeError("Failed to fetch"))).toBe("Pas de réseau : réessaie.");
    expect(messageEchec(new DelaiDepasse())).toBe("Pas de réseau : réessaie.");
    expect(messageEchec(new Error("x"), false)).toBe("Pas de réseau : réessaie.");
    expect(messageEchec(new Error("500"))).toBe("Le serveur ne répond pas : réessaie.");
  });
  it("un réessai dont le premier essai était passé n'est pas une erreur (jamais de double pointage)", () => {
    expect(pointageDejaFait("Vous êtes déjà poinçonné.")).toBe(true);
    expect(pointageDejaFait("Aucun poinçon actif.")).toBe(true);
    expect(pointageDejaFait("NIP incorrect")).toBe(false);
    expect(pointageDejaFait(undefined)).toBe(false);
  });
  it("heure du toucher en heure de Québec", () => {
    expect(heureQuebec(new Date("2026-12-16T12:02:00Z"))).toBe("7 h 02");
    expect(heureQuebec(new Date("2026-07-16T04:05:00Z"))).toBe("0 h 05");
  });
});
