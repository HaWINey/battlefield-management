/**
 * Audit 2e organisation (M18) : taux horaire, repas, frais fixes et majoration de la soumission IA viennent de la
 * POLITIQUE DE PRIX de l'organisation. Garde-fou de Exemple : sur 5 estimations types, l'ANCIEN calcul (65 $/h, 30 $,
 * frais fixes du type, majoration passée) et le NOUVEAU (chemin de Exemple, et chemin « politique » nourri avec la
 * politique de Exemple) donnent les MÊMES montants, au cent près.
 */
import { describe, expect, it } from "vitest";
import { MARKUP, calculerCout, coutLocation, fraisFixesPour, tauxFraisFixes, type EstimationDetail } from "./soumission-pricing";
import { normaliser, prixDePolitique, tauxPourOption } from "./soumission-estimate";
import { POLITIQUES } from "./estimate/seed-donnees";

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Calcul d'AVANT la correction, recopié tel quel (constantes 65 $/h et 30 $/jour en dur). */
function ancienCalcul(d: EstimationDetail, markup: number) {
  const coutMo = r2(d.mainOeuvre.employes * d.mainOeuvre.jours * d.mainOeuvre.heuresParJour * 65);
  const repas = r2(d.mainOeuvre.employes * d.mainOeuvre.jours * 30);
  const coutEquipement = r2(d.equipement.reduce((s, e) => s + coutLocation(e.nom, e.jours), 0));
  const coutMateriaux = r2(d.materiaux.reduce((s, m) => s + m.quantite * m.prixUnitaire, 0));
  const coutFraisFixes = r2(d.mainOeuvre.jours * tauxFraisFixes(d));
  const coutTotal = r2(coutMo + repas + coutEquipement + coutMateriaux + coutFraisFixes);
  const prixHT = Math.max(0, Math.round((coutTotal * markup) / 5) * 5);
  return { coutMo, repas, coutEquipement, coutMateriaux, coutFraisFixes, coutTotal, prixHT };
}

type Type = "EXTERIEUR" | "RENOVATION_INTERIEURE";
const CAS: { nom: string; type: Type; markup: number; option: Record<string, unknown> }[] = [
  {
    nom: "pavé uni 400 pi² (extérieur)", type: "EXTERIEUR", markup: 1.3,
    option: { mainOeuvre: { employes: 3, jours: 4, heuresParJour: 8 }, equipement: [{ nom: "Pelle 1.7T", jours: 2 }, { nom: "Plaque vibrante", jours: 3 }], materiaux: [{ nom: "Pavé", quantite: 420, unite: "pi²", prixUnitaire: 4.35 }, { nom: "Pierre 0-3/4", quantite: 18.5, unite: "t", prixUnitaire: 32.75 }] },
  },
  {
    nom: "salle de bain (rénovation)", type: "RENOVATION_INTERIEURE", markup: 1.33,
    option: { mainOeuvre: { employes: 2, jours: 6.5, heuresParJour: 8 }, equipement: [], materiaux: [{ nom: "Céramique", quantite: 95, unite: "pi²", prixUnitaire: 6.49 }, { nom: "Membrane", quantite: 1, unite: "un", prixUnitaire: 289.99 }] },
  },
  {
    nom: "drain français (extérieur, ajusté à la hausse)", type: "EXTERIEUR", markup: 1.45,
    option: { mainOeuvre: { employes: 2, jours: 2.75, heuresParJour: 9.5 }, equipement: [{ nom: "Pelle 2.7T", jours: 5 }], materiaux: [{ nom: "Drain", quantite: 120, unite: "pi lin.", prixUnitaire: 1.17 }] },
  },
  {
    nom: "cuisine complète (rénovation, ajustée à la baisse)", type: "RENOVATION_INTERIEURE", markup: 1.15,
    option: { mainOeuvre: { employes: 3, jours: 11.25, heuresParJour: 7.5 }, equipement: [], materiaux: [{ nom: "Armoires", quantite: 22, unite: "pi lin.", prixUnitaire: 412.5 }, { nom: "Quartz", quantite: 48.3, unite: "pi²", prixUnitaire: 78 }] },
  },
  {
    nom: "petite réparation (extérieur, quart de journée)", type: "EXTERIEUR", markup: 1.3,
    option: { mainOeuvre: { employes: 1, jours: 0.25, heuresParJour: 8 }, equipement: [], materiaux: [{ nom: "Joint polymère", quantite: 2, unite: "sac", prixUnitaire: 41.99 }] },
  },
];

