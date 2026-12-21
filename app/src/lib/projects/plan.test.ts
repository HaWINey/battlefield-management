import { describe, expect, it } from "vitest";
import { Calendrier } from "./calendrier";
import { construirePlan, evaluerCondition } from "./plan";
import { contexte, detail, equipement, materiau, option, sousTraitance, tache } from "./fabrique-test";

/** Module 16 — plan pur tiré de l'estimation signée (R4 tâches, R5 achats, R6 équipement, R7 tâches administratives). */
const cal = new Calendrier();
const LUNDI = "2026-11-02";
const catalogue = {
  A: { nom: "Excavation", prerequisCodes: [] },
  B: { nom: "Pose de pavé", prerequisCodes: ["A"] },
};

describe("R4 — tâches datées", () => {
  it("calendrier [A, A, attente, B] : B commence au 4e jour ouvrable ; dépendance A → B ; jalons de début et de fin", () => {
    const o = option(1, { jours: [["A"], ["A"], [], ["B"]], taches: [tache("A", [1, 2]), tache("B", [4])] });
    const p = construirePlan(contexte({ options: [o], catalogueTaches: catalogue, dateDebut: LUNDI }), cal);
    const parRef = Object.fromEntries(p.taches.map((t) => [t.sourceRef, t]));
    expect([parRef["1:A"].nom, parRef["1:A"].debut, parRef["1:A"].fin, parRef["1:A"].dureeJours]).toEqual(["Excavation", "2026-11-02", "2026-11-03", 2]);
    // 4e jour ouvrable : lundi 2, mardi 3, mercredi 4 (attente), jeudi 5.
    expect([parRef["1:B"].debut, parRef["1:B"].fin]).toEqual(["2026-11-05", "2026-11-05"]);
    expect(p.dependances).toEqual([{ de: "1:A", vers: "1:B" }]);
    expect(p.taches[0]).toMatchObject({ sourceRef: "jalon:debut", nom: "Début des travaux", debut: "2026-11-02", isMilestone: true, dureeJours: 0 });
    expect(p.taches[p.taches.length - 1]).toMatchObject({ sourceRef: "jalon:fin", nom: "Fin des travaux / remise au client", debut: "2026-11-05", isMilestone: true });
    expect([p.dateDebut, p.dateFin, p.joursOuvrables]).toEqual(["2026-11-02", "2026-11-05", 4]);
    expect(p.avertissements).toEqual([]);
  });

  it("date de début non ouvrable → premier jour ouvrable suivant", () => {
    const o = option(1, { jours: [["A"]], taches: [tache("A", [1])] });
    const p = construirePlan(contexte({ options: [o], catalogueTaches: catalogue, dateDebut: "2026-10-31" }), cal); // samedi
    expect(p.dateDebut).toBe("2026-11-02");
  });

  it("tâche TEMPS_HEURE + 4 étapes client → 4 tâches nommées d'après les étapes, heures au prorata, enchaînées", () => {
    const etapes = ["Démolition", "Plomberie brute", "Céramique", "Finition"];
    const o = option(1, { jours: [["TEMPS_HEURE"], ["TEMPS_HEURE"], ["TEMPS_HEURE"], ["TEMPS_HEURE"]], taches: [tache("TEMPS_HEURE", [1, 2, 3, 4], { heuresPersonne: 30 })], etapesClient: etapes });
    const p = construirePlan(contexte({ options: [o], catalogueTaches: { TEMPS_HEURE: { nom: "Travaux à l'heure", prerequisCodes: [] } }, dateDebut: LUNDI }), cal);
    const t = p.taches.filter((x) => !x.isMilestone);
    expect(t.map((x) => x.nom)).toEqual(etapes);
    expect(t.map((x) => x.libelleClient)).toEqual(etapes);
    expect(t.map((x) => x.heures)).toEqual([7.5, 7.5, 7.5, 7.5]);
    expect(t.map((x) => x.debut)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"]);
    expect(p.dependances).toEqual([
      { de: "1:TEMPS_HEURE#1", vers: "1:TEMPS_HEURE#2" },
      { de: "1:TEMPS_HEURE#2", vers: "1:TEMPS_HEURE#3" },
      { de: "1:TEMPS_HEURE#3", vers: "1:TEMPS_HEURE#4" },
    ]);
    expect(p.deroulement.map((d) => d.libelle)).toEqual(etapes);
  });

  it("prorata des heures : au moins une demi-journée (4 h) par étape", () => {
    const o = option(1, { jours: [["TEMPS_HEURE"], ["TEMPS_HEURE"]], taches: [tache("TEMPS_HEURE", [1, 2], { heuresPersonne: 10 })], etapesClient: ["A", "B", "C", "D"] });
    const p = construirePlan(contexte({ options: [o], dateDebut: LUNDI }), cal);
    const t = p.taches.filter((x) => !x.isMilestone);
    expect(t.map((x) => x.heures)).toEqual([4, 4, 4, 4]);
    // 4 étapes sur 2 jours : deux par jour, toujours enchaînées.
    expect(t.map((x) => x.debut)).toEqual(["2026-11-02", "2026-11-02", "2026-11-03", "2026-11-03"]);
  });

  it("une tâche par sous-traitant (deux clés du même sous-traitant = une tâche), libellé client neutre", () => {
    const o = option(1, {
      jours: [["A"], ["A"]], taches: [tache("A", [1, 2])],
      sousTraitance: [
        sousTraitance("plomberie-1", { sousTraitantId: "st1", sousTraitantNom: "Plomberie Secrète" }),
        sousTraitance("plomberie-2", { sousTraitantId: "st1", sousTraitantNom: "Plomberie Secrète" }),
        sousTraitance("electricite", { sousTraitantId: "st2", sousTraitantNom: "Électricité Z" }),
      ],
    });
    const p = construirePlan(contexte({ options: [o], catalogueTaches: catalogue, dateDebut: LUNDI, positionSousTraitance: { electricite: 1 } }), cal);
    const st = p.taches.filter((t) => t.sousTraitantId);
    expect(st.map((t) => [t.nom, t.sousTraitantId, t.debut, t.dureeJours, t.libelleClient])).toEqual([
      ["Sous-traitance — Plomberie Secrète", "st1", "2026-11-02", 1, "Travaux spécialisés"],
      ["Sous-traitance — Électricité Z", "st2", "2026-11-03", 1, "Travaux spécialisés"], // position 1 = fin de l'option
    ]);
    expect(p.deroulement.map((d) => d.libelle).join(" ")).not.toMatch(/Secrète|Électricité Z/);
  });

  it("plusieurs options : enchaînées dans l'ordre, suffixe « (option n) »", () => {
    const o1 = option(1, { jours: [["A"], ["A"], ["B"]], taches: [tache("A", [1, 2]), tache("B", [3])] });
    const o2 = option(2, { jours: [["A"], ["B"]], taches: [tache("A", [1]), tache("B", [2])] });
    const p = construirePlan(contexte({ options: [o1, o2], catalogueTaches: catalogue, dateDebut: LUNDI }), cal);
    const parRef = Object.fromEntries(p.taches.map((t) => [t.sourceRef, t]));
    expect(parRef["1:A"].nom).toBe("Excavation (option 1)");
    expect([parRef["2:A"].nom, parRef["2:A"].debut]).toEqual(["Excavation (option 2)", "2026-11-05"]); // 4e jour
    expect(parRef["2:B"].debut).toBe("2026-11-06");
    expect(p.dependances).toEqual([{ de: "1:A", vers: "1:B" }, { de: "2:A", vers: "2:B" }]);
    expect([p.joursOuvrables, p.dateFin]).toEqual([5, "2026-11-06"]);
    // Le déroulement montré au client retire le suffixe.
    expect(p.deroulement[0].libelle).toBe("Excavation");
  });

  it("forfait sans tâche type : les étapes client deviennent les tâches", () => {
    const o = option(1, { etapesClient: ["Préparation", "Installation", "Nettoyage"], planification: { jours: 2, joursAttente: 0, equipe: 2, heuresPersonne: 0, calendrier: [] } });
    const p = construirePlan(contexte({ options: [o], dateDebut: LUNDI }), cal);
    expect(p.taches.filter((t) => !t.isMilestone).map((t) => [t.nom, t.debut])).toEqual([["Préparation", "2026-11-02"], ["Installation", "2026-11-02"], ["Nettoyage", "2026-11-03"]]);
  });

  it("aucune option : étapes de repli enchaînées (soumission sans estimation)", () => {
    const p = construirePlan(contexte({ repli: [{ titre: "Travaux — Cour", jours: 2 }, { titre: "Finition", jours: 1 }], dateDebut: LUNDI }), cal);
    expect(p.taches.filter((t) => !t.isMilestone).map((t) => [t.nom, t.debut, t.fin])).toEqual([["Travaux — Cour", "2026-11-02", "2026-11-03"], ["Finition", "2026-11-04", "2026-11-04"]]);
    expect(p.dependances).toEqual([{ de: "0:REPLI#1", vers: "0:REPLI#2" }]);
  });
});

describe("R5 — liste d'achat", () => {
  it("15,5 t de pierre, livraison 2 jours + marge 2 jours, excavation un jeudi → commander au plus tard le vendredi précédent", () => {
    const o = option(1, {
      jours: [["A"]], taches: [tache("A", [1])],
      materiaux: [materiau("PIERRE", 15.5, { nom: "Pierre 0-3/4", unite: "tonne", vendorId: "V", vendorNom: "Carrière Secrète", prixUnitaire: 20.7, montant: 320.85 })],
      livraisons: [{ vendorId: "V", vendorNom: "Carrière Secrète", voyages: 1, tonnes: 15.5, frais: 140 }],
      detailLignes: detail([{ code: "A", materiaux: ["PIERRE"] }]),
    });
    const p = construirePlan(contexte({ options: [o], catalogueTaches: catalogue, dateDebut: "2026-11-05", delaiLivraison: { V: 2 }, margeAchatJoursOuvrables: 2 }), cal);
    expect(p.achats).toHaveLength(1);
    // Jeudi 5 novembre − 4 jours ouvrables (mer. 4, mar. 3, lun. 2, ven. 30 oct.) = vendredi 30 octobre.
    expect(p.achats[0]).toMatchObject({ quantite: 15.5, unite: "tonne", mode: "LIVRAISON", dateRequise: "2026-11-05", dateCommandeAuPlusTard: "2026-10-30", tacheRef: "1:A" });
    const commander = p.todos.find((t) => t.sourceRef === "todo:commander:V");
    expect(commander).toMatchObject({ titre: "Commander chez Carrière Secrète", echeance: "2026-10-30", ancrage: "DEBUT", decalageJoursOuvrables: -4 });
    expect(commander?.description).toContain("Pierre 0-3/4 : 15.5 tonne");
  });

  it("même matériau dans deux options : une seule ligne, quantités additionnées, date la plus tôt", () => {
    const m = (q: number) => materiau("CERAMIQUE", q, { unite: "pi²", vendorId: "V", vendorNom: "Céramique X", montant: q * 4 });
    const o1 = option(1, { jours: [["A"]], taches: [tache("A", [1])], materiaux: [m(100)], detailLignes: detail([{ code: "A", materiaux: ["CERAMIQUE"] }]) });
    const o2 = option(2, { jours: [["A"]], taches: [tache("A", [1])], materiaux: [m(50)], detailLignes: detail([{ code: "A", materiaux: ["CERAMIQUE"] }]) });
    const p = construirePlan(contexte({ options: [o1, o2], catalogueTaches: catalogue, dateDebut: LUNDI }), cal);
    expect(p.achats).toHaveLength(1);
    expect(p.achats[0]).toMatchObject({ sourceRef: "mat:CERAMIQUE", quantite: 150, montant: 600, dateRequise: "2026-11-02", tacheRef: "1:A" });
  });

  it("matériau sans fournisseur : avertissement, aucune tâche de commande", () => {
    const o = option(1, { jours: [["A"]], taches: [tache("A", [1])], materiaux: [materiau("SABLE", 2)] });
    const p = construirePlan(contexte({ options: [o], catalogueTaches: catalogue }), cal);
    expect(p.avertissements.join(" ")).toMatch(/1 matériau\(x\) sans fournisseur/);
    expect(p.todos.some((t) => t.sourceRef.startsWith("todo:commander") || t.sourceRef.startsWith("todo:ramasser"))).toBe(false);
  });
});

describe("R6 / R7 — équipement et tâches administratives", () => {
  const base = () => option(1, {
    jours: [["A"], ["A"], ["B"], ["B"]],
    taches: [tache("A", [1, 2]), tache("B", [3, 4])],
    equipement: [equipement("PELLE", { nom: "Mini-pelle", mode: "LOCATION", cout: 900 }), equipement("PLAQUE", { nom: "Plaque vibrante", mode: "POSSEDE" })],
    materiaux: [
      materiau("PIERRE", 15.5, { nom: "Pierre", vendorId: "V", vendorNom: "Carrière Secrète" }),
      materiau("PAVE", 400, { nom: "Pavé", vendorId: "V", vendorNom: "Carrière Secrète" }),
      materiau("POLYSABLE", 10, { nom: "Polysable", vendorId: "Q", vendorNom: "Quincaillerie Z" }),
    ],
    livraisons: [{ vendorId: "V", vendorNom: "Carrière Secrète", voyages: 1, tonnes: 15.5, frais: 140 }],
    detailLignes: detail([{ code: "A", materiaux: ["PIERRE"] }, { code: "B", materiaux: ["PAVE", "POLYSABLE"] }]),
    sousTraitance: [sousTraitance("arpentage", { sousTraitantId: "st1", sousTraitantNom: "Arpenteur Y" })],
  });
  const cat = { A: { nom: "Excavation", prerequisCodes: [], equipements: ["PELLE"] }, B: { nom: "Pose", prerequisCodes: ["A"], equipements: ["PLAQUE"] } };
  const ctx = (c = {}) => contexte({ options: [base()], catalogueTaches: cat, dateDebut: "2026-11-16", delaiLivraison: { V: 2 }, loueurs: { PELLE: { vendorId: "L", nom: "Location Québec" } }, ...c });

  it("location → besoin A_RESERVER sur les jours de la tâche qui l'exige + « Réserver … chez … » 5 jours ouvrables avant", () => {
    const p = construirePlan(ctx(), cal);
    const pelle = p.equipements.find((e) => e.equipmentTypeId === "PELLE")!;
    expect(pelle).toMatchObject({ mode: "LOCATION", statut: "A_RESERVER", debut: "2026-11-16", fin: "2026-11-17", loueurVendorId: "L", loueurNom: "Location Québec" });
    expect(p.equipements.find((e) => e.equipmentTypeId === "PLAQUE")).toMatchObject({ mode: "POSSEDE", statut: "RESERVE", debut: "2026-11-18", fin: "2026-11-19", loueurVendorId: null });
    // Lundi 16 novembre − 5 jours ouvrables = lundi 9 novembre.
    expect(p.todos.find((t) => t.sourceRef === "todo:reserver:PELLE")).toMatchObject({ titre: "Réserver Mini-pelle chez Location Québec", echeance: "2026-11-09" });
    expect(p.todos.some((t) => t.sourceRef === "todo:reserver:PLAQUE")).toBe(false);
  });

  it("« Commander chez » à la plus petite date de commande du fournisseur ; « Aller chercher chez » la veille ouvrable", () => {
    const p = construirePlan(ctx(), cal);
    // Pierre requise lun. 16 (commande au plus tard −4 : mar. 10), pavé requis mer. 18 (−4 : jeu. 12) → mar. 10.
    expect(p.achats.find((a) => a.materialId === "PIERRE")?.dateCommandeAuPlusTard).toBe("2026-11-10");
    expect(p.achats.find((a) => a.materialId === "PAVE")?.dateCommandeAuPlusTard).toBe("2026-11-12");
    const commander = p.todos.filter((t) => t.sourceRef === "todo:commander:V");
    expect(commander).toHaveLength(1);
    expect(commander[0]).toMatchObject({ titre: "Commander chez Carrière Secrète", echeance: "2026-11-10" });
    expect(commander[0].description).toBe("• Pierre : 15.5 u\n• Pavé : 400 u");
    // Polysable (ramassage) requis mer. 18 → la veille ouvrable, mar. 17.
    expect(p.todos.find((t) => t.sourceRef === "todo:ramasser:Q")).toMatchObject({ titre: "Aller chercher chez Quincaillerie Z", echeance: "2026-11-17" });
  });

  it("« Confirmer <sous-traitant> pour le <date> » 10 jours ouvrables avant, jamais avant la signature", () => {
    const p = construirePlan(ctx(), cal);
    // Sous-traitant au 1er jour (lun. 16 nov.) − 10 jours ouvrables = lun. 2 novembre.
    expect(p.todos.find((t) => t.sourceRef.startsWith("todo:confirmer-st:"))).toMatchObject({ titre: "Confirmer Arpenteur Y pour le lundi 16 novembre", echeance: "2026-11-02" });
    // Signature le jeudi 12 novembre : l'échéance ne peut pas précéder la signature → le 12.
    const q = construirePlan(ctx({ dateSignature: "2026-11-12" }), cal);
    expect(q.todos.find((t) => t.sourceRef.startsWith("todo:confirmer-st:"))?.echeance).toBe("2026-11-12");
    expect(q.todos.find((t) => t.sourceRef === "todo:reserver:PELLE")?.echeance).toBe("2026-11-12");
  });

  it("dépôt et date à confirmer : tâches ancrées sur la signature", () => {
    const p = construirePlan(ctx({ dateDebutStatut: "A_CONFIRMER", acompteTexte: "1 149,75 $", dateSignature: "2026-11-06" }), cal);
    expect(p.todos.find((t) => t.sourceRef === "todo:confirmer-date")).toMatchObject({ ancrage: "SIGNATURE", decalageJoursOuvrables: 1, echeance: "2026-11-09", priorite: "HAUTE" });
    expect(p.todos.find((t) => t.sourceRef === "todo:depot")).toMatchObject({ titre: "Dépôt de 1 149,75 $ à recevoir", ancrage: "SIGNATURE", decalageJoursOuvrables: 3, echeance: "2026-11-11" });
    const sans = construirePlan(ctx(), cal);
    expect(sans.todos.some((t) => t.sourceRef === "todo:confirmer-date" || t.sourceRef === "todo:depot")).toBe(false);
  });

  it("gabarit : conditions évaluées, échéances par ancrage, item JALON (non visible au client)", () => {
    const gabarit = [
      { titre: "Info-Excavation", type: "TODO" as const, ancrage: "DEBUT" as const, decalageJoursOuvrables: -5, condition: "typeSoumission == 'EXTERIEUR'" },
      { titre: "Protection des planchers", type: "TODO" as const, ancrage: "DEBUT" as const, decalageJoursOuvrables: -2, condition: "typeSoumission == 'RENOVATION_INTERIEURE'" },
      { titre: "Retour de la location", type: "TODO" as const, ancrage: "FIN" as const, decalageJoursOuvrables: 1, condition: "aLocation && aSousTraitance" },
      { titre: "Permis", type: "TODO" as const, ancrage: "SIGNATURE" as const, decalageJoursOuvrables: 2 },
      { titre: "Inspection municipale", type: "JALON" as const, ancrage: "FIN" as const, decalageJoursOuvrables: 0 },
    ];
    const p = construirePlan(ctx({ gabarit, dateSignature: "2026-11-06" }), cal);
    const g = p.todos.filter((t) => t.origine === "GABARIT");
    expect(g.map((t) => [t.titre, t.echeance])).toEqual([
      ["Info-Excavation", "2026-11-09"], // lun. 16 − 5
      ["Retour de la location", "2026-11-20"], // fin jeu. 19 + 1
      ["Permis", "2026-11-10"], // ven. 6 + 2
    ]);
    const jalon = p.taches.find((t) => t.nom === "Inspection municipale")!;
    expect(jalon).toMatchObject({ isMilestone: true, origine: "GABARIT", visibleClient: false, debut: "2026-11-19" });
    expect(p.deroulement.some((d) => d.libelle === "Inspection municipale")).toBe(false);
  });
});

describe("evaluerCondition", () => {
  const v = { typeSoumission: "EXTERIEUR", aLocation: true, aLivraison: false, vide: null };
  it("égalité, différence, booléens, négation, && et ||", () => {
    expect(evaluerCondition("", v)).toBe(true);
    expect(evaluerCondition(null, v)).toBe(true);
    expect(evaluerCondition("typeSoumission == 'EXTERIEUR'", v)).toBe(true);
    expect(evaluerCondition('typeSoumission == "RENOVATION_INTERIEURE"', v)).toBe(false);
    expect(evaluerCondition("typeSoumission != 'RENOVATION_INTERIEURE'", v)).toBe(true);
    expect(evaluerCondition("aLocation", v)).toBe(true);
    expect(evaluerCondition("!aLocation", v)).toBe(false);
    expect(evaluerCondition("!aLivraison", v)).toBe(true);
    expect(evaluerCondition("aLocation && !aLivraison", v)).toBe(true);
    expect(evaluerCondition("aLivraison && aLocation", v)).toBe(false);
    expect(evaluerCondition("aLivraison || aLocation", v)).toBe(true);
    expect(evaluerCondition("vide == ''", v)).toBe(true);
  });
  it("variable inconnue ou syntaxe invalide = faux", () => {
    expect(evaluerCondition("inconnue", v)).toBe(false);
    expect(evaluerCondition("!inconnue", v)).toBe(false);
    expect(evaluerCondition("inconnue == 'x'", v)).toBe(false);
    expect(evaluerCondition("typeSoumission = 'EXTERIEUR'", v)).toBe(false);
  });
});
