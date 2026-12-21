import { describe, expect, it } from "vitest";
import { etapesCloture, type DonneesCloture } from "./cloture";

const base: DonneesCloture = {
  projectId: "p1", status: "EN_COURS", taches: [{ terminee: true }, { terminee: false }], deficiences: [{ faite: false }],
  photosApres: 0, facture: 1000, vendu: 4000, paye: false, avisDemande: false, calibration: [{ notee: true }, { notee: false }],
};
const etat = (l: ReturnType<typeof etapesCloture>) => Object.fromEntries(l.etapes.map((e) => [e.cle, e.etat]));

describe("clôture guidée", () => {
  it("rien de fait : chaque étape à faire, avec sa précision et son lien", () => {
    const l = etapesCloture(base);
    expect(etat(l)).toEqual({ TACHES: "a_faire", DEFICIENCES: "a_faire", PHOTOS_APRES: "a_faire", FACTURE_FINALE: "a_faire", PAIEMENT: "a_faire", AVIS: "a_faire", CALIBRATION: "a_faire" });
    expect(l).toMatchObject({ faites: 0, total: 7, complete: false });
    expect(l.etapes.find((e) => e.cle === "TACHES")!.detail).toBe("1 sur 2 encore ouverte");
    expect(l.etapes.find((e) => e.cle === "FACTURE_FINALE")!.detail).toBe("facturé en partie");
    expect(l.etapes.find((e) => e.cle === "PHOTOS_APRES")!.lien).toBe("/projets/p1?onglet=dossier#documents");
    expect(l.etapes.map((e) => e.detail ?? "").join(" ")).not.toMatch(/\$|\d+[,.]\d{2}/);
  });
  it("tout fait : complète ; sans tâche de l'estimateur ni Gantt = sans objet (non compté)", () => {
    const l = etapesCloture({ ...base, taches: [], deficiences: [], photosApres: 3, facture: 4000, paye: true, avisDemande: true, calibration: [] });
    expect(etat(l)).toMatchObject({ TACHES: "sans_objet", DEFICIENCES: "fait", PHOTOS_APRES: "fait", FACTURE_FINALE: "fait", CALIBRATION: "sans_objet" });
    expect(l).toMatchObject({ faites: 5, total: 5, complete: true });
    expect(l.etapes.find((e) => e.cle === "DEFICIENCES")!.detail).toBe("aucune déficience notée");
  });
  it("facture finale : facturé ≥ vendu, ou facturé sans soumission connue", () => {
    expect(etat(etapesCloture({ ...base, facture: 3999.995 }))).toMatchObject({ FACTURE_FINALE: "fait" });
    expect(etat(etapesCloture({ ...base, facture: 500, vendu: null }))).toMatchObject({ FACTURE_FINALE: "fait" });
    expect(etat(etapesCloture({ ...base, facture: 0, vendu: null }))).toMatchObject({ FACTURE_FINALE: "a_faire" });
  });
});
