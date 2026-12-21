import { describe, expect, it } from "vitest";
import {
  cumulTaches,
  droitFeuille,
  ecarts,
  heuresParTache,
  heuresTacheFeuilles,
  jourValide,
  normaliserLignes,
  preremplir,
  refusTransition,
  tauxParTache,
  texteEcart,
  type LigneFeuille,
  type TacheJour,
} from "./feuille-equipe";

const tache = (id: string, o: Partial<TacheJour> = {}): TacheJour => ({ id, nom: `Tâche ${id}`, unite: "m²", quantitePrevue: null, heuresPrevues: null, assigneUserId: null, employes: [], ...o });
const H = (resourceId: string, heures: number, scheduleTaskId: string | null = null): LigneFeuille => ({ type: "HEURES", resourceId, heures, scheduleTaskId });
const Q = (scheduleTaskId: string, quantite: number, unite = "m²"): LigneFeuille => ({ type: "QUANTITE", scheduleTaskId, quantite, unite });

describe("préremplissage", () => {
  it("une ligne d'heures par personne (Gantt + pointage), heures pointées, une quantité vide par tâche", () => {
    const l = preremplir(
      [tache("t1", { employes: ["r1", "r2"] }), tache("t2", { employes: ["r2"], assigneUserId: "u3", unite: null })],
      [{ resourceId: "r1", userId: "u1", heures: 8 }, { resourceId: "r1", userId: "u1", heures: 0.5 }, { resourceId: "r4", userId: null, heures: 7 }],
      [{ id: "r1", nom: "Marc", userId: "u1" }, { id: "r2", nom: "Béa", userId: "u2" }, { id: "r4", nom: "Zoé", userId: null }],
    );
    const heures = l.filter((x) => x.type === "HEURES");
    expect(heures).toEqual([
      { type: "HEURES", resourceId: "r1", userId: null, scheduleTaskId: "t1", heures: 8.5 },
      { type: "HEURES", resourceId: "r2", userId: null, scheduleTaskId: null, heures: null },
      { type: "HEURES", resourceId: null, userId: "u3", scheduleTaskId: "t2", heures: null },
      { type: "HEURES", resourceId: "r4", userId: null, scheduleTaskId: null, heures: 7 },
    ]);
    expect(l.filter((x) => x.type === "QUANTITE")).toEqual([
      { type: "QUANTITE", scheduleTaskId: "t1", quantite: null, unite: "m²" },
      { type: "QUANTITE", scheduleTaskId: "t2", quantite: null, unite: "" },
    ]);
  });
  it("une seule tâche ce jour-là : tout le monde y est mis", () => {
    const l = preremplir([tache("t1")], [{ resourceId: "r9", userId: null, heures: 6 }], []);
    expect(l[0]).toMatchObject({ resourceId: "r9", scheduleTaskId: "t1", heures: 6 });
  });
  it("quart encore ouvert : heures vides", () => {
    const l = preremplir([], [{ resourceId: "r1", userId: null, heures: null }], []);
    expect(l).toEqual([{ type: "HEURES", resourceId: "r1", userId: null, scheduleTaskId: null, heures: null }]);
  });
});

describe("normalisation", () => {
  it("retire les lignes vides, arrondit", () => {
    const r = normaliserLignes([H("r1", 7.456), { type: "HEURES", resourceId: "r2", heures: null }, Q("t1", 42.123456), { type: "QUANTITE", scheduleTaskId: "t2", quantite: null, unite: "m" }]);
    expect(r).toEqual({ ok: true, lignes: [{ type: "HEURES", resourceId: "r1", userId: null, scheduleTaskId: null, heures: 7.46 }, { type: "QUANTITE", scheduleTaskId: "t1", quantite: 42.1235, unite: "m²" }] });
  });
  it("refuse : heures hors bornes, plus de 24 h par personne, doublons, quantité sans unité ou sans tâche", () => {
    expect(normaliserLignes([H("r1", 25)]).ok).toBe(false);
    expect(normaliserLignes([H("r1", -1)]).ok).toBe(false);
    expect(normaliserLignes([H("r1", 14, "t1"), H("r1", 11, "t2")]).ok).toBe(false);
    expect(normaliserLignes([H("r1", 4, "t1"), H("r1", 4, "t1")]).ok).toBe(false);
    expect(normaliserLignes([Q("t1", 4), Q("t1", 5)]).ok).toBe(false);
    expect(normaliserLignes([Q("t1", 4, " ")]).ok).toBe(false);
    expect(normaliserLignes([{ type: "QUANTITE", quantite: 3, unite: "m" }]).ok).toBe(false);
    expect(normaliserLignes([{ type: "HEURES", heures: 3 }]).ok).toBe(false);
    expect(normaliserLignes([{ type: "AUTRE" as "HEURES" }]).ok).toBe(false);
  });
  it("une personne sur deux tâches : permis", () => {
    expect(normaliserLignes([H("r1", 4, "t1"), H("r1", 4, "t2")]).ok).toBe(true);
  });
});

