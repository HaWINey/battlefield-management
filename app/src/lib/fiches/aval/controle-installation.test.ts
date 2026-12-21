import { describe, expect, it } from "vitest";
import type { FicheSaisie, Mesure } from "../types";
import { NON_MESUREE } from "../types";
import { CUISINE } from "../exemples";
import { cibleValide, controlerInstallation } from "./controle-installation";
import { etapeApresReleve } from "./etape-lead";

const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });

const REF: FicheSaisie = {
  type: "CUISINE",
  nom: "Cuisine",
  hauteurPlafond: C(2438),
  murs: [
    { ref: "m1", direction: "E", longueur: C(4000), nom: "Mur de l'évier" },
    { ref: "m2", direction: "S", longueur: C(3000) },
    { ref: "m3", direction: "O", longueur: C(4000) },
    { ref: "m4", direction: "N", longueur: C(3000) },
  ],
  elements: [
    { ref: "f", type: "FENETRE", nom: null, murRef: "m1", position: C(1500), largeur: C(1000), profondeur: NON_MESUREE, hauteur: C(1200), hauteurSol: C(1000), note: null },
    { ref: "lv", type: "LAVE_VAISSELLE", nom: null, murRef: "m1", position: NON_MESUREE, coin: "DEBUT", largeur: C(610), profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, note: null },
  ],
  controles: [{ ref: "d1", deMurRef: "m1", aMurRef: "m3", longueur: C(5003) }],
};

describe("controlerInstallation", () => {
  it("tout dans la tolérance : conforme", () => {
    const r = controlerInstallation(REF, [
      { cible: "mur:m1", mm: 4002 },
      { cible: "mur:m1", mm: 4004 }, // deux prises : moyenne 4003
      { cible: "plafond", mm: 2436 },
      { cible: "element:f:largeur", mm: 1001 },
    ]);
    expect(r.verdict).toBe("CONFORME");
    expect(r.aAjuster).toBe(0);
    const m1 = r.lignes.find((l) => l.cible === "mur:m1")!;
    expect(m1).toMatchObject({ mesureMm: 4003, prises: 2, ecartMm: 3, verdict: "CONFORME", referenceEtat: "CONFIRMEE" });
    expect(m1.libelle).toBe("Mur 1 (Mur de l'évier) : longueur");
    expect(r.resume).toMatch(/^Conforme : 3 mesures/);
  });

  it("hors tolérance : à ajuster, le pire écart en tête", () => {
    const r = controlerInstallation(REF, [
      { cible: "mur:m2", mm: 2985 },
      { cible: "mur:m3", mm: 4009 },
      { cible: "mur:m4", mm: 3001 },
    ], { toleranceMm: 6 });
    expect(r.verdict).toBe("A_AJUSTER");
    expect(r.aAjuster).toBe(2);
    expect(r.lignes[0]).toMatchObject({ cible: "mur:m2", ecartMm: -15, verdict: "A_AJUSTER" });
    expect(r.lignes[1]).toMatchObject({ cible: "mur:m3", ecartMm: 9 });
    expect(r.pireEcartMm).toBe(15);
    expect(r.resume).toContain("-15 mm");
  });

  it("tolérance par sorte de mesure", () => {
    const r = controlerInstallation(REF, [{ cible: "plafond", mm: 2450 }], { toleranceMm: 3, tolerances: { plafond: 15 } });
    expect(r.lignes[0]).toMatchObject({ toleranceMm: 15, verdict: "CONFORME" });
  });

  it("diagonale relevée comme référence, sinon calculée depuis le plan ; position déduite du coin", () => {
    const r = controlerInstallation(REF, [
      { cible: "diagonale:m3:m1", mm: 5000 },
      { cible: "diagonale:m2:m4", mm: 5000 },
      { cible: "element:lv:position", mm: 2 },
    ]);
    const d1 = r.lignes.find((l) => l.cible === "diagonale:m3:m1")!;
    expect(d1).toMatchObject({ referenceMm: 5003, referenceEtat: "CONFIRMEE", ecartMm: -3 });
    const d2 = r.lignes.find((l) => l.cible === "diagonale:m2:m4")!;
    // Calculée par le moteur : la diagonale relevée à 5003 « ouvre » un peu la pièce, l'autre diagonale fait 4997.
    expect(d2).toMatchObject({ referenceMm: 4997, referenceEtat: "CALCULEE", ecartMm: 3, verdict: "CONFORME" });
    expect(r.lignes.find((l) => l.cible === "element:lv:position")).toMatchObject({ referenceMm: 0, referenceEtat: "CALCULEE", ecartMm: 2 });
  });

  it("référence non mesurée : non comparable ; cibles inconnues mises à part ; mesures non reprises listées", () => {
    const r = controlerInstallation(CUISINE, [
      { cible: "element:e9:largeur", mm: 810 },
      { cible: "mur:inexistant", mm: 1000 },
      { cible: "n'importe quoi", mm: 5 },
    ]);
    expect(r.lignes[0]).toMatchObject({ verdict: "NON_COMPARABLE", ecartMm: null });
    expect([...r.inconnues].sort()).toEqual(["mur:inexistant", "n'importe quoi"]);
    expect(r.verdict).toBe("INCOMPLET");
    expect(r.nonReprises.some((x) => x.cible === "mur:m1")).toBe(true);
    // m4 est estimé : pas exigé à la reprise.
    expect(r.nonReprises.some((x) => x.cible === "mur:m4")).toBe(false);
  });

  it("forme des cibles (même écriture que le journal des mesures)", () => {
    expect(cibleValide("mur:abc")).toBe(true);
    expect(cibleValide("element:abc:hauteurSol")).toBe(true);
    expect(cibleValide("element:abc:couleur")).toBe(false);
    expect(cibleValide("diagonale:a:b")).toBe(true);
  });
});

describe("etapeApresReleve", () => {
  it("avance jusqu'à « Soumission à faire », jamais de recul", () => {
    for (const s of ["NOUVEAU", "CONTACTE", "APPEL_SANS_REPONSE", "RDV_BOOKE"]) expect(etapeApresReleve(s)).toBe("SOUMISSION_A_FAIRE");
    for (const s of ["SOUMISSION_A_FAIRE", "PROPOSITION_3D", "SOUMISSION", "GAGNE", "PERDU", "PLUS_TARD", null]) expect(etapeApresReleve(s)).toBeNull();
  });
});
