import { describe, expect, it } from "vitest";
import { assemblerTableauJour, heuresDuQuart, jourDemande, texteHoraire, type EntreeTableauJour, type TacheBrute } from "./jour";

const projet = (id: string, nom: string, heure = "07:00"): TacheBrute["projet"] => ({ id, numero: null, nom, adresse: `${nom} rue, Lévis`, heure, responsable: "Jean" });
const tache = (id: string, p: TacheBrute["projet"], o: Partial<TacheBrute> = {}): TacheBrute => ({ id, nom: `Tâche ${id}`, projet: p, assigne: null, sousTraitant: null, affectations: [], ...o });
const emp = (resourceId: string, nom: string, assignmentId = `a-${resourceId}`) => ({ assignmentId, resourceId, nom, type: "EMPLOYE" as const, actif: true });

const base = (o: Partial<EntreeTableauJour> = {}): EntreeTableauJour => ({
  jour: "2026-12-21",
  taches: [],
  employes: [{ id: "r1", nom: "Marc Tremblay", userId: "u1" }, { id: "r2", nom: "Béa Roy", userId: "u2" }, { id: "r3", nom: "Zoé Côté", userId: null }],
  machines: [{ id: "m1", nom: "Excavatrice", type: "EQUIPEMENT" }, { id: "m2", nom: "Mini-chargeuse", type: "EQUIPEMENT" }],
  vehicules: [{ id: "v1", nom: "Exemple 01", type: "CAMION", horsService: false, conducteurId: "r1" }, { id: "v2", nom: "Exemple 02", type: "CAMION", horsService: false, conducteurId: null }],
  besoins: [],
  indispos: new Map(),
  pointages: [],
  ...o,
});

