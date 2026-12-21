import { describe, expect, it } from "vitest";
import { fusionnerLignesDevis, refusModificationLignes } from "./devis-lignes";

const lignes = () => [
  { id: "a", description: "Excavation", quantite: 1, prixUnitaire: 1200 },
  { id: "b", description: "Pavé uni", quantite: 30, prixUnitaire: 25.5 },
  { id: "c", description: "Bordure", quantite: 2, prixUnitaire: 80 },
];

describe("fusionnerLignesDevis", () => {
  it("change UN prix et garde toutes les autres lignes telles quelles", () => {
    const r = fusionnerLignesDevis(lignes(), [{ op: "modifier", ligneId: "b", prixUnitaire: 27 }]);
    expect(r).toEqual({
      lignes: [
        { description: "Excavation", quantite: 1, prixUnitaire: 1200 },
        { description: "Pavé uni", quantite: 30, prixUnitaire: 27 },
        { description: "Bordure", quantite: 2, prixUnitaire: 80 },
      ],
    });
  });

  it("change description et quantité seulement (le prix reste)", () => {
    const r = fusionnerLignesDevis(lignes(), [{ op: "modifier", ligneId: "c", description: "  Bordure de béton ", quantite: 3 }]);
    expect("lignes" in r && r.lignes[2]).toEqual({ description: "Bordure de béton", quantite: 3, prixUnitaire: 80 });
  });

  it("retire une ligne", () => {
    const r = fusionnerLignesDevis(lignes(), [{ op: "retirer", ligneId: "a" }]);
    expect("lignes" in r && r.lignes.map((l) => l.description)).toEqual(["Pavé uni", "Bordure"]);
  });

  it("ajoute à la fin ou après une ligne donnée (défauts : quantité 1, prix 0)", () => {
    const fin = fusionnerLignesDevis(lignes(), [{ op: "ajouter", description: "Nettoyage" }]);
    expect("lignes" in fin && fin.lignes[3]).toEqual({ description: "Nettoyage", quantite: 1, prixUnitaire: 0 });
    const apres = fusionnerLignesDevis(lignes(), [{ op: "ajouter", description: "Géotextile", quantite: 30, prixUnitaire: 2, apresLigneId: "a" }]);
    expect("lignes" in apres && apres.lignes.map((l) => l.description)).toEqual(["Excavation", "Géotextile", "Pavé uni", "Bordure"]);
  });

  it("garde un prix négatif (ligne de rabais)", () => {
    const r = fusionnerLignesDevis(lignes(), [{ op: "ajouter", description: "Rabais", prixUnitaire: -100 }]);
    expect("lignes" in r && r.lignes[3].prixUnitaire).toBe(-100);
  });

  it("applique plusieurs opérations dans l'ordre", () => {
    const r = fusionnerLignesDevis(lignes(), [
      { op: "retirer", ligneId: "c" },
      { op: "modifier", ligneId: "a", quantite: 2 },
    ]);
    expect("lignes" in r && r.lignes).toEqual([
      { description: "Excavation", quantite: 2, prixUnitaire: 1200 },
      { description: "Pavé uni", quantite: 30, prixUnitaire: 25.5 },
    ]);
  });

  it("refuse sans rien changer : ligne inconnue, description vide, nombre invalide, dernière ligne", () => {
    expect(fusionnerLignesDevis(lignes(), [{ op: "modifier", ligneId: "zz", quantite: 1 }])).toHaveProperty("erreur");
    expect(fusionnerLignesDevis(lignes(), [{ op: "modifier", ligneId: "a", description: "  " }])).toHaveProperty("erreur");
    expect(fusionnerLignesDevis(lignes(), [{ op: "modifier", ligneId: "a", prixUnitaire: Number.NaN }])).toHaveProperty("erreur");
    expect(fusionnerLignesDevis(lignes(), [{ op: "ajouter", description: "" }])).toHaveProperty("erreur");
    expect(fusionnerLignesDevis(lignes(), [{ op: "ajouter", description: "X", apresLigneId: "zz" }])).toHaveProperty("erreur");
    expect(fusionnerLignesDevis([lignes()[0]], [{ op: "retirer", ligneId: "a" }])).toHaveProperty("erreur");
  });

  it("ne modifie pas la liste reçue", () => {
    const l = lignes();
    fusionnerLignesDevis(l, [{ op: "modifier", ligneId: "a", prixUnitaire: 1 }, { op: "retirer", ligneId: "b" }]);
    expect(l).toEqual(lignes());
  });
});

describe("refusModificationLignes", () => {
  const q = (p: Partial<{ status: string; signedAt: Date | null; brouillonAnnuleLe: Date | null }> = {}) => ({ status: "BROUILLON", signedAt: null, brouillonAnnuleLe: null, ...p });
  it("permis : brouillon", () => expect(refusModificationLignes(q())).toBeNull());
  it("refusé : envoyée, signée, annulée", () => {
    expect(refusModificationLignes(q({ status: "ENVOYE" }))).toMatch(/BROUILLON/);
    expect(refusModificationLignes(q({ status: "ACCEPTE", signedAt: new Date() }))).toMatch(/signée/);
    expect(refusModificationLignes(q({ status: "EXPIRE", brouillonAnnuleLe: new Date() }))).toMatch(/annulé/);
  });
});
