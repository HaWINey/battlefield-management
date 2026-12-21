import { describe, expect, it } from "vitest";
import { cheminCritique, court, fusionnerBarre, joindrePlanning, plafonner, resumeGantt, resumePlan, toucheFormulaire, type PlanningCalcule } from "./gantt-resume";

const planning: PlanningCalcule = {
  boardTasks: [
    { id: "a", nom: "Démolition", dateDebut: "2026-12-07T00:00:00.000Z", dateFin: "2026-12-08T00:00:00.000Z", dureeJours: 2, progression: 100, isMilestone: false, incomingDeps: [] },
    { id: "b", nom: "Plomberie", dateDebut: "2026-12-09T00:00:00.000Z", dateFin: "2026-12-11T00:00:00.000Z", dureeJours: 3, progression: 0, isMilestone: false, incomingDeps: [{ id: "d1", predecessorId: "a", predecessorNom: "Démolition", type: "FS", lagJours: 0 }] },
    { id: "c", nom: "Fin", dateDebut: "2026-12-11T00:00:00.000Z", dateFin: "2026-12-11T00:00:00.000Z", dureeJours: 0, progression: 0, isMilestone: true, incomingDeps: [] },
  ],
  criticalIds: ["b", "a"],
  overloads: [{ resourceNom: "Équipe 1", taskA: "Démolition", taskB: "Plomberie" }],
};

describe("plafonner", () => {
  it("garde tout sous le plafond", () => expect(plafonner([1, 2], 5)).toEqual({ total: 2, liste: [1, 2] }));
  it("coupe et compte le reste", () => expect(plafonner([1, 2, 3, 4], 2)).toEqual({ total: 4, liste: [1, 2], autres: "et 2 autres" }));
  it("singulier", () => expect(plafonner([1, 2], 1).autres).toBe("et 1 autre"));
});

describe("court", () => {
  it("null si vide", () => expect(court("  ")).toBeNull());
  it("coupe avec …", () => expect(court("abcdefghij", 5)).toBe("abcd…"));
  it("aplatit les espaces", () => expect(court("a\n  b")).toBe("a b"));
});

describe("joindrePlanning", () => {
  it("ajoute critique, prédécesseurs et noms des successeurs", () => {
    const [a, b, c] = joindrePlanning(
      [{ id: "a", successeurs: [{ id: "d1", successorId: "b", type: "FS", lagJours: 0 }] }, { id: "b", successeurs: [] }, { id: "c" }],
      planning,
    );
    expect(a.critique).toBe(true);
    expect(a.successeurs[0].successeurNom).toBe("Plomberie");
    expect(b.predecesseurs).toEqual([{ id: "d1", predecessorId: "a", predecessorNom: "Démolition", type: "FS", lagJours: 0 }]);
    expect(c.critique).toBe(false);
    expect(c.successeurs).toEqual([]);
  });
  it("chemin critique dans l'ordre des barres", () => expect(cheminCritique(planning).map((t) => t.id)).toEqual(["a", "b"]));
});

describe("resumeGantt", () => {
  it("résume dates, avancement pondéré, critique, surcharges", () => {
    const r = resumeGantt(planning);
    expect(r.debut).toBe("2026-12-07");
    expect(r.fin).toBe("2026-12-11");
    // (100×2 + 0×3 + 0×1) / 6
    expect(r.avancementPct).toBe(33);
    expect(r.barres.liste[1]).toEqual({ id: "b", nom: "Plomberie", debut: "2026-12-09", fin: "2026-12-11", dureeJours: 3, progression: 0, critique: true, apres: ["a"] });
    expect(r.barres.liste[2].jalon).toBe(true);
    expect(r.cheminCritique.liste).toEqual(["Démolition", "Plomberie"]);
    expect(r.surcharges.total).toBe(1);
  });
  it("plafonne les barres", () => expect(resumeGantt(planning, 1).barres.autres).toBe("et 2 autres"));
  it("Gantt vide", () => expect(resumeGantt({ boardTasks: [], criticalIds: [], overloads: [] })).toMatchObject({ debut: null, fin: null, avancementPct: null }));
});

