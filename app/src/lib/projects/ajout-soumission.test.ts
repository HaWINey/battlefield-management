import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { debutApresProjet, estAjout, planAjout, prefixeAjout, resumePlan } from "./ajout-soumission";
import { diffPlan } from "./regenerer";
import type { AchatPlan, PlanDemarrage, TachePlan, TodoPlan } from "./plan";

/** Soumission signée dans un projet déjà démarré : ses éléments s'ajoutent au plan existant (avenant). */
const tache = (sourceRef: string, o: Partial<TachePlan> = {}): TachePlan => ({
  sourceRef, origine: "AUTO_ESTIMATION", nom: sourceRef, libelleClient: null, visibleClient: true, debut: "2026-12-07", fin: "2026-12-07", dureeJours: 1, isMilestone: false, option: 1,
  workTaskCode: null, heures: null, quantite: null, unite: null, sousTraitantId: null, ...o,
});
const achat = (sourceRef: string, o: Partial<AchatPlan> = {}): AchatPlan => ({
  sourceRef, materialId: "M", description: sourceRef, quantite: 3, unite: "sac", vendorId: "V", vendorNom: "X", prixUnitaire: 4, prixDate: null, montant: 12,
  dateRequise: "2026-12-07", dateCommandeAuPlusTard: "2026-12-03", mode: "RAMASSAGE", tacheRef: null, ...o,
});
const todo = (sourceRef: string, titre: string, o: Partial<TodoPlan> = {}): TodoPlan => ({ sourceRef, origine: "AUTO_ESTIMATION", titre, description: null, echeance: "2026-12-03", ancrage: "DEBUT", decalageJoursOuvrables: -2, priorite: "NORMALE", ...o });
const plan: PlanDemarrage = {
  dateDebut: "2026-12-07", dateFin: "2026-12-08", joursOuvrables: 2,
  taches: [
    tache("jalon:debut", { isMilestone: true, dureeJours: 0, option: 0 }),
    tache("1:DALLE"),
    tache("1:FINITION"),
    tache("gabarit:0:inspection", { isMilestone: true, origine: "GABARIT" }),
    tache("jalon:fin", { isMilestone: true, dureeJours: 0, option: 0 }),
  ],
  dependances: [{ de: "1:DALLE", vers: "1:FINITION" }, { de: "1:FINITION", vers: "gabarit:0:inspection" }],
  achats: [achat("mat:BETON", { tacheRef: "1:DALLE" }), achat("mat:VIS")],
  equipements: [{ sourceRef: "eq:T1", equipmentTypeId: "T1", description: "Bétonnière", debut: "2026-12-07", fin: "2026-12-07", mode: "LOCATION", statut: "A_RESERVER", loueurVendorId: null, loueurNom: null, cout: 80 }],
  todos: [
    todo("todo:confirmer-date", "Confirmer la date de début avec le client", { ancrage: "SIGNATURE" }),
    todo("todo:depot", "Dépôt de 1 000 $ à recevoir", { ancrage: "SIGNATURE" }),
    todo("todo:ramasser:V", "Aller chercher chez X"),
    todo("gabarit:1:permis", "Demander le permis", { origine: "GABARIT" }),
  ],
  deroulement: [],
  avertissements: [],
};

describe("planAjout", () => {
  const p = planAjout(plan, "q2", "SOU-2026-0200");
  const pre = prefixeAjout("q2");

  it("toutes les clés portent l'origine de la soumission ajoutée", () => {
    for (const x of [...p.taches, ...p.achats, ...p.equipements, ...p.todos]) expect(x.sourceRef.startsWith(pre)).toBe(true);
    expect(p.taches.every((t) => estAjout(t.sourceRef))).toBe(true);
  });

  it("jalons de début / fin renommés, jalons des gabarits retirés", () => {
    expect(p.taches.map((t) => t.nom)).toEqual(["Début — ajout SOU-2026-0200", "1:DALLE", "1:FINITION", "Fin — ajout SOU-2026-0200"]);
  });

  it("dépendances remappées ; celles vers un élément retiré tombent", () => {
    expect(p.dependances).toEqual([{ de: `${pre}1:DALLE`, vers: `${pre}1:FINITION` }]);
  });

  it("achats : tâche liée remappée", () => {
    expect(p.achats[0].tacheRef).toBe(`${pre}1:DALLE`);
    expect(p.achats[1].tacheRef).toBeNull();
    expect(p.equipements[0].sourceRef).toBe(`${pre}eq:T1`);
  });

  it("à-faire : gabarits retirés, titres propres à la soumission", () => {
    expect(p.todos.map((t) => t.titre)).toEqual([
      "Confirmer avec le client la date des travaux de SOU-2026-0200",
      "Dépôt de 1 000 $ à recevoir (SOU-2026-0200)",
      "Aller chercher chez X (SOU-2026-0200)",
    ]);
  });

  it("le plan d'origine n'est pas modifié", () => {
    expect(plan.taches[1].sourceRef).toBe("1:DALLE");
    expect(plan.todos).toHaveLength(4);
  });

  it("résumé compté sur le plan ajouté", () => {
    expect(resumePlan(p, [])).toMatchObject({ taches: 2, jalons: 2, achats: 2, equipements: 1, locations: 1, todos: 3 });
  });
});

describe("debutApresProjet", () => {
  const lendemain = (j: string) => (j === "2026-12-11" ? "2026-12-14" : "2026-12-02");
  it("jour ouvrable après la fin du projet", () => expect(debutApresProjet("2026-12-11", "2026-12-01", lendemain)).toBe("2026-12-14"));
  it("fin déjà passée ou inconnue : calcul normal (null)", () => {
    expect(debutApresProjet("2026-11-20", "2026-12-05", lendemain)).toBeNull();
    expect(debutApresProjet(null, "2026-12-05", lendemain)).toBeNull();
  });
});

describe("régénération du plan d'origine", () => {
  it("ignore les éléments ajoutés par une autre soumission (ni retirés ni annulés)", () => {
    const ajoutes = planAjout(plan, "q2", "SOU-2026-0200");
    const d = diffPlan(
      { ...plan, taches: [], achats: [], equipements: [], todos: [], dependances: [] },
      {
        taches: ajoutes.taches.map((t, i) => ({ id: `t${i}`, sourceRef: t.sourceRef, origine: t.origine, modifieManuellement: false, nom: t.nom, dateDebut: new Date(), dateFin: new Date(), dureeJours: 1, termineeLe: null, progression: 0, heuresPrevues: null, quantitePrevue: null })),
        achats: ajoutes.achats.map((a, i) => ({ id: `a${i}`, sourceRef: a.sourceRef, origine: "AUTO_ESTIMATION", modifieManuellement: false, description: a.description, quantite: new Prisma.Decimal(a.quantite), statut: "A_ACHETER", dateRequise: null, dateCommandeAuPlusTard: null, vendorId: null })),
        equipements: [],
        todos: ajoutes.todos.map((t, i) => ({ id: `d${i}`, sourceRef: t.sourceRef, origine: t.origine, titre: t.titre, statut: "A_FAIRE", echeance: null })),
      },
    );
    expect(d.lignes).toEqual([]);
  });
});
