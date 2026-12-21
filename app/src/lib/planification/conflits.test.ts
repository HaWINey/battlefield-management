import { describe, expect, it } from "vitest";
import { detecterConflits, type AffectationPlage } from "./conflits";

const aff = (tacheId: string, projectId: string, cle: string, du: string, au: string): AffectationPlage => ({
  tacheId, tache: `Tâche ${tacheId}`, projectId, projet: `Projet ${projectId}`, cle, ressource: cle === "res:pelle" ? "Excavatrice" : "Alex", du, au,
});

describe("conflits de ressources (L2A-20)", () => {
  it("même machine sur deux projets qui se chevauchent → 1 conflit, avec les jours communs", () => {
    const c = detecterConflits([aff("a", "p1", "res:pelle", "2026-12-14", "2026-12-16"), aff("b", "p2", "res:pelle", "2026-12-16", "2026-12-18")]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ genre: "PROJETS", ressource: "Excavatrice", du: "2026-12-16", au: "2026-12-16", tache: { tacheId: "a" }, autre: { tacheId: "b" } });
  });

  it("même projet ou plages disjointes : aucun conflit ici (le Gantt du projet s'en charge)", () => {
    expect(detecterConflits([aff("a", "p1", "res:pelle", "2026-12-14", "2026-12-16"), aff("b", "p1", "res:pelle", "2026-12-15", "2026-12-15")])).toEqual([]);
    expect(detecterConflits([aff("a", "p1", "res:pelle", "2026-12-14", "2026-12-15"), aff("b", "p2", "res:pelle", "2026-12-16", "2026-12-17")])).toEqual([]);
  });

  it("congé + tâche → 1 conflit", () => {
    const c = detecterConflits([aff("a", "p1", "usr:alex", "2026-12-14", "2026-12-18")], [{ cle: "usr:alex", titre: "Vacances", du: "2026-12-17", au: "2026-12-24" }, { cle: "usr:bea", titre: "Congé", du: "2026-12-14", au: "2026-12-14" }]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ genre: "INDISPONIBLE", indispo: "Vacances", du: "2026-12-17", au: "2026-12-18" });
  });

  it("une tâche vue deux fois pour la même personne (assignée + affectée) ne compte qu'une fois", () => {
    const c = detecterConflits([aff("a", "p1", "usr:alex", "2026-12-14", "2026-12-14"), aff("a", "p1", "usr:alex", "2026-12-14", "2026-12-14"), aff("b", "p2", "usr:alex", "2026-12-14", "2026-12-14")]);
    expect(c).toHaveLength(1);
  });
});
