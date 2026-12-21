import { describe, expect, it } from "vitest";
import { calculerMontants, proposerRoles, reglesOptions, type LigneOption } from "./montants";

/** SOU-2026-0098 (Essaib), rôles comme proposés au plan 24 (niche : demande une douche, présente en 1 et en 2). */
const essaib: LigneOption[] = [
  { id: "p1", description: "Option 1 — Bain à gauche, toilette à droite", montant: 30210, role: "CHOIX", groupe: "disposition", parDefaut: true },
  { id: "p2", description: "Option 2 — Douche au fond, bain sous la fenêtre", montant: 26695, role: "CHOIX", groupe: "disposition" },
  { id: "p3", description: "Option 3 — Ajout : plancher chauffant Schluter Ditra-Heat", montant: 2050, role: "AJOUT" },
  { id: "p4", description: "Option 4 — Ajout : niche de douche Kerdi-Board 12 x 28", montant: 505, role: "AJOUT", requiert: [1, 2] },
];

/** SOU-2026-0111 (Essaic) : 1 = BASE, 2, 3, 4 = AJOUT. */
const essaic: LigneOption[] = [
  { id: "a1", description: "Option 1 — Douche agrandie 48 x 32", montant: 18960, role: "BASE" },
  { id: "a2", description: "Option 2 — Ajout — Plancher chauffant Schluter Ditra-Heat", montant: 2130, role: "AJOUT" },
  { id: "a3", description: "Option 3 — Ajout — Niche de douche Kerdi-Board 12 x 28", montant: 555, role: "AJOUT" },
  { id: "a4", description: "Option 4 — Ajout — Plancher de cuisine en céramique", montant: 11890, role: "AJOUT" },
];

const sansRoles = (l: LigneOption[]) => l.map(({ id, description, montant }) => ({ id, description, montant }));

describe("Essaib (une disposition + ajouts)", () => {
  it("{1, 3, 4} → 32 765 $ avant taxes", () => {
    const r = calculerMontants(essaib, { selection: ["p1", "p3", "p4"] });
    expect(r.ok && r.ht).toBe(32765);
  });
  it("{1, 2} → refusée (deux dispositions)", () => {
    const r = calculerMontants(essaib, { selection: ["p1", "p2"] });
    expect(r.ok).toBe(false);
  });
  it("{3} → refusée (aucune disposition)", () => {
    const r = calculerMontants(essaib, { selection: ["p3"] });
    expect(r.ok).toBe(false);
  });
  it("plage : min = option 2 seule, recommandé = option 1, max = 1 + 3 + 4", () => {
    const p = calculerMontants(essaib);
    expect(p.min.ht).toBe(26695);
    expect(p.recommande.ht).toBe(30210);
    expect(p.max.ht).toBe(32765);
    expect(p.source).toBe("configure");
    expect(p.aConfirmer).toBe(false);
  });
  it("niche sans douche → refusée", () => {
    const l = essaib.map((x) => (x.id === "p4" ? { ...x, requiert: [9] } : x));
    expect(calculerMontants(l, { selection: ["p1", "p4"] }).ok).toBe(false);
  });
});

describe("Essaic (base + ajouts)", () => {
  it("{1} → 18 960 $", () => {
    const r = calculerMontants(essaic, { selection: ["a1"] });
    expect(r.ok && r.ht).toBe(18960);
  });
  it("{1, 2, 3, 4} → 33 535 $", () => {
    const r = calculerMontants(essaic, { selection: ["a1", "a2", "a3", "a4"] });
    expect(r.ok && r.ht).toBe(33535);
  });
  it("{4} seul → refusé (base manquante)", () => {
    expect(calculerMontants(essaic, { selection: ["a4"] }).ok).toBe(false);
  });
  it("id inconnu → refusé", () => {
    expect(calculerMontants(essaic, { selection: ["a1", "zz"] }).ok).toBe(false);
  });
});

describe("taxes et versements", () => {
  it("TPS 5 % et TVQ 9,975 % une fois sur le total avant taxes, au cent", () => {
    const r = calculerMontants(essaic, { selection: ["a1"] });
    expect(r.ok && [r.tps, r.tvq, r.ttc]).toEqual([948, 1891.26, 21799.26]);
  });
  for (const v of [[30, 70], [20, 80], [25, 25, 50]]) {
    it(`versements ${v.join("/")} : la somme = total exact`, () => {
      const r = calculerMontants(essaib, { selection: ["p1", "p3", "p4"], versements: v });
      if (!r.ok) throw new Error(r.erreur);
      expect(Math.round(r.versements.reduce((a, b) => a + b, 0) * 100) / 100).toBe(r.ttc);
      expect(r.acompte).toBe(r.versements[0]);
    });
  }
});

