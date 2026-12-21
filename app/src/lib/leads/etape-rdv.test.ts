import { describe, expect, it } from "vitest";
import type { LeadStage } from "@prisma/client";
import { donneesRdvBooke, passeARdvBooke } from "./etape-rdv";

describe("rendez-vous pris → étape « RDV booké »", () => {
  it("étapes d'avant la soumission, en pause ou perdues : le lead passe à « RDV booké »", () => {
    for (const s of ["NOUVEAU", "CONTACTE", "APPEL_SANS_REPONSE", "PAS_SUR", "PLUS_TARD", "A_RELANCER", "PERDU"] as LeadStage[]) {
      expect(passeARdvBooke(s)).toBe(true);
      expect(donneesRdvBooke(s).stage).toBe("RDV_BOOKE");
    }
  });

  it("soumission en cours, client actif ou déjà « RDV booké » : l'étape ne bouge pas", () => {
    for (const s of ["RDV_BOOKE", "SOUMISSION_A_FAIRE", "PROPOSITION_3D", "SOUMISSION", "CORRECTION_SOUMISSION", "EN_ATTENTE", "GAGNE", "EN_COURS", "FINI"] as LeadStage[]) {
      expect(passeARdvBooke(s)).toBe(false);
      expect(donneesRdvBooke(s)).toEqual({});
    }
  });

  // Sophie Essai (2026-11-26) : lead « Perdu » qui réécrit et prend un RDV avec l'IA.
  it("un lead « Perdu » qui reprend un rendez-vous : la raison de perte est effacée", () => {
    expect(donneesRdvBooke("PERDU")).toEqual({ stage: "RDV_BOOKE", perduRaison: null, perduNote: null, perduLe: null });
    expect(donneesRdvBooke("PLUS_TARD")).toEqual({ stage: "RDV_BOOKE" });
  });
});
