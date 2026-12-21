import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { CHAMPS_PROJET, COLONNES_PROJET } from "./fusion";

/**
 * Complétude de la fusion de projets (SPEC fusion-projets §3.1) : toute colonne du schéma qui porte un id de projet
 * (projectId, projetId, projetIndiqueId, ou clé étrangère vers Project) doit être dans COLONNES_PROJET — déplacée,
 * traitée à part ou ignorée avec sa raison. Une nouvelle table liée aux projets fait échouer ce test tant que la fusion
 * ne sait pas quoi en faire (sinon le projet absorbé ne pourrait plus être supprimé, ou la cascade emporterait ses lignes).
 */
const modeles = Prisma.dmmf.datamodel.models;
const NOMS = /^(projectId|projetId|projetIndiqueId)$/;

describe("fusion de projets : complétude des colonnes", () => {
  it("toute colonne qui pointe vers un projet est dans COLONNES_PROJET", () => {
    const attendues = new Set<string>();
    for (const m of modeles) {
      if (m.name === "Project") continue;
      for (const f of m.fields) {
        if (f.kind === "scalar" && NOMS.test(f.name)) attendues.add(`${m.name}.${f.name}`);
        if (f.kind === "object" && f.type === "Project") for (const c of f.relationFromFields ?? []) attendues.add(`${m.name}.${c}`);
      }
    }
    const connues = new Set(COLONNES_PROJET.map((c) => `${c.modele}.${c.colonne}`));
    expect([...attendues].filter((x) => !connues.has(x)), "colonne de projet absente de COLONNES_PROJET (lib/projects/fusion.ts)").toEqual([]);
    expect(attendues.size).toBeGreaterThanOrEqual(39);
  });

  it("aucune colonne périmée ou en double dans COLONNES_PROJET", () => {
    const cles = COLONNES_PROJET.map((c) => `${c.modele}.${c.colonne}`);
    expect(new Set(cles).size).toBe(cles.length);
    for (const c of COLONNES_PROJET) {
      const m = modeles.find((x) => x.name === c.modele);
      expect(m, c.modele).toBeTruthy();
      expect(m!.fields.some((f) => f.name === c.colonne && f.kind === "scalar"), `${c.modele}.${c.colonne}`).toBe(true);
    }
  });

  it("une colonne traitée à part ou ignorée dit pourquoi", () => {
    for (const c of COLONNES_PROJET) if (c.traitement !== "deplacee") expect(c.raison, `${c.modele}.${c.colonne}`).toBeTruthy();
  });

  it("les tables comptables ne sont jamais déplacées (décision 1 : refus)", () => {
    for (const m of ["JournalLine", "Bill", "BillLine", "Expense"]) expect(COLONNES_PROJET.find((c) => c.modele === m)?.traitement, m).toBe("a_part");
  });

  it("chaque champ du modèle Project a un traitement décrit dans CHAMPS_PROJET", () => {
    const champs = modeles.find((m) => m.name === "Project")!.fields.filter((f) => f.kind !== "object").map((f) => f.name);
    expect(champs.filter((c) => !(c in CHAMPS_PROJET)), "champ de Project absent de CHAMPS_PROJET (lib/projects/fusion.ts)").toEqual([]);
    expect(Object.keys(CHAMPS_PROJET).filter((c) => !champs.includes(c)), "champ périmé dans CHAMPS_PROJET").toEqual([]);
  });
});
