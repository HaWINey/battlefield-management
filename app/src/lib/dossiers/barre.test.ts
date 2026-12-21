import { describe, expect, it } from "vitest";
import { dossiersDe, type EntreeDossiers } from "./barre";

const vide: EntreeDossiers = { projets: [], leads: [], fiches: [], planches: [], rendus: [], estimations: [], devis: [] };
const e = (o: Partial<EntreeDossiers>): EntreeDossiers => ({ ...vide, ...o });

describe("niveau dossier — barre d'étapes par projet", () => {
  it("un seul dossier : null (barre unique d'avant, à l'identique)", () => {
    expect(dossiersDe(vide)).toBeNull();
    expect(dossiersDe(e({ leads: [{ id: "L1", titre: "Cuisine" }], fiches: [{ id: "f", projectId: null, leadId: "L1" }], devis: [{ id: "q", leadId: "L1", projectId: null }] }))).toBeNull();
    // Un projet + des éléments sans lien : fusionnés dans le seul dossier.
    expect(dossiersDe(e({ projets: [{ id: "P1", nom: "Cuisine", leadId: "L1" }], fiches: [{ id: "f", projectId: "P1", leadId: null }], planches: [{ id: "p", projectId: null, leadId: null, ficheId: null, renduIds: [] }] }))).toBeNull();
  });

  it("projet terminé + nouvelle demande : deux barres, chaque élément dans la sienne", () => {
    const d = dossiersDe(e({
      projets: [{ id: "P1", nom: "Cuisine", leadId: "L1" }],
      leads: [{ id: "L2", titre: "Sous-sol" }, { id: "L1", titre: "Cuisine" }],
      fiches: [{ id: "f1", projectId: "P1", leadId: "L1" }, { id: "f2", projectId: null, leadId: "L2" }],
      planches: [
        { id: "p1", projectId: null, leadId: "L1", ficheId: null, renduIds: ["r1"] }, // via son lead (un seul projet)
        { id: "p2", projectId: null, leadId: null, ficheId: "f2", renduIds: ["r2"] }, // via sa fiche
      ],
      rendus: [{ id: "r1", leadId: null }, { id: "r2", leadId: null }, { id: "r3", leadId: "L2" }],
      estimations: [{ id: "e2", leadId: "L2", quoteId: null, projectId: null, ficheIds: [], plancheIds: [], renduIds: [] }],
      devis: [{ id: "q1", leadId: "L1", projectId: "P1" }],
    }));
    expect(d).toEqual([
      { cle: "projet:P1", titre: "Projet : Cuisine", projectId: "P1", nombres: { mesures: 1, materiaux: 1, rendus: 1, soumissions: 1 } },
      { cle: "lead:L2", titre: "Demande : Sous-sol", projectId: null, nombres: { mesures: 1, materiaux: 1, rendus: 2, soumissions: 1 } },
    ]);
  });

  it("lien évident par l'estimation (soumission → projet), même lead à deux projets ; le reste « à rattacher »", () => {
    const d = dossiersDe(e({
      projets: [{ id: "P2", nom: "Salle de bain", leadId: "L1" }, { id: "P1", nom: "Cuisine", leadId: "L1" }],
      leads: [{ id: "L1", titre: "Rénos" }],
      fiches: [{ id: "f1", projectId: null, leadId: "L1" }, { id: "f2", projectId: null, leadId: "L1" }],
      planches: [{ id: "p1", projectId: "P2", leadId: "L1", ficheId: null, renduIds: [] }],
      rendus: [{ id: "r1", leadId: "L1" }],
      estimations: [{ id: "e1", leadId: "L1", quoteId: "q1", projectId: "P1", ficheIds: ["f1"], plancheIds: [], renduIds: ["r1"] }],
      devis: [{ id: "q1", leadId: "L1", projectId: "P1" }, { id: "q2", leadId: "L1", projectId: "P2" }],
    }));
    expect(d?.map((x) => [x.cle, x.nombres])).toEqual([
      ["projet:P2", { mesures: 0, materiaux: 1, rendus: 0, soumissions: 1 }],
      ["projet:P1", { mesures: 1, materiaux: 0, rendus: 1, soumissions: 1 }],
      ["aucun", { mesures: 1, materiaux: 0, rendus: 0, soumissions: 0 }],
    ]);
    expect(d?.at(-1)?.titre).toBe("À rattacher à un dossier");
  });

  it("la clé projet de l'élément l'emporte ; un projet d'un autre client est ignoré", () => {
    const d = dossiersDe(e({
      projets: [{ id: "P1", nom: "A", leadId: null }, { id: "P2", nom: "B", leadId: null }],
      fiches: [{ id: "f1", projectId: "P1", leadId: null }, { id: "f2", projectId: "AUTRE", leadId: null }],
      planches: [{ id: "p1", projectId: "P2", leadId: null, ficheId: "f1", renduIds: [] }],
    }));
    expect(d?.map((x) => [x.cle, x.nombres.mesures, x.nombres.materiaux])).toEqual([["projet:P1", 1, 0], ["projet:P2", 0, 1], ["aucun", 1, 0]]);
  });
});
