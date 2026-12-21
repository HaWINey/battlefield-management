import { describe, expect, it } from "vitest";
import { appliquerFiltres, filtrerLignes, lireEtatUrl, type LigneTableau } from "@/components/ui/tableau-donnees-logique";
import { COLONNES_SOUMISSIONS, FILTRES_SOUMISSIONS, cleStatut, valeursSoumission, type SoumissionBrute } from "./quotes-table-logique";

const Q: (SoumissionBrute & { id: string })[] = [
  { id: "a", numero: "SOU-2026-0010", titre: "Option A", clientName: "Éric Côté", status: "ENVOYE", total: 12000, dateValidite: "2026-12-31T00:00:00.000Z" },
  { id: "b", numero: "SOU-2026-0011", titre: null, clientName: "Anne Roy (lead)", status: "ACCEPTE", total: 500, dateValidite: null },
  { id: "c", numero: "SOU-2026-0012", titre: null, clientName: "Zoé Gagnon", status: "BROUILLON", total: 0, dateValidite: "2027-01-15T00:00:00.000Z" },
];
const lignes: LigneTableau[] = Q.map((q) => ({ id: q.id, filtres: [cleStatut(q.status)], cellules: valeursSoumission(q) }));

describe("L11-02 : soumissions sur le tableau commun", () => {
  it("mêmes colonnes qu'avant (Numéro, Client, Statut, Validité, Total), validité repliée sur téléphone", () => {
    expect(COLONNES_SOUMISSIONS.map((c) => c.titre)).toEqual(["Numéro", "Client", "Statut", "Validité", "Total"]);
    expect(COLONNES_SOUMISSIONS.find((c) => c.cle === "validite")?.secondaire).toBe(true);
    expect(COLONNES_SOUMISSIONS.find((c) => c.cle === "total")?.type).toBe("montant");
  });
  it("une pastille par statut, toutes du même groupe (« ou »), comme l'ancien menu", () => {
    expect(FILTRES_SOUMISSIONS.map((f) => f.cle)).toEqual(["brouillon", "envoye", "accepte", "refuse", "expire"]);
    expect(new Set(FILTRES_SOUMISSIONS.map((f) => f.groupe))).toEqual(new Set(["statut"]));
    expect(appliquerFiltres(lignes, FILTRES_SOUMISSIONS, ["envoye"]).map((l) => l.id)).toEqual(["a"]);
    expect(appliquerFiltres(lignes, FILTRES_SOUMISSIONS, ["envoye", "accepte"]).map((l) => l.id)).toEqual(["a", "b"]);
  });
  it("recherche : numéro, titre interne et client (comme avant), sans accents", () => {
    expect(filtrerLignes(lignes, COLONNES_SOUMISSIONS, "0011").map((l) => l.id)).toEqual(["b"]);
    expect(filtrerLignes(lignes, COLONNES_SOUMISSIONS, "option a").map((l) => l.id)).toEqual(["a"]);
    expect(filtrerLignes(lignes, COLONNES_SOUMISSIONS, "eric cote").map((l) => l.id)).toEqual(["a"]);
  });
  it("validité = date civile (pas de glissement d'un jour) ; vide → null", () => {
    expect(valeursSoumission(Q[0]).validite).toBe("2026-12-31");
    expect(valeursSoumission(Q[1]).validite).toBeNull();
    expect(valeursSoumission(Q[0]).numero).toBe("SOU-2026-0010 (Option A)");
  });
  it("l'adresse garde le filtre de statut et le tri", () => {
    expect(lireEtatUrl("?tab=devis&f=envoye,inconnu&tri=total.desc", COLONNES_SOUMISSIONS, FILTRES_SOUMISSIONS))
      .toEqual({ tri: { cle: "total", sens: "desc" }, q: "", filtres: ["envoye"] });
  });
});
