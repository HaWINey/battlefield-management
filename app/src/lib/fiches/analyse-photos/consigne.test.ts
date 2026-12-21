import { describe, it, expect } from "vitest";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { CUISINE } from "../exemples";
import { construireConsigne, GABARIT_AVEC_MURS, GABARIT_SANS_MURS, TYPES_CUISINE } from "./consigne";

describe("consigne envoyée au modèle", () => {
  it("contient CHAQUE mur de la fiche : numéro, direction, longueur et son état", () => {
    const { utilisateur } = construireConsigne(IDENTITE_OPERATRICE, CUISINE, [{ numero: 1, plan: false }, { numero: 2, plan: true }]);
    CUISINE.murs.forEach((m, i) => {
      expect(utilisateur).toContain(`Mur ${i + 1} : parcouru`);
      expect(utilisateur).toContain(`(${m.direction}), longueur ${m.longueur.mm !== null ? `${m.longueur.mm} mm` : "INCONNUE"}`);
    });
    expect(utilisateur).toContain("Image 2 : PLAN COTÉ");
    expect(utilisateur).toContain("Éléments déjà dans la fiche (ne pas les reproposer)");
  });

  it("fiche avec murs → aucun mur à proposer (lecture seule du plan) ; fiche vide → contour possible", () => {
    const avec = construireConsigne(IDENTITE_OPERATRICE, CUISINE, []).systeme;
    expect(avec).toContain(GABARIT_AVEC_MURS);
    expect(avec).not.toContain("murs_proposes");
    expect(avec).toContain("tu ne proposes AUCUN mur");
    const sans = construireConsigne(IDENTITE_OPERATRICE, { ...CUISINE, murs: [], elements: [] }, []).systeme;
    expect(sans).toContain(GABARIT_SANS_MURS);
    expect(sans).not.toContain("murs_lus_sur_le_plan");
  });

  it("aucun état de mesure demandé au modèle ; seulement des types de cuisine", () => {
    const { systeme } = construireConsigne(IDENTITE_OPERATRICE, CUISINE, []);
    expect(systeme).not.toMatch(/CONFIRMEE|ESTIMEE|"etat"/);
    expect(TYPES_CUISINE).not.toContain("BAIN");
    expect(TYPES_CUISINE).toContain("ARMOIRE_HAUTE");
  });

  it("chaque photo porte le mur qu'elle montre (ou « vue d'ensemble »), avec la règle d'orientation", () => {
    const { systeme, utilisateur } = construireConsigne(IDENTITE_OPERATRICE, CUISINE, [{ numero: 1, plan: false, mur: 2 }, { numero: 2, plan: false, mur: null }, { numero: 3, plan: true }]);
    expect(utilisateur).toMatch(/Image 1 : photo qui montre le mur 2 \(parcouru vers le sud, \d+ mm\) — prise face à ce mur/);
    expect(utilisateur).toContain("Image 2 : photo de la pièce (vue d'ensemble, mur non précisé)");
    expect(utilisateur).toContain("Image 3 : PLAN COTÉ");
    expect(systeme).toContain("son bord GAUCHE est du côté du DÉBUT du mur N");
    // Murs voisins : le coin commun est la FIN du mur précédent et le DÉBUT du mur suivant.
    expect(systeme).toContain("le coin commun avec le mur N est la FIN du mur précédent");
    expect(systeme).toContain("et le DÉBUT du mur suivant");
  });
});
