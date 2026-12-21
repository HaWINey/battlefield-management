import { describe, expect, it } from "vitest";
import { creeraitUneBoucle } from "./cpm";

describe("boucles du Gantt (L2B-03)", () => {
  const chaine = [{ predecessorId: "A", successorId: "B" }, { predecessorId: "B", successorId: "C" }];

  it("chaîne A→B→C : le lien C→A est refusé, avec la chaîne qui boucle", () => {
    expect(creeraitUneBoucle(chaine, "C", "A")).toEqual(["A", "B", "C"]);
    expect(creeraitUneBoucle(chaine, "B", "A")).toEqual(["A", "B"]);
  });

  it("un lien parallèle ou dans le même sens est accepté", () => {
    expect(creeraitUneBoucle(chaine, "A", "C")).toBeNull();
    expect(creeraitUneBoucle(chaine, "A", "D")).toBeNull();
    expect(creeraitUneBoucle(chaine, "D", "C")).toBeNull();
  });

  it("une tâche liée à elle-même est une boucle", () => {
    expect(creeraitUneBoucle([], "A", "A")).toEqual(["A"]);
  });
});