describe("tableau du jour", () => {
  const pave = projet("p1", "Pavé Lévis", "07:30");
  const muret = projet("p2", "Muret Charny", "07:00");

  it("grille par chantier : employés (assignation directe + affectation), machines, camion du conducteur, disponibles", () => {
    const t = assemblerTableauJour(base({
      taches: [
        tache("t1", pave, { assigne: { userId: "u1", nom: "Marc (compte)" }, affectations: [{ assignmentId: "x1", resourceId: "m1", nom: "Excavatrice", type: "EQUIPEMENT", actif: true }] }),
        tache("t2", pave, { affectations: [emp("r1", "Marc Tremblay", "x2")], sousTraitant: "Clôtures ABC" }),
      ],
      besoins: [{ projectId: "p1", description: "Plaque vibrante (location)", mode: "LOCATION", statut: "RESERVE" }],
    }));
    expect(t.chantiers).toHaveLength(1);
    const c = t.chantiers[0];
    expect(c.taches.map((x) => x.id)).toEqual(["t1", "t2"]);
    // Compte u1 = fiche r1 : une seule personne, deux tâches, une affectation retirable.
    expect(c.employes).toEqual([expect.objectContaining({ cle: "emp:r1", nom: "Marc Tremblay", taches: ["Tâche t1", "Tâche t2"], affectations: [{ assignmentId: "x2", tache: "Tâche t2" }], conflit: false })]);
    expect(c.machines).toEqual([expect.objectContaining({ resourceId: "m1", affectations: [{ assignmentId: "x1", tache: "Tâche t1" }] })]);
    expect(c.vehicules).toEqual([expect.objectContaining({ vehicleId: "v1", conducteur: "Marc Tremblay" })]);
    expect(c.sousTraitants).toEqual(["Clôtures ABC"]);
    expect(c.besoins).toEqual([{ description: "Plaque vibrante (location)", mode: "LOCATION", statut: "RESERVE" }]);
    expect(t.disponibles.employes.map((e) => e.resourceId)).toEqual(["r2", "r3"]);
    expect(t.disponibles.machines.map((m) => m.resourceId)).toEqual(["m2"]);
    expect(t.disponibles.vehicules).toEqual([expect.objectContaining({ vehicleId: "v2", conducteur: null })]);
    expect(t.conflits).toEqual([]);
  });

  it("conflits : personne et machine sur deux chantiers, camion qui suit son conducteur, absent placé, camion hors service", () => {
    const t = assemblerTableauJour(base({
      taches: [
        tache("t1", pave, { affectations: [emp("r1", "Marc Tremblay", "x1"), emp("r2", "Béa Roy", "x3"), { assignmentId: "x5", resourceId: "m1", nom: "Excavatrice", type: "EQUIPEMENT", actif: true }] }),
        tache("t2", muret, { affectations: [emp("r1", "Marc Tremblay", "x2"), { assignmentId: "x4", resourceId: "m1", nom: "Excavatrice", type: "EQUIPEMENT", actif: true }] }),
      ],
      vehicules: [{ id: "v1", nom: "Exemple 01", type: "CAMION", horsService: true, conducteurId: "r1" }],
      indispos: new Map([["u2", "Vacances"]]),
    }));
    expect(t.conflits.map((c) => c.genre).sort()).toEqual(["CAMION", "HORS_SERVICE", "INDISPONIBLE", "MACHINE", "PERSONNE"]);
    // Chantiers triés par heure d'arrivée.
    expect(t.chantiers.map((c) => c.projet)).toEqual(["Muret Charny", "Pavé Lévis"]);
    expect(t.chantiers.every((c) => c.employes.find((p) => p.cle === "emp:r1")!.conflit)).toBe(true);
    const bea = t.chantiers.find((c) => c.projectId === "p1")!.employes.find((p) => p.cle === "emp:r2")!;
    expect(bea).toMatchObject({ indispo: "Vacances", conflit: true });
    expect(t.absents).toEqual([{ cle: "emp:r2", nom: "Béa Roy", titre: "Vacances" }]);
    expect(t.disponibles.employes.map((e) => e.resourceId)).toEqual(["r3"]);
  });

  it("une ressource inactive est ignorée ; un compte sans fiche d'employé garde sa clé usr:", () => {
    const t = assemblerTableauJour(base({
      taches: [tache("t1", pave, { assigne: { userId: "u9", nom: "Jean Exemple" }, affectations: [{ ...emp("r2", "Béa Roy"), actif: false }] })],
    }));
    expect(t.chantiers[0].employes.map((p) => p.cle)).toEqual(["usr:u9"]);
    expect(t.horaires.map((h) => h.cle)).toEqual(["usr:u9"]);
  });

  it("horaire par employé : chantier, adresse, heure, son camion, machines ; jamais de montant", () => {
    const t = assemblerTableauJour(base({
      taches: [tache("t1", pave, { nom: "Pose de pavé 1 200 $", affectations: [emp("r1", "Marc Tremblay"), emp("r2", "Béa Roy"), { assignmentId: "x9", resourceId: "m1", nom: "Excavatrice", type: "EQUIPEMENT", actif: true }] })],
    }));
    const marc = t.horaires.find((h) => h.cle === "emp:r1")!;
    expect(marc.texte).toContain("Bonjour Marc, ton horaire du lundi 21 décembre");
    expect(marc.texte).toContain("• Pavé Lévis — Pavé Lévis rue, Lévis, arrivée 07 h 30");
    expect(marc.texte).toContain("Camion : Exemple 01");
    expect(marc.texte).toContain("Machines : Excavatrice");
    expect(marc.texte).not.toMatch(/\d\s*\$/);
    expect(t.horaires.find((h) => h.cle === "emp:r2")!.texte).not.toContain("Camion");
  });

  it("texteHoraire : le 1er du mois", () => {
    expect(texteHoraire("Zoé", "2027-02-01", [])).toContain("lundi 1er février");
  });

  it("heures pointées par chantier et par personne ; quart ouvert = en cours", () => {
    const t = assemblerTableauJour(base({
      pointages: [
        { resourceId: "r1", nom: "Marc Tremblay", projectId: "p1", projet: "Pavé Lévis", heures: 4 },
        { resourceId: "r1", nom: "Marc Tremblay", projectId: "p1", projet: "Pavé Lévis", heures: 3.5 },
        { resourceId: "r2", nom: "Béa Roy", projectId: "p1", projet: "Pavé Lévis", heures: null },
        { resourceId: "r3", nom: "Zoé Côté", projectId: null, projet: null, heures: 2 },
      ],
    }));
    expect(t.pointage.total).toBe(9.5);
    expect(t.pointage.parChantier[0]).toMatchObject({ projectId: "p1", heures: 7.5, personnes: [{ resourceId: "r2", heures: 0, enCours: true }, { resourceId: "r1", heures: 7.5, enCours: false }] });
    expect(t.pointage.parChantier[1]).toMatchObject({ projectId: null, projet: "Sans chantier", heures: 2 });
  });

  it("heuresDuQuart : heures enregistrées, sinon durée moins les pauses non payées", () => {
    const d = (h: string) => new Date(`2026-12-21T${h}:00Z`);
    expect(heuresDuQuart({ heuresTravaillees: 7.25, clockIn: d("12:00"), clockOut: null, pauses: [] })).toBe(7.25);
    expect(heuresDuQuart({ heuresTravaillees: null, clockIn: d("12:00"), clockOut: null, pauses: [] })).toBeNull();
    expect(heuresDuQuart({ heuresTravaillees: null, clockIn: d("12:00"), clockOut: d("20:00"), pauses: [{ debut: d("16:00"), fin: d("16:30"), paye: false }, { debut: d("14:00"), fin: d("14:15"), paye: true }] })).toBe(7.5);
  });

  it("jourDemande : date valide gardée, sinon demain à Québec", () => {
    expect(jourDemande("2026-12-24")).toBe("2026-12-24");
    expect(jourDemande("2026-02-30", new Date("2026-12-20T03:00:00Z"))).toBe("2026-12-20"); // 19 déc. 22 h à Québec → demain = 20
    expect(jourDemande(null, new Date("2026-12-20T15:00:00Z"))).toBe("2026-12-21");
  });
});
