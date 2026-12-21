import { describe, expect, it } from "vitest";
import { MESSAGE_PAUSE, cleProspection, prospectionEnPauseDepuis } from "./pause";

describe("pause de la prospection (L2A-41)", () => {
  it("réglage absent, vide ou illisible → EN PAUSE (décisions de l'admin du 2026-11-16 et du 2026-11-20)", () => {
    expect(prospectionEnPauseDepuis(null)).toBe(true);
    expect(prospectionEnPauseDepuis(undefined)).toBe(true);
    expect(prospectionEnPauseDepuis("")).toBe(true);
    expect(prospectionEnPauseDepuis("pause")).toBe(true);
    expect(prospectionEnPauseDepuis("oui")).toBe(true);
  });
  it("seule la valeur « active » rouvre les nouveaux contacts", () => {
    expect(prospectionEnPauseDepuis("active")).toBe(false);
    expect(prospectionEnPauseDepuis(" Active ")).toBe(false);
  });
  it("clés et messages par domaine", () => {
    expect(cleProspection("partenaires")).toBe("prospection:partenaires");
    expect(cleProspection("sous_traitants")).toBe("prospection:sous_traitants");
    expect(MESSAGE_PAUSE.partenaires).toMatch(/^Prospection en pause/);
    expect(MESSAGE_PAUSE.sous_traitants).toMatch(/relances et réponses/);
  });
});
