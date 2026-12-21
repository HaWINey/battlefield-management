import { describe, it, expect } from "vitest";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { lireProposition, consigneIa } from "./ia";
import type { AssemblageIa } from "./ia";

const assemblages: AssemblageIa[] = [
  { code: "PATIO_PAVE", nom: "Patio de pavé", typeSoumission: "EXTERIEUR", unite: "pi²", parametres: [{ cle: "surface", type: "nombre", unite: "pi²", requis: true }, { cle: "coupes", type: "choix", options: ["peu", "moyen"], defaut: "moyen" }] },
];
const base = { typeSoumission: "EXTERIEUR", options: [{ titre: "Patio", lignes: [{ assemblyCode: "PATIO_PAVE", mesures: { surface: 180, inventee: 3 }, confiance: "haute", justification: "15 × 12 pi" }] }], questionsAPoser: ["Profondeur du sol?"], hypotheses: [] };

describe("R30–R33 — IA encadrée", () => {
  it("R30 — proposition valide : mesures limitées aux paramètres de l'assemblage", () => {
    const r = lireProposition(base, assemblages);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.proposition.options[0].lignes[0].mesures).toEqual({ surface: 180 });
  });
  it("R31 — l'IA retourne un prix → rejeté par la validation", () => {
    const avecPrix = { ...base, options: [{ ...base.options[0], lignes: [{ ...base.options[0].lignes[0], prix: 5000 }] }] };
    const r = lireProposition(avecPrix, assemblages);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toMatch(/prix/);
    expect(lireProposition({ ...base, heures: 12 }, assemblages).ok).toBe(false);
  });
  it("R31 — assemblage inconnu : retiré des lignes et signalé à l'estimateur", () => {
    const r = lireProposition({ ...base, options: [{ titre: "Spa", lignes: [{ assemblyCode: "INCONNU", description: "Déplacement du spa", mesures: {} }] }] }, assemblages);
    expect(r.ok && r.inconnus).toEqual(["Spa : Déplacement du spa"]);
  });
  it("R33 — schéma strict : type inconnu refusé", () => {
    expect(lireProposition({ ...base, typeSoumission: "PISCINE" }, assemblages).ok).toBe(false);
  });
  it("consigne : codes exacts et interdiction des prix", () => {
    const c = consigneIa(IDENTITE_OPERATRICE, assemblages, [{ code: "ACCES", choix: ["aucun", "difficile"] }]);
    expect(c).toContain("PATIO_PAVE");
    expect(c).toMatch(/INTERDIT : aucun prix/);
  });
});
