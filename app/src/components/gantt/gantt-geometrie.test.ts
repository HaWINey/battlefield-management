import { describe, expect, it } from "vitest";
import {
  appliquerGlisse,
  bornes,
  cheminArrondi,
  deltaJours,
  dureeTexte,
  encreSur,
  enRetard,
  entetes,
  estOuvrable,
  etiquetteDedans,
  jourNum,
  jourSemaine,
  jourStr,
  joursOuvrables,
  plagesNonOuvrables,
  pointsFleche,
  positionBarre,
  progressionDepuis,
} from "./gantt-geometrie";

const J = jourNum;

describe("jours", () => {
  it("lit un jour enregistré à minuit UTC sans décalage", () => {
    expect(jourStr(J("2026-12-01T00:00:00.000Z"))).toBe("2026-12-01");
    expect(jourStr(J("2026-12-01"))).toBe("2026-12-01");
    expect(J("2026-12-02") - J("2026-12-01")).toBe(1);
    expect(J("2027-03-15") - J("2027-03-14")).toBe(1); // passage à l'heure d'été sans effet
  });
  it("jour de la semaine et jours ouvrables du Québec", () => {
    expect(jourSemaine(J("2026-11-30"))).toBe(1); // lundi
    expect(estOuvrable(J("2026-12-05"))).toBe(false); // samedi
    expect(estOuvrable(J("2026-12-25"))).toBe(false); // Noël (vendredi)
    expect(estOuvrable(J("2026-06-24"))).toBe(false); // Fête nationale
    expect(estOuvrable(J("2026-12-24"))).toBe(true);
    expect(joursOuvrables(J("2026-12-21"), J("2026-12-28"))).toBe(5); // lun→lun, sans Noël ni la fin de semaine
  });
  it("durée au pluriel", () => {
    expect(dureeTexte(1)).toBe("1 jour ouvrable");
    expect(dureeTexte(4)).toBe("4 jours ouvrables");
  });
});

describe("bornes", () => {
  it("part d'un lundi une semaine avant et finit trois semaines après", () => {
    const b = bornes([{ debut: J("2026-12-03"), fin: J("2026-12-20") }], J("2026-12-10"));
    expect(jourSemaine(b.origine)).toBe(1);
    expect(b.origine).toBeLessThanOrEqual(J("2026-12-03") - 7);
    expect(b.origine + b.nbJours - 1).toBeGreaterThanOrEqual(J("2026-12-20") + 21);
    expect(b.premier).toBe(J("2026-12-03"));
    expect(b.dernier).toBe(J("2026-12-20"));
  });
  it("inclut aujourd'hui s'il est proche, pas s'il est très loin", () => {
    const proche = bornes([{ debut: J("2027-01-10"), fin: J("2027-01-20") }], J("2026-12-01"));
    expect(proche.origine).toBeLessThanOrEqual(J("2026-12-01"));
    const loin = bornes([{ debut: J("2028-01-10"), fin: J("2028-01-20") }], J("2026-12-01"));
    expect(loin.origine).toBeGreaterThan(J("2027-12-01"));
  });
  it("sans tâche : six semaines autour d'aujourd'hui", () => {
    const b = bornes([], J("2026-12-01"));
    expect(b.nbJours).toBeGreaterThanOrEqual(42);
  });
});

describe("en-têtes", () => {
  it("coupe les mois au bon jour et grise les jours non ouvrables", () => {
    const origine = J("2026-11-30");
    const { mois, graduations } = entetes(origine, 14, "jour");
    expect(mois).toHaveLength(2);
    expect(mois[0].largeur).toBe(40); // 30 novembre
    expect(mois[1].x).toBe(40);
    expect(graduations).toHaveLength(14);
    expect(graduations[0].lettre).toBe("L");
    expect(graduations[5].nonOuvrable).toBe(true); // samedi 5 décembre
    expect(graduations[1].nonOuvrable).toBe(false);
  });
  it("zoom Mois : une graduation par semaine, au lundi", () => {
    const { graduations } = entetes(J("2026-11-30"), 28, "mois");
    expect(graduations.map((g) => g.libelle)).toEqual(["30", "7", "14", "21"]);
    expect(graduations[1].x).toBe(7 * 6);
  });
  it("fusionne samedi-dimanche en une plage et marque les fériés", () => {
    const p = plagesNonOuvrables(J("2026-12-21"), 14, 10);
    // 25 déc. (ven.) + 26-27 = une plage de 3 jours ; 1er janv. (ven.) + 2-3 = une autre.
    expect(p[0]).toEqual({ x: 40, largeur: 30, ferie: true });
    expect(p[1]).toEqual({ x: 110, largeur: 30, ferie: true });
    expect(p).toHaveLength(2);
  });
});

