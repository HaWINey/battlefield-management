import { describe, expect, it } from "vitest";
import { archiveCompte, calculerEntonnoir, cohorteEntonnoir, frise, rangAtteint, validiteEntonnoir, type LeadEntonnoir } from "./historique-etapes";

const J = (j: number, h = 0) => new Date(Date.UTC(2026, 11, j, h));

describe("historique des étapes des leads", () => {
  it("frise : durée dans chaque étape, la dernière jusqu'à maintenant", () => {
    const f = frise([{ de: null, a: "NOUVEAU", le: J(3) }, { de: "NOUVEAU", a: "CONTACTE", le: J(4) }, { de: "CONTACTE", a: "RDV_BOOKE", le: J(6, 12) }], J(3), J(10, 12));
    expect(f.map((x) => [x.etape, x.jours, x.enCours])).toEqual([["NOUVEAU", 1, false], ["CONTACTE", 2.5, false], ["RDV_BOOKE", 4, true]]);
    expect(f[0].debutHistorique).toBe(false);
  });
  it("frise : la ligne posée par la migration sur un vieux lead = début de l'historique", () => {
    expect(frise([{ de: null, a: "SOUMISSION", le: J(2) }], J(1))[0].debutHistorique).toBe(true);
  });
  it("rang atteint : le plus loin, même si le lead a reculé ou est perdu", () => {
    expect(rangAtteint(["PERDU", "SOUMISSION", "NOUVEAU"])).toBe(3);
    expect(rangAtteint(["PERDU"])).toBe(0);
    expect(rangAtteint(["FINI"])).toBe(4);
  });
  it("entonnoir : marches, pourcentages, temps par étape, pertes, sources", () => {
    const l = (id: string, stage: LeadEntonnoir["stage"], passages: LeadEntonnoir["passages"], extra: Partial<LeadEntonnoir> = {}): LeadEntonnoir => ({ id, stage, source: "WEB", createdAt: J(3), perduRaison: null, passages, ...extra });
    const e = calculerEntonnoir([
      l("a", "GAGNE", [{ de: null, a: "NOUVEAU", le: J(3) }, { de: "NOUVEAU", a: "CONTACTE", le: J(5) }, { de: "CONTACTE", a: "GAGNE", le: J(9) }]),
      l("b", "PERDU", [{ de: null, a: "NOUVEAU", le: J(3) }, { de: "NOUVEAU", a: "PERDU", le: J(4) }], { perduRaison: "Prix trop élevé", source: "PUBLICITE" }),
      l("c", "RDV_BOOKE", [{ de: null, a: "NOUVEAU", le: J(3) }, { de: "NOUVEAU", a: "RDV_BOOKE", le: J(4) }]),
      l("d", "NOUVEAU", []),
    ]);
    expect(e.marches.map((m) => m.nombre)).toEqual([4, 2, 2, 1, 1]);
    expect(e.marches[1]).toMatchObject({ pctDuTotal: 50, pctDeLaPrecedente: 50 });
    expect(e.tempsParEtape.find((t) => t.etape === "NOUVEAU")).toMatchObject({ passages: 3, medianeJours: 1 });
    expect(e.pertes).toEqual([{ raison: "Prix trop élevé", nombre: 1, pct: 100 }]);
    expect(e.parSource[0]).toMatchObject({ leads: 3, rdv: 2, gagnes: 1 });
  });

  it("« Plus tard », « À relancer » et un client qui a répondu comptent comme contactés (2026-12-08)", () => {
    const base = { source: "WEB" as const, createdAt: new Date("2026-11-01T12:00:00Z"), perduRaison: null, passages: [] };
    expect(rangAtteint(["PLUS_TARD"])).toBe(1);
    expect(rangAtteint(["A_RELANCER"])).toBe(1);
    const e = calculerEntonnoir([
      { ...base, id: "a", stage: "PLUS_TARD" },
      { ...base, id: "b", stage: "PERDU", aRepondu: true },
      { ...base, id: "c", stage: "PERDU" },
      { ...base, id: "d", stage: "NOUVEAU" },
    ]);
    expect(e.marches[1].nombre).toBe(2);
  });
});

describe("entonnoir et Bilan comptent les mêmes leads (L2A-11)", () => {
  it("lead bidon (essai) exclu de la cohorte, vrai lead gardé", () => {
    const vrai = { id: "a", title: "Cuisine Tremblay", description: "Refaire la cuisine", details: null, phone: "4185551234" };
    const essai = { id: "b", title: "Test lead", description: "lorem ipsum", details: null, phone: null };
    expect(cohorteEntonnoir([vrai, essai]).map((l) => l.id)).toEqual(["a"]);
  });
});

describe("entonnoir : définition « lead valide » de L7-01 (L7-04)", () => {
  const base = { source: "WEB" as const, createdAt: new Date("2026-12-03T12:00:00Z"), perduRaison: null, passages: [] };
  const val = (title: string, stage: LeadEntonnoir["stage"], archivedAt: Date | null = null) =>
    validiteEntonnoir({ title, description: null, details: null, phone: "4185551234", stage, archivedAt });

  it("lead bidon exclu", () => {
    const e = calculerEntonnoir([
      { ...base, id: "a", stage: "NOUVEAU", validite: val("Cuisine Tremblay", "NOUVEAU") },
      { ...base, id: "b", stage: "NOUVEAU", validite: val("Test lead", "NOUVEAU") },
    ]);
    expect(e.total).toBe(1);
    expect(e.exclus).toBe(1);
  });

  it("lead supprimé de la liste exclu ; perdu ou fini archivé automatiquement gardé", () => {
    const hier = new Date("2026-12-10T12:00:00Z");
    expect(archiveCompte("PERDU", hier)).toBeNull();
    expect(archiveCompte("FINI", hier)).toBeNull();
    expect(archiveCompte("CONTACTE", hier)).toBe(hier);
    const e = calculerEntonnoir([
      { ...base, id: "a", stage: "CONTACTE", validite: val("Cuisine Tremblay", "CONTACTE", hier) },
      { ...base, id: "b", stage: "PERDU", perduRaison: "Prix trop élevé", validite: val("Salle de bain Roy", "PERDU", hier) },
    ]);
    expect(e.total).toBe(1);
    expect(e.pertes).toEqual([{ raison: "Prix trop élevé", nombre: 1, pct: 100 }]);
  });

  it("sans données de validité, le lead est gardé (déjà retenu par l'appelant)", () => {
    expect(calculerEntonnoir([{ ...base, id: "a", stage: "NOUVEAU" }]).total).toBe(1);
  });
});
