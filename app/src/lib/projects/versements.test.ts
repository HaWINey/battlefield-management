import { describe, expect, it } from "vitest";
import { calculerVersements, estFactureDeSoumission, estLiberationRetenue, libellesVersements, milieu, pourcentagesDe, rangDeFacture, refRetenue, refVersement, repartirAvenants, resumeEncaissement, type AvenantEntree, type EntreeVersements } from "./versements";

const base = (o: Partial<EntreeVersements> = {}): EntreeVersements => ({
  pourcentages: [30, 30, 40],
  soumission: { sousTotal: 10000, total: 11497.5 },
  avenantsHT: [],
  dates: { signature: "2026-11-02", debut: "2026-11-16", fin: "2026-11-26" },
  factures: new Map(),
  depotRecu: false,
  projetPaye: false,
  ...o,
});
const somme = (l: number[]) => Math.round(l.reduce((s, x) => s + x, 0) * 100) / 100;

describe("calculerVersements", () => {
  it("30 / 30 / 40 : libellés, pourcentages, montants et dates prévues", () => {
    const r = calculerVersements(base());
    expect(r.versements.map((v) => [v.rang, v.sur, v.libelle, v.pourcentage, v.montantHT, v.montantTTC, v.prevuLe, v.etat])).toEqual([
      [1, 3, "Dépôt à la signature", 30, 3000, 3449.25, "2026-11-02", "a_facturer"],
      [2, 3, "Mi-chantier", 30, 3000, 3449.25, "2026-11-21", "a_facturer"],
      [3, 3, "Fin des travaux", 40, 4000, 4599, "2026-11-26", "a_facturer"],
    ]);
    expect(r.modalitesConnues).toBe(true);
  });

  it("la somme des versements = le total de la soumission AU CENT PRÈS ; le dernier absorbe l'arrondi", () => {
    for (const [ht, ttc, pct] of [
      [1234.57, 1419.45, [30, 30, 40]],
      [999.99, 1149.74, [25, 25, 25, 25]],
      [4000, 4599, [20, 80]],
      [3333.33, 3832.47, [30, 70]],
      [0.03, 0.03, [30, 30, 40]],
    ] as [number, number, number[]][]) {
      const r = calculerVersements(base({ pourcentages: pct, soumission: { sousTotal: ht, total: ttc } }));
      expect(somme(r.versements.map((v) => v.montantTTC)), `${ttc} ${pct}`).toBe(ttc);
      expect(somme(r.versements.map((v) => v.montantHT)), `${ht} ${pct}`).toBe(ht);
      expect(r.totalTTC).toBe(ttc);
      for (const v of r.versements.slice(0, -1)) expect(Math.abs(v.montantTTC - (ttc * v.pourcentage) / 100)).toBeLessThanOrEqual(0.005 + 1e-9);
    }
  });

  it("avenants ACCEPTÉS : ajoutés au DERNIER versement (HT et taxes)", () => {
    const r = calculerVersements(base({ pourcentages: [20, 80], soumission: { sousTotal: 4000, total: 4599 }, avenantsHT: [200, 1000] }));
    expect(r.versements[0]).toMatchObject({ montantHT: 800, montantTTC: 919.8 });
    // 200 $ → 229,95 TTC ; 1 000 $ → 1 149,75 TTC ; dernier = 3 679,20 + 1 379,70
    expect(r.versements[1]).toMatchObject({ montantHT: 4400, montantTTC: 5058.9 });
    expect(r.avenants).toEqual({ nombre: 2, montantHT: 1200 });
    expect(r.totalHT).toBe(5200);
    expect(r.totalTTC).toBe(5978.7);
  });

  it("4 versements : signature, début, mi-chantier, fin", () => {
    const r = calculerVersements(base({ pourcentages: [25, 25, 25, 25] }));
    expect(r.versements.map((v) => [v.libelle, v.prevuLe])).toEqual([
      ["Dépôt à la signature", "2026-11-02"], ["Début des travaux", "2026-11-16"], ["Mi-chantier", "2026-11-21"], ["Fin des travaux", "2026-11-26"],
    ]);
  });

  it("dates du projet absentes : moments inconnus (null), jamais inventés", () => {
    const r = calculerVersements(base({ dates: { signature: null, debut: null, fin: null } }));
    expect(r.versements.map((v) => v.prevuLe)).toEqual([null, null, null]);
  });

  it("modalités absentes : un seul versement (paiement complet), signalé", () => {
    const r = calculerVersements(base({ pourcentages: null }));
    expect(r.modalitesConnues).toBe(false);
    expect(r.versements).toHaveLength(1);
    expect(r.versements[0]).toMatchObject({ libelle: "Paiement complet", pourcentage: 100, montantTTC: 11497.5, prevuLe: "2026-11-26" });
  });

  it("états : facture liée (facturé / payé), dépôt reçu sans facture, projet payé", () => {
    const factures = new Map([[2, { id: "f2", numero: "FAC-000002", statut: "ENVOYEE", total: 3449.25 }], [3, { id: "f3", numero: "FAC-000003", statut: "PAYEE", total: 4599 }]]);
    const r = calculerVersements(base({ factures, depotRecu: true }));
    expect(r.versements.map((v) => [v.etat, v.facture?.numero ?? null, v.payeSansFacture])).toEqual([
      ["paye", null, true], ["facture", "FAC-000002", false], ["paye", "FAC-000003", false],
    ]);
    expect(calculerVersements(base({ projetPaye: true })).versements.every((v) => v.etat === "paye")).toBe(true);
  });
});