describe("barres", () => {
  it("position d'une tâche (dernier jour inclus) et d'un jalon (centré)", () => {
    const o = J("2026-11-30");
    expect(positionBarre(J("2026-12-01"), J("2026-12-03"), false, o, 20)).toEqual({ x: 20, largeur: 60, sortie: 80, entree: 20 });
    const j = positionBarre(J("2026-12-01"), J("2026-12-01"), true, o, 20);
    expect(j.x).toBe(30);
    expect(j.largeur).toBe(0);
    expect(j.sortie).toBeGreaterThan(j.entree);
  });
  it("une fin avant le début reste une barre d'un jour", () => {
    expect(positionBarre(10, 8, false, 0, 10).largeur).toBe(10);
  });
  it("étiquette dans la barre seulement si elle tient", () => {
    expect(etiquetteDedans("Démolition", 200)).toBe(true);
    expect(etiquetteDedans("Démolition", 40)).toBe(false);
  });
  it("retard : fin passée et pas terminée", () => {
    expect(enRetard(5, 50, 10)).toBe(true);
    expect(enRetard(5, 100, 10)).toBe(false);
    expect(enRetard(10, 0, 10)).toBe(false);
  });
  it("encre lisible", () => {
    expect(encreSur("#ffffff")).toBe("sombre");
    expect(encreSur("#fde047")).toBe("sombre");
    expect(encreSur("#1e3a8a")).toBe("clair");
    expect(encreSur("#db2777")).toBe("clair");
    expect(encreSur(null)).toBe("clair");
    expect(encreSur("hsl(var(--primary))")).toBe("clair");
  });
});

describe("glissement", () => {
  it("aimante au jour", () => {
    expect(deltaJours(19, 40)).toBe(0);
    expect(deltaJours(21, 40)).toBe(1);
    expect(deltaJours(-61, 40)).toBe(-2);
    expect(Object.is(deltaJours(-1, 40), 0)).toBe(true);
  });
  it("déplace, étire et rétrécit sans inverser les dates", () => {
    const b = { debut: 10, fin: 14 };
    expect(appliquerGlisse(b, "deplacer", 3, false)).toEqual({ debut: 13, fin: 17 });
    expect(appliquerGlisse(b, "debut", -2, false)).toEqual({ debut: 8, fin: 14 });
    expect(appliquerGlisse(b, "debut", 9, false)).toEqual({ debut: 14, fin: 14 });
    expect(appliquerGlisse(b, "fin", 2, false)).toEqual({ debut: 10, fin: 16 });
    expect(appliquerGlisse(b, "fin", -9, false)).toEqual({ debut: 10, fin: 10 });
  });
  it("un jalon ne fait que se déplacer", () => {
    expect(appliquerGlisse({ debut: 10, fin: 10 }, "fin", 3, true)).toEqual({ debut: 13, fin: 13 });
  });
  it("progression par pas de 5, bornée", () => {
    expect(progressionDepuis(20, 50, 100)).toBe(70);
    expect(progressionDepuis(20, 12, 100)).toBe(30);
    expect(progressionDepuis(90, 80, 100)).toBe(100);
    expect(progressionDepuis(10, -80, 100)).toBe(0);
  });
});

describe("flèches", () => {
  it("assez de place : trois segments", () => {
    expect(pointsFleche(100, 20, 160, 64)).toEqual([[100, 20], [108, 20], [108, 64], [160, 64]]);
  });
  it("successeur qui commence avant : contourne par l'interligne", () => {
    const p = pointsFleche(100, 20, 90, 64, 44);
    expect(p).toHaveLength(6);
    expect(p[2][1]).toBe(42); // entre les deux rangées
    expect(p[3][0]).toBe(82);
    expect(p[5]).toEqual([90, 64]);
  });
  it("chemin arrondi", () => {
    expect(cheminArrondi([[0, 0], [10, 0], [10, 20], [30, 20]], 4)).toBe("M0,0 L6,0 Q10,0 10,4 L10,16 Q10,20 14,20 L30,20");
    expect(cheminArrondi([[0, 0], [0, 0]])).toBe("");
    expect(cheminArrondi([[0, 0], [5, 0], [5, 0], [5, 10]], 4)).toBe("M0,0 L2.5,0 Q5,0 5,2.5 L5,10");
  });
});