describe("rôles déduits des descriptions (soumissions d'avant)", () => {
  it("Essaib : 1 et 2 = CHOIX disposition, 3 et 4 = AJOUT", () => {
    expect(proposerRoles(sansRoles(essaib)).map((o) => [o.role, o.groupe])).toEqual([
      ["CHOIX", "disposition"], ["CHOIX", "disposition"], ["AJOUT", null], ["AJOUT", null],
    ]);
  });
  it("Essaic : 1 = BASE, 2, 3, 4 = AJOUT", () => {
    expect(proposerRoles(sansRoles(essaic)).map((o) => o.role)).toEqual(["BASE", "AJOUT", "AJOUT", "AJOUT"]);
  });
  it("Fictif : « En extra » = AJOUT", () => {
    const l = [
      { id: "t1", description: "Option 1 — Salle de bain complète, même plan", montant: 22035 },
      { id: "t2", description: "Option 2 — En extra : plancher chauffant", montant: 2120 },
    ];
    expect(proposerRoles(l).map((o) => o.role)).toEqual(["BASE", "AJOUT"]);
  });
  it("Fictif : deux options sans aucun signal = à la carte comme avant (à confirmer par l'admin)", () => {
    const l = [
      { id: "h1", description: "Option 1 — Armoires sur mesure en mélamine", montant: 21260 },
      { id: "h3", description: "Option 3 — Armoires IKEA", montant: 17465 },
    ];
    const p = calculerMontants(l);
    expect(p.aConfirmer).toBe(true);
    expect(proposerRoles(l).map((o) => o.role)).toEqual(["AJOUT", "AJOUT"]);
    expect([p.min.ht, p.max.ht]).toEqual([17465, 38725]);
  });
  it("structure EXCLUSIVES = une seule au choix", () => {
    const l = [
      { id: "e1", description: "Option 1 — Finitions douche seulement", montant: 6165 },
      { id: "e2", description: "Option 2 — Finitions complètes douche + carrelage", montant: 6840 },
    ];
    expect(proposerRoles(l, { structure: "EXCLUSIVES" }).map((o) => o.role)).toEqual(["CHOIX", "CHOIX"]);
    expect(calculerMontants(l, { structure: "EXCLUSIVES", selection: ["e1", "e2"] }).ok).toBe(false);
  });
  it("travaux à la carte (pavé) = AJOUT, au moins un", () => {
    const l = [
      { id: "k1", description: "Option 1 — Réfection muret", montant: 3985 },
      { id: "k2", description: "Option 2 — Réfection escalier", montant: 3615 },
    ];
    expect(calculerMontants(l, { selection: ["k1", "k2"] }).ok).toBe(true);
    expect(calculerMontants(l, { selection: [] }).ok).toBe(false);
  });
  it("une seule ligne = BASE, montant exact", () => {
    const p = calculerMontants([{ id: "u", description: "Pavé", montant: 1000 }]);
    expect(p.source).toBe("unique");
    expect(p.exact).toBe(true);
    expect(p.recommande.ht).toBe(1000);
  });
  it("une ligne configurée → toutes les autres comptent comme configurées (AJOUT par défaut)", () => {
    const l = [{ ...sansRoles(essaic)[0], role: "BASE" as const }, ...sansRoles(essaic).slice(1)];
    expect(reglesOptions(l).options.map((o) => o.role)).toEqual(["BASE", "AJOUT", "AJOUT", "AJOUT"]);
  });
});

describe("autres formulations (essai à blanc du 2026-12-03)", () => {
  it("lignes de travaux sans « Option N » = devis simple, tout est inclus", () => {
    const l = [
      { id: "s1", description: "Protection des lieux et démolition", montant: 600 },
      { id: "s2", description: "Renfort dans le mur pour la télévision", montant: 350 },
    ];
    const p = calculerMontants(l);
    expect(p.source).toBe("simple");
    expect(p.exact).toBe(true);
    expect(p.recommande.ht).toBe(950);
  });
  it("« Option : comptoir de quartz » = AJOUT, cuisine complète = BASE", () => {
    const l = [
      { id: "c1", description: "Option 1 — Cuisine complète — armoires en mélamine", montant: 23320 },
      { id: "c2", description: "Option 2 — Option : comptoir de quartz", montant: 1415 },
      { id: "c3", description: "Option 3 — Option : plancher de céramique neuf", montant: 5460 },
    ];
    expect(proposerRoles(l).map((o) => o.role)).toEqual(["BASE", "AJOUT", "AJOUT"]);
  });
  it("« (projet de base) » = BASE, le reste = AJOUT", () => {
    const l = [
      { id: "b1", description: "Option 1 — Allée de pavé (projet de base)", montant: 7900 },
      { id: "b2", description: "Option 2 — Préparation de la section (projet de base)", montant: 1490 },
      { id: "b3", description: "Option 3 — Pavé au lieu de l'asphalte (option)", montant: 4490 },
      { id: "b4", description: "Option 4 — Plates-bandes avec terre neuve", montant: 1190 },
    ];
    expect(proposerRoles(l).map((o) => o.role)).toEqual(["BASE", "BASE", "AJOUT", "AJOUT"]);
  });
  it("Fictif 0113 : 1 et 3 (variante) = CHOIX, « En extra » = AJOUT", () => {
    const l = [
      { id: "v1", description: "Option 1 — Salle de bain complète, même plan", montant: 23700 },
      { id: "v2", description: "Option 2 — En extra : plancher chauffant", montant: 2120 },
      { id: "v3", description: "Option 3 — Variante : vanité préfaite et colonne sur mesure", montant: 22565 },
    ];
    expect(proposerRoles(l).map((o) => o.role)).toEqual(["CHOIX", "AJOUT", "CHOIX"]);
  });
});

describe("forfait (ancien modèle, inchangé)", () => {
  const forfait: LigneOption[] = [
    { id: "f1", description: "Option 1 — Escalier", montant: 3845 },
    { id: "f2", description: "Option 2 — Salle de bain", montant: 17900 },
    { id: "f3", description: "Forfait (options 1, 2) — Les deux projets : économie", montant: -1021.67 },
  ];
  it("choix exact seulement, recommandé = le forfait", () => {
    const p = calculerMontants(forfait);
    expect(p.source).toBe("forfait");
    expect(p.recommande.ht).toBe(20723.33);
    expect(calculerMontants(forfait, { selection: ["f1", "f2"] }).ok).toBe(false);
    expect(calculerMontants(forfait, { selection: ["f1", "f2", "f3"] }).ok).toBe(true);
  });
});
