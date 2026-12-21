import { describe, expect, it } from "vitest";
import type { LeadStage } from "@prisma/client";
import { passeAProposition3D } from "./etape-proposition";

describe("plan 3D / planche envoyés → « Proposition 3D »", () => {
  it("depuis RDV booké ou Soumission à faire : le lead avance", () => {
    for (const s of ["RDV_BOOKE", "SOUMISSION_A_FAIRE"] as LeadStage[]) expect(passeAProposition3D(s)).toBe(true);
  });
  it("ailleurs (déjà en soumission, en pause, perdu, client) : jamais de recul ni de saut", () => {
    for (const s of ["NOUVEAU", "CONTACTE", "PROPOSITION_3D", "SOUMISSION", "CORRECTION_SOUMISSION", "EN_ATTENTE", "PAS_SUR", "PLUS_TARD", "A_RELANCER", "GAGNE", "EN_COURS", "FINI", "PERDU"] as LeadStage[]) {
      expect(passeAProposition3D(s)).toBe(false);
    }
  });
});
