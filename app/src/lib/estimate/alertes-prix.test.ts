import { describe, it, expect } from "vitest";
import { hausses, specials, type EstimationAlerte } from "./alertes-prix";
import type { Catalogue, ResultatEstimation } from "./types";

const mat = (materialId: string, vendorId: string, prixUnitaire: number, quantiteAchat: number) => ({
  materialId, nom: materialId, quantiteNette: quantiteAchat, quantiteBrute: quantiteAchat, quantiteAchat, unite: "tonne", uniteAchat: "tonne",
  vendorId, vendorNom: `V-${vendorId}`, prixUnitaire, prixDate: "2026-10-01", rangSource: 2, montant: prixUnitaire * quantiteAchat, avertissements: [],
});
const resultat = (materiaux: ReturnType<typeof mat>[]) => ({ options: [{ materiaux }] }) as unknown as ResultatEstimation;
const catalogue = (prix: Record<string, { vendorId: string; prixUnitaire: number; date: string; rangSource: number }[]>) =>
  ({ materiaux: Object.fromEntries(Object.entries(prix).map(([id, p]) => [id, { id, prix: p.map((x) => ({ ...x, vendorNom: "", source: "LISTE_FOURNISSEUR" })) }])) }) as unknown as Catalogue;

describe("Alertes de prix (R54)", () => {
  it("hausse de 8 % chez le même fournisseur → soumission non signée listée, avec l'impact", () => {
    const e: EstimationAlerte[] = [
      { id: "e1", titre: "Patio Tremblay", typeSoumission: "EXTERIEUR", quoteNumero: "SOU-12", signee: false, resultat: resultat([mat("PIERRE", "A", 20, 15.5), mat("POLY", "A", 50, 7)]) },
      { id: "e2", titre: "Signée", typeSoumission: "EXTERIEUR", quoteNumero: "SOU-13", signee: true, resultat: resultat([mat("PIERRE", "A", 20, 10)]) },
    ];
    const cat = catalogue({
      PIERRE: [{ vendorId: "A", prixUnitaire: 20, date: "2026-10-01", rangSource: 2 }, { vendorId: "A", prixUnitaire: 21.6, date: "2026-11-05", rangSource: 2 }],
      POLY: [{ vendorId: "A", prixUnitaire: 51, date: "2026-11-05", rangSource: 2 }],
    });
    const h = hausses(e, { EXTERIEUR: cat });
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ estimateId: "e1", materialId: "PIERRE", avant: 20, maintenant: 21.6, pct: 8, impact: 24.8 });
  });
  it("prix d'un AUTRE fournisseur plus haut, ou baisse → aucune alerte", () => {
    const e: EstimationAlerte[] = [{ id: "e1", titre: "x", typeSoumission: "EXTERIEUR", quoteNumero: null, signee: false, resultat: resultat([mat("PIERRE", "A", 20, 10)]) }];
    expect(hausses(e, { EXTERIEUR: catalogue({ PIERRE: [{ vendorId: "B", prixUnitaire: 30, date: "2026-11-05", rangSource: 2 }] }) })).toEqual([]);
    expect(hausses(e, { EXTERIEUR: catalogue({ PIERRE: [{ vendorId: "A", prixUnitaire: 18, date: "2026-11-05", rangSource: 2 }] }) })).toEqual([]);
  });
  it("spécial sur un matériau d'une soumission signée → suggestion d'achat ; non signée ignorée", () => {
    const e: EstimationAlerte[] = [
      { id: "s", titre: "Signée", typeSoumission: "EXTERIEUR", quoteNumero: "SOU-1", signee: true, resultat: resultat([mat("POLY", "A", 50, 7)]) },
      { id: "n", titre: "Non signée", typeSoumission: "EXTERIEUR", quoteNumero: "SOU-2", signee: false, resultat: resultat([mat("POLY", "A", 50, 3)]) },
    ];
    const s = specials(e, [{ materialCode: "POLY", nomProduit: "SmartSand", fournisseur: "PM", prixParUnite: 42, prixRegulierParUnite: 50, url: null }]);
    expect(s).toEqual([expect.objectContaining({ estimateId: "s", prix: 42, prixRegulier: 50, quantite: 7 })]);
  });
});
