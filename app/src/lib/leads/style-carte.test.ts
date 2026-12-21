import { describe, expect, it } from "vitest";
import { CLASSE_BIENTOT, CLASSE_RETARD, styleCarte } from "./style-carte";
import { SEUILS_DEFAUT } from "@/lib/tableau-bord/regles";

describe("styleCarte", () => {
  it("carte inchangée sans pastille ou dans les temps", () => {
    expect(styleCarte("NOUVEAU", null)).toEqual({ niveau: null, classe: "", libelle: null });
    expect(styleCarte("GAGNE", { niveau: null, jours: 40, raison: null }).classe).toBe("");
    expect(styleCarte("SOUMISSION", { niveau: "ok", jours: 2, raison: null }).classe).toBe("");
  });

  it("bientôt : liseré orange, sans libellé", () => {
    const s = styleCarte("SOUMISSION", { niveau: "bientot", jours: 8, raison: null });
    expect(s).toEqual({ niveau: "bientot", classe: CLASSE_BIENTOT, libelle: null });
  });

  it("retard : teinte rouge et nombre de jours au-delà du délai", () => {
    // Soumission envoyée : délai par défaut 14 j ; 17 j dans la colonne = 3 j de retard.
    const s = styleCarte("SOUMISSION", { niveau: "retard", jours: 17, raison: "17 j dans l'étape" });
    expect(s.niveau).toBe("retard");
    expect(s.classe).toBe(CLASSE_RETARD);
    expect(s.libelle).toBe("En retard de 3 j");
  });

  it("le jour même où le délai est atteint", () => {
    expect(styleCarte("NOUVEAU", { niveau: "retard", jours: SEUILS_DEFAUT.NOUVEAU!, raison: "1 j dans l'étape" }).libelle).toBe("En retard (délai atteint)");
  });

  it("utilise les délais réglés de l'organisation", () => {
    const seuils = { ...SEUILS_DEFAUT, SOUMISSION: 7 };
    expect(styleCarte("SOUMISSION", { niveau: "retard", jours: 10, raison: "10 j dans l'étape" }, seuils).libelle).toBe("En retard de 3 j");
  });

  it("étapes à date (RDV, rappel) : la raison sert de libellé", () => {
    expect(styleCarte("RDV_BOOKE", { niveau: "retard", jours: 5, raison: "RDV passé depuis 2 j" }).libelle).toBe("En retard : RDV passé depuis 2 j");
    expect(styleCarte("PLUS_TARD", { niveau: "retard", jours: 30, raison: null }).libelle).toBe("En retard");
  });

  it("n'utilise que des couleurs en jetons", () => {
    expect(`${CLASSE_RETARD} ${CLASSE_BIENTOT}`).not.toMatch(/(red|amber|orange|yellow|green|emerald|blue|sky)-\d/);
  });
});
