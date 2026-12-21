import { describe, expect, it } from "vitest";
import { controlerRecu } from "./controles";
import type { LectureRecu } from "./types";

const CTX = { aujourdhui: "2026-12-17", clotureLe: null };

/** Reçu propre : 100 $ + 5 $ + 9,98 $ = 114,98 $, deux lignes qui balancent. */
function recu(p: Partial<LectureRecu> = {}): LectureRecu {
  return {
    fournisseur: "Patrick Morin", date: "2026-12-10", heure: "14:35", sousTotal: 100, tps: 5, tvq: 9.98, pourboire: 0,
    total: 114.98, categorie: "Matériaux & Fournitures", description: "gypse", confiance: 95, confiances: {},
    vehiculeSuggere: false, numeroPiece: "F-1", bonCommande: null, chantierIndique: null, adresseFournisseur: null,
    numeroTps: null, numeroTvq: null, modePaiement: "CREDIT", carteFin: "4821", aPayer: false, echeance: null,
    conditions: null, litres: null,
    lignes: [
      { description: "Gypse", quantite: 4, prixUnitaire: 20, montant: 80, categorie: null },
      { description: "Vis", quantite: 1, prixUnitaire: 20, montant: 20, categorie: null },
    ],
    modele: "anthropic/claude-opus-5.5",
    ...p,
  };
}
const codes = (l: LectureRecu, ctx: { aujourdhui: string; clotureLe: string | null } = CTX) => controlerRecu(l, ctx).map((c) => c.code);

describe("contrôles automatiques d'un reçu", () => {
  it("reçu propre : aucun contrôle", () => {
    expect(controlerRecu(recu(), CTX)).toEqual([]);
  });

  it("FOURNISSEUR_MANQUANT et TOTAL_MANQUANT sont des erreurs", () => {
    const c = controlerRecu(recu({ fournisseur: "  ", total: null }), CTX);
    expect(c.find((x) => x.code === "FOURNISSEUR_MANQUANT")).toMatchObject({ gravite: "erreur", champs: ["fournisseur"] });
    expect(c.find((x) => x.code === "TOTAL_MANQUANT")).toMatchObject({ gravite: "erreur", champs: ["total"] });
  });

  it("SOMME : écart de plus de 0,02 $ ; 0,02 $ toléré ; pourboire compté", () => {
    const c = controlerRecu(recu({ total: 120 }), CTX).find((x) => x.code === "SOMME");
    expect(c).toMatchObject({ gravite: "erreur" });
    expect(c?.message).toContain("114,98 $");
    expect(c?.message).toContain("120,00 $");
    expect(codes(recu({ total: 115 }))).not.toContain("SOMME");
    expect(codes(recu({ pourboire: 10, total: 124.98 }))).not.toContain("SOMME");
  });

  it("TAUX_TPS et TAUX_TVQ : avertissement au-delà de 0,05 $", () => {
    const c = controlerRecu(recu({ tps: 6, tvq: 8.98, total: 114.98 }), CTX);
    expect(c.find((x) => x.code === "TAUX_TPS")).toMatchObject({ gravite: "avertissement", champs: ["tps", "sousTotal"] });
    expect(c.find((x) => x.code === "TAUX_TVQ")).toMatchObject({ gravite: "avertissement", champs: ["tvq", "sousTotal"] });
    expect(codes(recu({ tps: 5.04, tvq: 9.94, total: 114.98 }))).toEqual([]);
  });

  it("AUCUNE_TAXE : avertissement seul, pas de contrôle de taux", () => {
    const c = codes(recu({ tps: 0, tvq: 0, total: 100 }));
    expect(c).toEqual(["AUCUNE_TAXE"]);
  });

  it("LIGNES : somme des lignes ≠ sous-total → avertissement ; sans lignes rien", () => {
    const c = controlerRecu(recu({ lignes: [{ description: "Gypse", quantite: 1, prixUnitaire: 80, montant: 80, categorie: null }] }), CTX);
    expect(c.find((x) => x.code === "LIGNES")).toMatchObject({ gravite: "avertissement", champs: ["sousTotal"] });
    expect(codes(recu({ lignes: [] }))).toEqual([]);
  });

  it("DATE_MANQUANTE et DATE_FUTURE sont des erreurs", () => {
    expect(controlerRecu(recu({ date: null }), CTX)[0]).toMatchObject({ code: "DATE_MANQUANTE", gravite: "erreur" });
    const f = controlerRecu(recu({ date: "2026-12-18" }), CTX)[0];
    expect(f).toMatchObject({ code: "DATE_FUTURE", gravite: "erreur", champs: ["date"] });
    expect(f.message).toContain("inversés");
    expect(codes(recu({ date: "2026-12-17" }))).toEqual([]);
  });

  it("DATE_ANCIENNE : plus de 12 mois → avertissement", () => {
    expect(controlerRecu(recu({ date: "2025-12-16" }), CTX)[0]).toMatchObject({ code: "DATE_ANCIENNE", gravite: "avertissement" });
    expect(codes(recu({ date: "2025-12-17" }))).toEqual([]);
  });

  it("PERIODE_FERMEE : date ≤ clôture → erreur avec la solution", () => {
    const ctx = { aujourdhui: "2026-12-17", clotureLe: "2026-11-30" };
    const c = controlerRecu(recu({ date: "2026-11-30" }), ctx).find((x) => x.code === "PERIODE_FERMEE");
    expect(c).toMatchObject({ gravite: "erreur", champs: ["date"] });
    expect(c?.message).toContain("30 novembre 2026");
    expect(c?.message).toContain("rouvrir");
    expect(codes(recu({ date: "2026-12-01" }), ctx)).toEqual([]);
  });

  it("HEURE_INVALIDE : avertissement ; heure absente permise", () => {
    expect(controlerRecu(recu({ heure: "25:00" }), CTX)[0]).toMatchObject({ code: "HEURE_INVALIDE", gravite: "avertissement", champs: ["heure"] });
    expect(codes(recu({ heure: null }))).toEqual([]);
  });

  it("CONFIANCE : un avertissement par champ sous 70", () => {
    const c = controlerRecu(recu({ confiances: { date: 55, total: 69, fournisseur: 70 } }), CTX);
    expect(c.filter((x) => x.code === "CONFIANCE").map((x) => x.champs)).toEqual([["date"], ["total"]]);
    expect(c[0].gravite).toBe("avertissement");
    expect(c[0].message).toContain("la date");
  });
});

