import { describe, expect, it } from "vitest";
import { Calendrier } from "./calendrier";
import { construireCharge, joursDe } from "./charge";
import type { ChantierDuJour } from "./programme";

const ch = (projectId: string, projet: string): ChantierDuJour => ({ projectId, projet, adresse: null, heure: "07:00", taches: [], equipement: [], responsable: null });

describe("charge de l'équipe", () => {
  // Jeudi 3 décembre 2026 → dimanche 6 : 2 jours ouvrables puis la fin de semaine.
  const jours = joursDe("2026-12-03", 4, new Calendrier());
  it("jours ouvrables et fins de semaine", () => {
    expect(jours.map((j) => j.ouvrable)).toEqual([true, true, false, false]);
  });
  it("conflit = 2 chantiers le même jour ; jours ouvrables libres par employé et pour l'équipe", () => {
    const programmes = new Map([
      ["2026-12-03", [{ cle: "emp:a", nom: "Alex", type: "EMPLOYE" as const, chantiers: [ch("p1", "Pavé"), ch("p2", "Muret")] }, { cle: "st:x", nom: "Excavation X", type: "SOUS_TRAITANT" as const, chantiers: [ch("p1", "Pavé")] }]],
      ["2026-12-04", []],
    ]);
    const c = construireCharge(jours, programmes, [{ cle: "emp:a", nom: "Alex" }, { cle: "emp:b", nom: "Béa" }]);
    expect(c.conflits).toEqual([{ jour: "2026-12-03", cle: "emp:a", nom: "Alex", projets: ["Pavé", "Muret"] }]);
    expect(c.joursVides).toEqual(["2026-12-04"]);
    const alex = c.personnes.find((p) => p.cle === "emp:a")!;
    expect(alex).toMatchObject({ conflits: 1, joursLibres: ["2026-12-04"] });
    expect(c.personnes.find((p) => p.cle === "emp:b")!.joursLibres).toEqual(["2026-12-03", "2026-12-04"]);
    expect(c.personnes.find((p) => p.cle === "st:x")!).toMatchObject({ type: "SOUS_TRAITANT", joursLibres: [] });
    expect(c.jours[0]).toMatchObject({ jour: "2026-12-03", nbPersonnes: 2 });
  });
  it("congé (L2A-20) : un jour indisponible n'est pas libre, et un chantier ce jour-là est un conflit", () => {
    const programmes = new Map([["2026-12-03", [{ cle: "emp:a", nom: "Alex", type: "EMPLOYE" as const, chantiers: [ch("p1", "Pavé")] }]], ["2026-12-04", []]]);
    const indispos = new Map([["emp:a", new Map([["2026-12-03", "Vacances"], ["2026-12-04", "Vacances"]])]]);
    const c = construireCharge(jours, programmes, [{ cle: "emp:a", nom: "Alex" }], indispos);
    expect(c.conflits).toEqual([{ jour: "2026-12-03", cle: "emp:a", nom: "Alex", projets: ["Pavé", "Vacances (indisponible)"] }]);
    const alex = c.personnes.find((p) => p.cle === "emp:a")!;
    expect(alex).toMatchObject({ conflits: 1, joursLibres: [] });
    expect(alex.cases[1]).toMatchObject({ indispo: "Vacances", conflit: false });
  });
});