describe("référence facture ↔ versement", () => {
  it("aller-retour, sans confondre deux soumissions ni deux rangs", () => {
    const ref = refVersement(2, 3, 30, "SOU-2026-0100");
    expect(ref).toBe("Versement 2 de 3 (30 %) — soumission SOU-2026-0100");
    expect(rangDeFacture([`${ref}.`], "SOU-2026-0100")).toBe(2);
    expect(rangDeFacture([null, "autre", ref], "SOU-2026-0100")).toBe(2);
    expect(rangDeFacture([ref], "SOU-2026-010")).toBeNull();
    expect(rangDeFacture([refVersement(1, 2, 20, "SOU-2026-01001")], "SOU-2026-0100")).toBeNull();
    expect(rangDeFacture(["Facture du dépôt"], "SOU-2026-0100")).toBeNull();
  });
});

describe("aides", () => {
  it("libellés", () => {
    expect(libellesVersements(2)).toEqual(["Dépôt à la signature", "Fin des travaux"]);
    expect(libellesVersements(1)).toEqual(["Paiement complet"]);
  });
  it("milieu de deux jours", () => {
    expect(milieu("2026-11-16", "2026-11-26")).toBe("2026-11-21");
    expect(milieu("2026-11-16", "2026-11-17")).toBe("2026-11-16");
    expect(milieu("2026-12-30", "2027-01-03")).toBe("2027-01-01");
  });
  it("pourcentages du brouillon : versements, sinon acompte, sinon null (jamais inventés)", () => {
    expect(pourcentagesDe({ draft: { versements: [30, 30, 40] } })).toEqual([30, 30, 40]);
    expect(pourcentagesDe({ draft: { acomptePct: 25 } })).toEqual([25, 75]);
    expect(pourcentagesDe({ draft: {} })).toBeNull();
    expect(pourcentagesDe(null)).toBeNull();
    expect(pourcentagesDe({ draft: { versements: [50, 40] } })).toBeNull();
  });
});

describe("L6-07 — retenue de garantie", () => {
  it("0 % par défaut : rien ne change (montant à facturer = montant du versement)", () => {
    const r = calculerVersements(base());
    expect(r.retenue).toMatchObject({ pct: 0, ht: 0, ttc: 0, facture: null });
    for (const v of r.versements) expect([v.retenueHT, v.aFacturerHT, v.aFacturerTTC]).toEqual([0, v.montantHT, v.montantTTC]);
  });

  it("10 % : retenue au cent près, versements + retenue = total ; avenants jamais retenus", () => {
    for (const [ht, ttc, pct] of [
      [10000, 11497.5, [30, 30, 40]],
      [1234.57, 1419.45, [30, 30, 40]],
      [999.99, 1149.74, [25, 25, 25, 25]],
      [3333.33, 3832.47, [30, 70]],
    ] as [number, number, number[]][]) {
      const r = calculerVersements(base({ pourcentages: pct, soumission: { sousTotal: ht, total: ttc }, avenantsHT: [200], retenuePct: 10 }));
      expect(r.retenue.ht, `${ht}`).toBe(Math.round(ht * 10) / 100);
      expect(somme(r.versements.map((v) => v.retenueHT))).toBe(r.retenue.ht);
      expect(somme(r.versements.map((v) => v.retenueTTC))).toBe(r.retenue.ttc);
      expect(somme([...r.versements.map((v) => v.aFacturerHT), r.retenue.ht])).toBe(r.totalHT);
      expect(somme([...r.versements.map((v) => v.aFacturerTTC), r.retenue.ttc])).toBe(r.totalTTC);
    }
    const r = calculerVersements(base({ pourcentages: [20, 80], soumission: { sousTotal: 4000, total: 4599 }, avenantsHT: [1000], retenuePct: 10 }));
    expect(r.versements.map((v) => [v.retenueHT, v.aFacturerHT])).toEqual([[80, 720], [320, 3880]]);
    expect(r.retenue).toMatchObject({ ht: 400, ttc: 459.9, etat: "a_facturer" });
  });

  it("facture de libération (rang 0) : état de la retenue", () => {
    const factures = new Map([[0, { id: "fr", numero: "FAC-000009", statut: "PAYEE", total: 459.9 }]]);
    const r = calculerVersements(base({ retenuePct: 10, factures }));
    expect(r.retenue).toMatchObject({ etat: "paye", facture: { numero: "FAC-000009" } });
    expect(r.versements.every((v) => v.facture === null)).toBe(true);
  });

  it("référence de libération reconnue (soumission exacte, % décimal) et comptée comme facture de la soumission", () => {
    const ref = refRetenue(7.5, "SOU-2026-0100");
    expect(ref).toBe("Libération de la retenue de garantie (7,5 %) — soumission SOU-2026-0100");
    expect(estLiberationRetenue([`${ref}.`], "SOU-2026-0100")).toBe(true);
    expect(estLiberationRetenue([ref], "SOU-2026-01001")).toBe(false);
    expect(estLiberationRetenue([ref], "SOU-2026-010")).toBe(false);
    expect(estFactureDeSoumission([ref], "SOU-2026-0100")).toBe(true);
    expect(estFactureDeSoumission([refVersement(1, 3, 30, "SOU-2026-0100")], "SOU-2026-0100")).toBe(true);
    expect(estFactureDeSoumission(["Avenant AV-1 — Bordure"], "SOU-2026-0100")).toBe(false);
  });
});