describe("taux réel par tâche", () => {
  it("heures liées à la tâche ; prévu = quantité prévue ÷ heures prévues", () => {
    const t = tauxParTache([H("r1", 4, "t1"), H("r2", 4, "t1"), H("r3", 6, "t2"), Q("t1", 42), Q("t2", 18, "m")], [{ id: "t1", quantitePrevue: 100, heuresPrevues: 20 }, { id: "t2", quantitePrevue: null, heuresPrevues: null }]);
    expect(t).toEqual([
      { scheduleTaskId: "t1", quantite: 42, unite: "m²", heures: 8, taux: 5.25, tauxPrevu: 5 },
      { scheduleTaskId: "t2", quantite: 18, unite: "m", heures: 6, taux: 3, tauxPrevu: null },
    ]);
  });
  it("heures sans tâche : à la seule tâche de la feuille, sinon non réparties (taux inconnu)", () => {
    expect(tauxParTache([H("r1", 8), H("r2", 8), Q("t1", 40)])[0]).toMatchObject({ heures: 16, taux: 2.5 });
    const deux = [H("r1", 8), Q("t1", 40), Q("t2", 10)];
    expect(tauxParTache(deux).map((x) => x.taux)).toEqual([null, null]);
    expect(heuresParTache(deux).nonReparties).toBe(8);
  });
  it("quantité nulle ignorée", () => {
    expect(tauxParTache([H("r1", 8, "t1"), Q("t1", 0)])).toEqual([]);
  });
});

describe("écarts avec le pointage (signal, jamais corrigé)", () => {
  const pointages = [{ resourceId: "r1", userId: null, heures: 9 }, { resourceId: "r2", userId: null, heures: 8 }, { resourceId: "r3", userId: null, heures: 4 }, { resourceId: "r4", userId: null, heures: null }];
  it("9 h pointées, 7 h sur la feuille : signalé ; 0,5 h ou moins : rien ; absent de la feuille : signalé ; quart ouvert : signalé", () => {
    const e = ecarts([H("r1", 7), H("r2", 7.5), H("r4", 8)], pointages);
    expect(e.map((x) => [x.cle, x.ecart, x.enCours])).toEqual([
      ["emp:r4", 8, true],
      ["emp:r3", -4, false],
      ["emp:r1", -2, false],
    ]);
    expect(texteEcart("Marc", e[2])).toContain("7 h sur la feuille, 9 h au pointage (");
    expect(texteEcart("Zoé", e[0])).toContain("quart encore ouvert");
  });
  it("les heures sur deux tâches s'additionnent", () => {
    expect(ecarts([H("r1", 4, "t1"), H("r1", 5, "t2")], [pointages[0]])).toEqual([]);
  });
});

describe("cumul des feuilles approuvées (taux réels)", () => {
  it("additionne quantités et heures par tâche, ignore les jours sans heures attribuées", () => {
    const c = cumulTaches([
      { jour: "2026-12-21", lignes: [H("r1", 8, "t1"), Q("t1", 40)] },
      { jour: "2026-12-22", lignes: [H("r1", 4, "t1"), Q("t1", 30)] },
      { jour: "2026-12-23", lignes: [H("r1", 8), Q("t1", 50), Q("t2", 5)] },
    ]);
    expect(c.get("t1")).toEqual({ quantite: 70, heures: 12, dernierJour: "2026-12-22" });
    expect(c.has("t2")).toBe(false);
  });
  it("heures de la tâche dans les feuilles (calibration)", () => {
    expect(heuresTacheFeuilles([{ lignes: [H("r1", 8, "t1"), H("r2", 3, "t2")] }, { lignes: [H("r1", 6), Q("t1", 3)] }], "t1")).toBe(14);
  });
});

describe("droits et statuts", () => {
  const base = { userId: "u1", responsable: false, affecte: false, chefId: null as string | null };
  it("bureau : tout ; chargé de projet : ses projets ; terrain : affecté ce jour-là, écrit s'il est le chef ou si la feuille n'existe pas", () => {
    expect(droitFeuille({ ...base, role: "OFFICE" })).toEqual({ lire: true, ecrire: true, bureau: true });
    expect(droitFeuille({ ...base, role: "CHARGE_PROJET" })).toMatchObject({ lire: false, ecrire: false });
    expect(droitFeuille({ ...base, role: "CHARGE_PROJET", responsable: true })).toMatchObject({ lire: true, ecrire: true, bureau: false });
    expect(droitFeuille({ ...base, role: "FIELD" })).toMatchObject({ lire: false, ecrire: false });
    expect(droitFeuille({ ...base, role: "FIELD", affecte: true })).toMatchObject({ lire: true, ecrire: true });
    expect(droitFeuille({ ...base, role: "FIELD", affecte: true, chefId: "u1" })).toMatchObject({ lire: true, ecrire: true });
    expect(droitFeuille({ ...base, role: "FIELD", affecte: true, chefId: "u2" })).toMatchObject({ lire: true, ecrire: false });
    expect(droitFeuille({ ...base, role: "COMPTABLE", responsable: true, affecte: true })).toMatchObject({ lire: false, ecrire: false });
  });
  it("transitions : soumettre une fois, approuver = bureau, approuvée = verrouillée", () => {
    expect(refusTransition("BROUILLON", "SOUMISE", false)).toBeNull();
    expect(refusTransition("SOUMISE", "SOUMISE", false)).not.toBeNull();
    expect(refusTransition("SOUMISE", "APPROUVEE", false)).not.toBeNull();
    expect(refusTransition("SOUMISE", "APPROUVEE", true)).toBeNull();
    expect(refusTransition("BROUILLON", "APPROUVEE", true)).toBeNull();
    expect(refusTransition("APPROUVEE", "APPROUVEE", true)).not.toBeNull();
  });
  it("jour valide", () => {
    expect(jourValide("2026-12-21")).toBe(true);
    expect(jourValide("2026-02-30")).toBe(false);
    expect(jourValide("21-12-2026")).toBe(false);
    expect(jourValide(null)).toBe(false);
  });
});
