import { describe, expect, it } from "vitest";
import { lireARetenir, textesPourEquipe } from "./a-retenir";
import { texteProgramme, messageCanal, type ChantierDuJour } from "./programme";

describe("à retenir / à surveiller", () => {
  const brut = [
    { id: "a", texte: "Chien dans la cour", important: false, creeLe: "2026-11-30T10:00:00Z", par: "L'admin" },
    { id: "b", texte: "Tuyau de gaz derrière le mur nord", important: true, creeLe: "2026-11-29T10:00:00Z", par: null },
    { id: "c", texte: "   ", important: true },
    "n'importe quoi",
  ];
  it("lecture tolérante : entrées invalides ignorées, importants d'abord", () => {
    const p = lireARetenir(brut);
    expect(p.map((x) => x.id)).toEqual(["b", "a"]);
    expect(lireARetenir(null)).toEqual([]);
    expect(textesPourEquipe(p)).toEqual(["❗ Tuyau de gaz derrière le mur nord", "Chien dans la cour"]);
  });
  it("le programme de l'équipe les reprend ; un point qui contient un montant n'y va jamais", () => {
    const c: ChantierDuJour = { projectId: "p", projet: "Cuisine", adresse: "1 rue A", heure: "07:00", taches: ["Démolition"], equipement: [], responsable: null, aSurveiller: ["❗ Tuyau de gaz derrière le mur nord", "Comptoir à 4 500 $ : ne pas l'égratigner"] };
    const t = texteProgramme({ nom: "Maxime", chantiers: [c] }, "2026-12-01", { entreprise: "Exemple" });
    expect(t).toContain("⚠ ❗ Tuyau de gaz derrière le mur nord");
    expect(t).not.toContain("4 500");
    const m = messageCanal(c, "2026-12-01", [{ nom: "Maxime", userId: null, type: "EMPLOYE", taches: ["Démolition"] }]);
    expect(m).toContain("⚠ À surveiller : ❗ Tuyau de gaz derrière le mur nord");
    expect(m).not.toContain("4 500");
  });
});