describe("contrôle PAIEMENT_CARTE (coupon de carte ≠ total de la facture)", () => {
  // Cas réel : facture 402,40 $, coupon 202,40 $. Ici une facture qui balance au cent : 350 + 17,50 + 34,91 = 402,41 $.
  const facture = (p: Partial<LectureRecu> = {}) => recu({ sousTotal: 350, tps: 17.5, tvq: 34.91, total: 402.41, lignes: [], ...p });

  it("paiement partiel : avis non bloquant, montant payé sur le total, solde et « À payer plus tard »", () => {
    const c = controlerRecu(facture({ montantPayeCarte: 202.41 }), CTX).find((x) => x.code === "PAIEMENT_CARTE");
    expect(c).toMatchObject({ gravite: "avertissement", champs: [] });
    expect(c?.message).toContain("Payé par carte : 202,41 $ sur 402,41 $");
    expect(c?.message).toContain("•••• 4821");
    expect(c?.message).toContain("200,00 $");
    expect(c?.message).toContain("À payer plus tard");
  });
  it("coupon plus élevé que la facture : pourboire à vérifier", () => {
    const c = controlerRecu(facture({ montantPayeCarte: 420 }), CTX).find((x) => x.code === "PAIEMENT_CARTE");
    expect(c?.message).toContain("pourboire");
  });
  it("coupon égal au total (0,02 $ toléré), absent ou ancienne lecture sans le champ : rien", () => {
    expect(codes(facture({ montantPayeCarte: 402.43 }))).not.toContain("PAIEMENT_CARTE");
    expect(codes(facture({ montantPayeCarte: null }))).not.toContain("PAIEMENT_CARTE");
    expect(codes(facture())).not.toContain("PAIEMENT_CARTE");
  });
});