const reponseIa = (o: Record<string, unknown>) => ({ options: [{ numero: 1, titre: "Option", ...o }] });
const politiqueOperatrice = (type: Type) => prixDePolitique(POLITIQUES.find((p) => p.typeSoumission === type));

describe("prix de la soumission IA : Exemple identique au cent près (5 estimations types)", () => {
  it("la politique de Exemple (catalogue de départ) = les valeurs de départ du code", () => {
    for (const t of ["EXTERIEUR", "RENOVATION_INTERIEURE"] as Type[]) {
      const p = politiqueOperatrice(t);
      expect(p).toEqual({ fraisFixes: fraisFixesPour(t).total, tauxHoraire: 65, repasParJour: 30, markup: MARKUP });
    }
  });

  it.each(CAS)("$nom : chemin de Exemple (rien d'écrit) = ancien calcul", ({ type, markup, option }) => {
    const n = normaliser(reponseIa(option), markup, 1, [], (k) => tauxPourOption(type, k, undefined, fraisFixesPour(type).total));
    const d = n.details[0];
    expect(d).not.toHaveProperty("tauxHoraire");
    expect(d).not.toHaveProperty("repasParJour");
    expect(calculerCout(d, markup)).toEqual(ancienCalcul(d, markup));
    expect(n.draft.options[0].ht).toBe(ancienCalcul(d, markup).prixHT);
  });

  it.each(CAS)("$nom : chemin « politique » nourri avec la politique de Exemple = ancien calcul", ({ type, markup, option }) => {
    const p = politiqueOperatrice(type);
    const ancien = normaliser(reponseIa(option), markup, 1, [], (k) => tauxPourOption(type, k, undefined, fraisFixesPour(type).total));
    const nouveau = normaliser(reponseIa(option), markup, 1, [], (k) => tauxPourOption(type, k, undefined, p.fraisFixes), () => ({ tauxHoraire: p.tauxHoraire, repasParJour: p.repasParJour }));
    const d = nouveau.details[0];
    expect(d.tauxHoraire).toBe(65);
    expect(d.repasParJour).toBe(30);
    expect(calculerCout(d, markup)).toEqual(ancienCalcul(ancien.details[0], markup));
    expect(nouveau.draft.options[0]).toEqual(ancien.draft.options[0]);
    expect(nouveau.draft.totaux).toEqual(ancien.draft.totaux);
  });
});

describe("prix de la soumission IA : une autre organisation suit SA politique", () => {
  it("80 $/h, 45 $ de repas, 500 $ de frais fixes, majoration 1,5", () => {
    const p = prixDePolitique({ tauxHoraireCout: "80", repasParPersonneJour: "45", fraisFixesParJour: [{ nom: "Camion", parJour: 500 }], markupMainOeuvre: "1.5" });
    expect(p).toEqual({ fraisFixes: 500, tauxHoraire: 80, repasParJour: 45, markup: 1.5 });
    const n = normaliser(reponseIa({ mainOeuvre: { employes: 2, jours: 1, heuresParJour: 8 }, equipement: [], materiaux: [] }), p.markup!, 1, [], (k) => tauxPourOption("EXTERIEUR", k, undefined, p.fraisFixes), () => ({ tauxHoraire: p.tauxHoraire, repasParJour: p.repasParJour }));
    const c = calculerCout(n.details[0], p.markup);
    expect(c.coutMo).toBe(2 * 8 * 80);
    expect(c.repas).toBe(2 * 45);
    expect(c.coutFraisFixes).toBe(500);
    expect(n.draft.options[0].ht).toBe(Math.round(((1280 + 90 + 500) * 1.5) / 5) * 5);
  });

  it("politique illisible ou absente : valeurs de départ (frais fixes 0 $)", () => {
    expect(prixDePolitique(null)).toEqual({ fraisFixes: 0, tauxHoraire: undefined, repasParJour: undefined, markup: undefined });
    expect(prixDePolitique({ tauxHoraireCout: "abc", repasParPersonneJour: null, markupMainOeuvre: 0 })).toEqual({ fraisFixes: 0, tauxHoraire: undefined, repasParJour: undefined, markup: undefined });
  });
});