describe("L6-07 — avenants dans l'échéancier", () => {
  const av = (id: string, montantHT: number, facture: AvenantEntree["facture"] = null): AvenantEntree => ({ id, numero: `AV-${id}`, description: "Ajout", montantHT, facture });
  const f = (sousTotal: number) => ({ id: "fd", numero: "FAC-000003", statut: "ENVOYEE", total: 0, sousTotal });

  it("dernier versement pas facturé : compris dedans, sauf celui qui a sa facture (à part)", () => {
    const l = repartirAvenants([av("1", 200), av("2", 1000, { id: "fa", numero: "FAC-000010", statut: "BROUILLON", total: 1149.75 })], { baseHT: 4000, facture: null, etat: "a_facturer" });
    expect(l.map((a) => [a.id, a.mode, a.etat, a.montantTTC])).toEqual([["1", "dernier", "a_facturer", 229.95], ["2", "a_part", "facture", 1149.75]]);
  });

  it("dernier versement facturé : ceux que la facture couvre y restent, les suivants deviennent à part (jamais deux fois)", () => {
    const l = repartirAvenants([av("1", 200), av("2", 300), av("3", 50)], { baseHT: 4000, facture: f(4200), etat: "facture" });
    expect(l.map((a) => [a.id, a.mode, a.etat])).toEqual([["1", "dernier", "facture"], ["2", "a_part", "a_facturer"], ["3", "a_part", "a_facturer"]]);
    // Sous-total inconnu : tout reste compris (aucune double facturation possible).
    expect(repartirAvenants([av("1", 200)], { baseHT: 4000, facture: { id: "x", numero: "FAC-1", statut: "PAYEE", total: 1 }, etat: "paye" })[0].mode).toBe("dernier");
  });

  it("avenant à part : le calcul ne l'ajoute plus au dernier versement", () => {
    const lignes = repartirAvenants([av("1", 200), av("2", 1000, { id: "fa", numero: "FAC-000010", statut: "BROUILLON", total: 1149.75 })], { baseHT: 3200, facture: null, etat: "a_facturer" });
    const r = calculerVersements(base({ pourcentages: [20, 80], soumission: { sousTotal: 4000, total: 4599 }, avenantsHT: lignes.filter((a) => a.mode === "dernier").map((a) => a.montantHT) }));
    expect(r.versements[1]).toMatchObject({ montantHT: 3400, montantTTC: 3909.15 });
  });
});

describe("L6-07 — facturé / encaissé / reste", () => {
  it("encaissé par les paiements des factures, hors comptabilité à part, payé seulement quand le reste est nul", () => {
    const r = resumeEncaissement([
      { montantTTC: 1000, facture: { id: "a", numero: "FAC-1", statut: "PAYEE", total: 1000, encaisse: 1000 } },
      { montantTTC: 1000, facture: { id: "b", numero: "FAC-2", statut: "ENVOYEE", total: 1000, encaisse: 400 } },
      { montantTTC: 500, facture: null, payeSansFacture: true },
      { montantTTC: 300, facture: null },
    ]);
    expect(r).toEqual({ total: 2800, facture: 2000, encaisse: 1400, horsComptabilite: 500, reste: 900, paye: false });
    expect(resumeEncaissement([{ montantTTC: 1000, facture: { id: "a", numero: "FAC-1", statut: "PAYEE", total: 1000 } }]).paye).toBe(true);
    expect(resumeEncaissement([]).paye).toBe(false);
  });
});
