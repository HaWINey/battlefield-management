import { describe, expect, it } from "vitest";
import { jourEcheance } from "@/lib/jour-echeance";
import { etatProjet, type DonneesProjet } from "./tableau";

const base = (o: Partial<DonneesProjet> = {}): DonneesProjet => ({ status: "PLANIFIE", dateDebut: "2026-12-07", dateFin: "2026-12-10", paye: false, taches: [], jour: { rendu: 0, total: 4 }, depot: null, dateAConfirmer: false, achats: [], todos: [], facture: 0, vendu: 3375, ...o });
const AUJ = "2026-12-01";

describe("où en est un projet (déduit des données)", () => {
  it("avant le début : dépôt attendu, puis date à confirmer, puis matériel à commander, puis prêt", () => {
    expect(etatProjet(base({ depot: { montant: 776.08, recu: false, limite: "2026-12-02" }, dateAConfirmer: true }), AUJ)).toMatchObject({ etape: "DEPOT_ATTENDU", detail: "début dans 6 jours", prochaine: { texte: "Recevoir le dépôt", echeance: "2026-12-02", urgent: false } });
    expect(etatProjet(base({ depot: { montant: 776.08, recu: true, limite: "2026-12-02" }, dateAConfirmer: true }), AUJ).etape).toBe("DATE_A_CONFIRMER");
    expect(etatProjet(base({ achats: [{ commanderAvant: "2026-12-03" }, { commanderAvant: "2026-12-04" }] }), AUJ)).toMatchObject({ etape: "MATERIEL_A_COMMANDER", prochaine: { texte: "Commander le matériel (2 articles)", echeance: "2026-12-03" } });
    expect(etatProjet(base({ achats: [{ commanderAvant: "2026-12-20" }] }), AUJ).etape).toBe("PRET");
    expect(etatProjet(base(), AUJ)).toMatchObject({ etape: "PRET", alertes: [], avancee: 0 });
    expect(etatProjet(base({ dateDebut: null, dateFin: null, jour: null }), AUJ)).toMatchObject({ etape: "A_PLANIFIER", prochaine: { texte: "Fixer la date de début" } });
  });

  it("alertes : dépôt en retard, achats en retard, tâches en retard", () => {
    const e = etatProjet(base({ depot: { montant: 776.08, recu: false, limite: "2026-11-28" }, achats: [{ commanderAvant: "2026-11-27" }], todos: [{ titre: "Photos avant travaux", echeance: "2026-11-30" }] }), AUJ);
    expect(e.alertes).toEqual(["Dépôt non reçu", "1 achat en retard", "1 tâche en retard"]);
    expect(e.prochaine).toMatchObject({ texte: "Commander le matériel (1 article)", urgent: true });
  });

  it("en chantier : avancée pondérée par les heures, « jour 2 de 4 » ; sans avancée saisie, les jours écoulés", () => {
    const e = etatProjet(base({ status: "EN_COURS", dateDebut: "2026-11-30", dateFin: "2026-12-03", jour: { rendu: 2, total: 4 }, taches: [{ progression: 100, terminee: true, poids: 8 }, { progression: 50, terminee: false, poids: 24 }] }), AUJ);
    expect(e).toMatchObject({ etape: "EN_CHANTIER", detail: "jour 2 de 4", avancee: 63, enRetard: false });
    expect(etatProjet(base({ dateDebut: "2026-11-30", dateFin: "2026-12-03", jour: { rendu: 2, total: 4 }, taches: [{ progression: 0, terminee: false, poids: 23 }] }), AUJ)).toMatchObject({ etape: "EN_CHANTIER", avancee: 50 });
  });

  it("fin prévue dépassée : en retard ; toutes les tâches faites : à clôturer", () => {
    const e = etatProjet(base({ status: "EN_COURS", dateDebut: "2026-11-23", dateFin: "2026-11-26", jour: { rendu: 4, total: 4 }, taches: [{ progression: 40, terminee: false, poids: 8 }] }), AUJ);
    expect(e).toMatchObject({ etape: "EN_CHANTIER", enRetard: true, detail: "fin prévue dépassée de 5 jours" });
    expect(e.alertes[0]).toBe("En retard de 5 jours");
    expect(etatProjet(base({ status: "EN_COURS", dateDebut: "2026-11-23", dateFin: "2026-12-04", taches: [{ progression: 100, terminee: true, poids: 8 }] }), AUJ).etape).toBe("A_CLOTURER");
  });

  it("terminé : à facturer, à encaisser, payé ; en pause et annulé sans alerte", () => {
    const t = (o: Partial<DonneesProjet>) => etatProjet(base({ status: "TERMINE", dateDebut: "2026-11-02", dateFin: "2026-11-05", ...o }), AUJ);
    expect(t({})).toMatchObject({ etape: "A_FACTURER", avancee: 100, enRetard: false, prochaine: { texte: "Facturer le client", urgent: true } });
    expect(t({ facture: 675 })).toMatchObject({ etape: "A_FACTURER", detail: "facturé en partie" });
    expect(t({ facture: 3375 }).etape).toBe("A_ENCAISSER");
    expect(t({ facture: 3375, paye: true }).etape).toBe("PAYE");
    expect(etatProjet(base({ status: "ANNULE", dateFin: "2026-11-01", depot: { montant: 1, recu: false, limite: "2026-11-01" } }), AUJ)).toMatchObject({ etape: "ANNULE", alertes: [] });
    expect(etatProjet(base({ status: "EN_PAUSE" }), AUJ).etape).toBe("EN_PAUSE");
  });

  it("L2B-02 : une tâche due aujourd'hui (date saisie à minuit UTC) n'est pas en retard le matin même", () => {
    const echeance = jourEcheance(new Date("2026-12-17T00:00:00Z"));
    expect(echeance).toBe("2026-12-17");
    const e = etatProjet(base({ todos: [{ titre: "Appeler le client", echeance }] }), "2026-12-17");
    expect(e.alertes).not.toContain("1 tâche en retard");
    expect(etatProjet(base({ todos: [{ titre: "Appeler le client", echeance }] }), "2026-12-18").alertes).toContain("1 tâche en retard");
  });

  it("L2B-13 : l'avancée dit d'où elle vient (tâches ou, à défaut, dates)", () => {
    const enCours = { status: "EN_COURS", dateDebut: "2026-11-30", dateFin: "2026-12-03", jour: { rendu: 2, total: 4 } };
    expect(etatProjet(base({ ...enCours, taches: [{ progression: 50, terminee: false, poids: 8 }] }), AUJ)).toMatchObject({ avancee: 50, avanceeSource: "taches" });
    expect(etatProjet(base({ ...enCours, taches: [{ progression: 0, terminee: false, poids: 8 }] }), AUJ)).toMatchObject({ avancee: 50, avanceeSource: "dates" });
    expect(etatProjet(base(), AUJ)).toMatchObject({ avancee: 0, avanceeSource: "taches" });
    expect(etatProjet(base({ status: "TERMINE" }), AUJ)).toMatchObject({ avancee: 100, avanceeSource: "taches" });
  });
});
