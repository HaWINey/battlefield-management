import { describe, expect, it } from "vitest";
import { DUREE_CONSOLE_MS, decisionConsole, dureeSupport, motifValide, peutOuvrirConformite, sessionValide } from "./acces";

const T = Date.UTC(2026, 10, 17, 12);

describe("T13.2 / R4 — accès à la console de la plateforme", () => {
  it("SUPER_ADMIN, 2FA active, connecté depuis moins de 8 h → ok", () => {
    expect(decisionConsole({ platformRole: "SUPER_ADMIN", deuxFacteurs: true, connecteLe: T - 3600_000 }, T)).toBe("ok");
  });
  it("ADMIN ou SUPERADMIN d'une entreprise (aucun rôle de plateforme) → refusé", () => {
    expect(decisionConsole({ platformRole: null, deuxFacteurs: true, connecteLe: T }, T)).toBe("refuse");
    expect(decisionConsole({ platformRole: undefined, deuxFacteurs: true, connecteLe: T }, T)).toBe("refuse");
  });
  it("SUPPORT de la plateforme → refusé (console = SUPER_ADMIN)", () => {
    expect(decisionConsole({ platformRole: "SUPPORT", deuxFacteurs: true, connecteLe: T }, T)).toBe("refuse");
  });
  it("2FA inactive → 2fa", () => {
    expect(decisionConsole({ platformRole: "SUPER_ADMIN", deuxFacteurs: false, connecteLe: T }, T)).toBe("2fa");
  });
  it("plus de 8 h depuis la connexion, ou jeton sans heure de connexion → reconnexion", () => {
    expect(decisionConsole({ platformRole: "SUPER_ADMIN", deuxFacteurs: true, connecteLe: T - DUREE_CONSOLE_MS - 1 }, T)).toBe("reconnexion");
    expect(decisionConsole({ platformRole: "SUPER_ADMIN", deuxFacteurs: true, connecteLe: undefined }, T)).toBe("reconnexion");
    expect(decisionConsole({ platformRole: "SUPER_ADMIN", deuxFacteurs: true, connecteLe: T + 3600_000 }, T)).toBe("reconnexion");
  });
  it("pendant une session support : jamais la console", () => {
    expect(decisionConsole({ platformRole: "SUPER_ADMIN", deuxFacteurs: true, connecteLe: T, enSupport: true }, T)).toBe("refuse");
  });
});

describe("R5 — mode Conformité", () => {
  it("SUPER_ADMIN seulement (pas SUPPORT, pas un utilisateur d'entreprise)", () => {
    expect(peutOuvrirConformite("SUPER_ADMIN")).toBe(true);
    expect(peutOuvrirConformite("SUPPORT")).toBe(false);
    expect(peutOuvrirConformite(null)).toBe(false);
  });
  it("session valide : ni terminée ni expirée", () => {
    const m = new Date(T);
    expect(sessionValide({ finLe: null, expireLe: new Date(T + 1000) }, m)).toBe(true);
    expect(sessionValide({ finLe: null, expireLe: new Date(T - 1) }, m)).toBe(false);
    expect(sessionValide({ finLe: new Date(T - 5), expireLe: new Date(T + 1000) }, m)).toBe(false);
    expect(sessionValide(null, m)).toBe(false);
  });
});

describe("R16 — motif et durée", () => {
  it("motif : au moins 5 caractères, espaces normalisés", () => {
    expect(motifValide("  ok ")).toBeNull();
    expect(motifValide(42)).toBeNull();
    expect(motifValide("  aider   le client ")).toBe("aider le client");
  });
  it("durée bornée à 60 min", () => {
    expect(dureeSupport(240)).toBe(60);
    expect(dureeSupport("2")).toBe(5);
    expect(dureeSupport("x")).toBe(30);
    expect(dureeSupport(45)).toBe(45);
  });
});
