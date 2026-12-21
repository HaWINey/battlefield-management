import { describe, expect, it } from "vitest";
import type { LigneProposee } from "@/lib/fiches/verifications/commun";
import { ASSEMBLAGES, MATERIAUX } from "./seed-donnees";
import { lignesDepuisVerifications } from "./verifications-lignes";

const l = (code: string, quantite: number, libelle = code): LigneProposee => ({ code, libelle, quantite, unite: "x", raison: `raison ${code}` });

describe("lignes d'estimation depuis les vérifications du relevé", () => {
  it("autonivelant : sacs et surface du plancher ; sans surface, pas de ligne", () => {
    const p = [l("AUTONIVELANT_SAC", 3), l("APPRET_AUTONIVELANT", 1), l("MO_AUTONIVELANT", 3)];
    expect(lignesDepuisVerifications(p, 120).lignes).toEqual([{ assemblyCode: "AUTONIVELANT", mesures: { surface: 120, sacs: 3 }, raisons: ["raison AUTONIVELANT_SAC"] }]);
    const sans = lignesDepuisVerifications(p, null);
    expect(sans.lignes).toEqual([]);
    expect(sans.sansRecette).toHaveLength(3);
  });
  it("armoires : cales et heures regroupées, au moins 1 h", () => {
    const r = lignesDepuisVerifications([l("CALES", 8), l("CALES", 4), l("MO_AJUSTEMENT_ARMOIRES", 1.5), l("MO_CHANTOURNAGE", 1), l("CHANTOURNAGE_COMPTOIR", 1)], 100);
    expect(r.lignes).toEqual([{ assemblyCode: "AJUSTEMENT_ARMOIRES", mesures: { heures: 2.5, cales: 12 }, raisons: expect.any(Array) }]);
    expect(r.sansRecette).toEqual([]);
  });
  it("les fileurs ne deviennent jamais une ligne : rappel de commande chez le fabricant", () => {
    const r = lignesDepuisVerifications([l("FILEUR", 8), l("FILEUR_AJUSTEMENT", 1)], 100);
    expect(r.lignes).toEqual([]);
    expect(r.fileurs).toBe(9);
    expect(r.sansRecette).toEqual([]);
    expect(MATERIAUX.some((m) => /fileur/i.test(m.nom) || /FILEUR/.test(m.code))).toBe(false);
  });
  it("mur : fourrures et ragréage ; ce qui n'a pas de recette est listé", () => {
    const r = lignesDepuisVerifications([l("FOURRURES_MUR", 12), l("RAGREAGE_MUR", 10), l("MO_RAGREAGE", 1), l("MO_DEPLACEMENT_DRAIN", 4, "Déplacer le drain")], 100);
    expect(r.lignes).toEqual([{ assemblyCode: "REDRESSEMENT_MUR", mesures: { heures: 3, longueur: 12, ragreage: 10 }, raisons: expect.any(Array) }]);
    expect(r.sansRecette).toEqual(["Déplacer le drain"]);
  });
  it("chaque recette visée existe au catalogue avec ces paramètres", () => {
    const r = lignesDepuisVerifications([l("AUTONIVELANT_SAC", 1), l("CALES", 1), l("FOURRURES_MUR", 1)], 50);
    for (const x of r.lignes) {
      const a = ASSEMBLAGES.find((y) => y.code === x.assemblyCode);
      expect(a, x.assemblyCode).toBeTruthy();
      for (const cle of Object.keys(x.mesures)) expect(a!.parametres.some((p) => p.cle === cle), `${x.assemblyCode}.${cle}`).toBe(true);
    }
  });
});