describe("fusionnerBarre", () => {
  const t = { nom: "Pose", dateDebut: new Date("2026-12-07T00:00:00Z"), dureeJours: 3, isMilestone: false, couleur: "#123456", assignedToUserId: "u1" };
  it("durée seule : le reste est gardé", () =>
    expect(fusionnerBarre(t, { id: "x", dureeJours: 5 })).toEqual({ nom: "Pose", dateDebut: t.dateDebut, dureeJours: 5, isMilestone: false, couleur: "#123456", assignedToUserId: "u1" }));
  it("durée 0 = jalon", () => expect(fusionnerBarre(t, { dureeJours: 0 })).toMatchObject({ dureeJours: 0, isMilestone: true }));
  it("durée ≥ 1 sur un jalon = barre", () => expect(fusionnerBarre({ ...t, isMilestone: true, dureeJours: 0 }, { dureeJours: 2 })).toMatchObject({ dureeJours: 2, isMilestone: false }));
  it("isMilestone explicite l'emporte", () => expect(fusionnerBarre(t, { dureeJours: 4, isMilestone: true })).toMatchObject({ isMilestone: true }));
  it("jalon existant sans changement de durée reste jalon", () => expect(fusionnerBarre({ ...t, isMilestone: true, dureeJours: 0 }, { nom: "Fin" })).toMatchObject({ nom: "Fin", isMilestone: true, dureeJours: 1 }));
  it("toucheFormulaire", () => {
    expect(toucheFormulaire({ id: "x", visibleClient: false })).toBe(false);
    expect(toucheFormulaire({ id: "x", dureeJours: 2 })).toBe(true);
  });
});

describe("resumePlan", () => {
  const plan = {
    demarrage: {
      dateSignature: "2026-11-30", dateDebutPrevue: "2026-12-07", dateFinPrevue: "2026-12-11", dateDebutStatut: "CONFIRMEE", joursOuvrables: 5,
      depot: { montant: 1000, recuLe: null, dateLimite: "2026-12-03" }, courriel: { statut: "ENVOYE", le: null },
    },
    achats: [
      { id: "s1", description: "Céramique", quantite: 10, unite: "pi2", fournisseur: "X", statut: "A_ACHETER", dateCommandeAuPlusTard: "2026-12-01", enRetard: true, montantEstime: 100 },
      { id: "s2", description: "Annulé", quantite: 1, unite: null, fournisseur: null, statut: "ANNULE", dateCommandeAuPlusTard: null, enRetard: false, montantEstime: null },
    ],
    totauxAchats: { estime: 100, aAcheter: 1 },
    todos: [
      { id: "t1", titre: "Fait", echeance: null, statut: "FAIT", priorite: "NORMALE", assigne: null },
      { id: "t2", titre: "Appeler", echeance: "2026-12-02", statut: "A_FAIRE", priorite: "HAUTE", assigne: "L'admin" },
    ],
  };
  it("résume démarrage, à-faire ouverts d'abord, achats hors annulés", () => {
    const r = resumePlan(plan);
    expect(r.demarrage).toMatchObject({ debutPrevu: "2026-12-07", courrielConfirmation: "ENVOYE" });
    expect(r.aFaire.ouverts).toBe(1);
    expect(r.aFaire.liste.map((t) => t.id)).toEqual(["t2", "t1"]);
    expect(r.achats.liste).toEqual([{ id: "s1", description: "Céramique", quantite: 10, unite: "pi2", fournisseur: "X", statut: "A_ACHETER", commanderAuPlusTard: "2026-12-01", enRetard: true }]);
    expect(r.achats.totaux).toEqual({ estime: 100, aAcheter: 1 });
  });
  it("plan non généré", () => expect(resumePlan({ ...plan, demarrage: null }).demarrage).toBeNull());
});
