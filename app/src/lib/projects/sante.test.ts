import { describe, expect, it } from "vitest";
import { Calendrier } from "./calendrier";
import { LONGUEUR_RESUME, nouvellesAlertes, prevoirFin, santeProjet, texteAlerte, texteResumeHebdo, type EntreeSante, type SanteProjet } from "./sante";

const AUJ = "2026-12-02";
const base: EntreeSante = {
  status: "EN_COURS", dateDebut: "2026-11-30", dateFin: "2026-12-11", depotLimite: null, dateAConfirmer: false,
  achatsEnRetard: 0, tachesEnRetard: 0, coutReel: 500, coutPrevu: 1618.66, avancee: 40, heuresPointees: 10, heuresPrevues: 23,
};
const codes = (s: SanteProjet) => s.details.map((d) => `${d.niveau}:${d.code}`);

describe("santé d'un projet", () => {
  it("rien d'anormal : vert, aucune raison", () => {
    expect(santeProjet(base, AUJ)).toEqual({ niveau: "vert", raisons: [], details: [] });
  });
  it("rouge : fin prévue dépassée, coût prévu dépassé (en %, jamais en dollars)", () => {
    const s = santeProjet({ ...base, dateFin: "2026-11-28", coutReel: 2000, avancee: 90 }, AUJ);
    expect(s.niveau).toBe("rouge");
    expect(s.raisons).toEqual(["fin prévue dépassée de 4 jours", "coût prévu dépassé de 24 %"]);
    expect(s.raisons.join(" ")).not.toMatch(/\$/);
  });
  it("heures pointées : rouge au-delà de 15 % des heures prévues seulement", () => {
    expect(santeProjet({ ...base, heuresPointees: 26 }, AUJ).niveau).toBe("vert");
    const s = santeProjet({ ...base, heuresPointees: 31 }, AUJ);
    expect(s.niveau).toBe("rouge");
    expect(s.raisons[0]).toBe("heures dépassées de 35 % (31 h pointées pour 23 h prévues)");
  });
  it("dépôt : jaune jusqu'à 3 jours de retard, rouge au-delà", () => {
    expect(codes(santeProjet({ ...base, depotLimite: "2026-11-30" }, AUJ))).toEqual(["jaune:DEPOT_ATTENDU"]);
    const s = santeProjet({ ...base, depotLimite: "2026-11-26" }, AUJ);
    expect(codes(s)).toEqual(["rouge:DEPOT_EN_RETARD"]);
    expect(s.raisons[0]).toBe("dépôt non reçu, en retard de 6 jours");
  });
  it("jaune : achats et tâches en retard, coût qui va plus vite que l'avancée", () => {
    const s = santeProjet({ ...base, achatsEnRetard: 2, tachesEnRetard: 1, coutReel: 1200 }, AUJ);
    expect(s.niveau).toBe("jaune");
    expect(s.raisons).toEqual(["2 achats à commander en retard", "1 tâche en retard", "74 % du coût prévu dépensé pour 40 % d'avancée"]);
  });
  it("jaune : date à confirmer à moins de 5 jours du début seulement", () => {
    const planifie = { ...base, status: "PLANIFIE", dateDebut: "2026-12-05", coutReel: 0, heuresPointees: 0, dateAConfirmer: true };
    expect(santeProjet(planifie, AUJ).raisons).toEqual(["date de début à confirmer (début dans 3 jours)"]);
    expect(santeProjet({ ...planifie, dateDebut: "2026-12-09" }, AUJ).niveau).toBe("vert");
  });
  it("jaune : coût final projeté à plus de 10 % au-dessus du coût prévu", () => {
    const s = santeProjet({ ...base, coutReel: 900, avancee: 50 }, AUJ);
    expect(codes(s)).toEqual(["jaune:PROJECTION_DEPASSE"]);
    expect(s.raisons[0]).toBe("coût final projeté 11 % au-dessus du coût prévu");
  });
  it("projet terminé : rien à surveiller", () => {
    expect(santeProjet({ ...base, status: "TERMINE", dateFin: "2026-11-01" }, AUJ).niveau).toBe("vert");
  });
});

describe("prévision de fin", () => {
  const cal = new Calendrier();
  it("au rythme réel, en jours ouvrables, et écart avec la fin prévue", () => {
    const p = prevoirFin({ heuresParJour: [{ jour: "2026-12-01", heures: 8 }, { jour: "2026-12-02", heures: 8 }], heuresPrevues: 40, avancee: 40, finPrevue: "2026-12-04" }, "2026-12-02", cal);
    expect(p).toEqual({ finProbable: "2026-12-07", ecartJours: 1, rythme: 8, heuresRestantes: 24, joursRestants: 3, joursTravailles: 2 });
  });
  it("en avance : écart négatif ; tout fait : fin = dernier jour pointé", () => {
    expect(prevoirFin({ heuresParJour: [{ jour: "2026-12-01", heures: 10 }, { jour: "2026-12-02", heures: 10 }], heuresPrevues: 40, avancee: 50, finPrevue: "2026-12-09" }, "2026-12-02", cal)).toMatchObject({ finProbable: "2026-12-04", ecartJours: -3 });
    expect(prevoirFin({ heuresParJour: [{ jour: "2026-12-01", heures: 10 }, { jour: "2026-12-02", heures: 10 }], heuresPrevues: 20, avancee: 100, finPrevue: null }, "2026-12-03", cal)).toMatchObject({ finProbable: "2026-12-02", joursRestants: 0, ecartJours: null });
  });
  it("null : moins de 2 jours pointés ou pas d'heures prévues", () => {
    expect(prevoirFin({ heuresParJour: [{ jour: "2026-12-01", heures: 8 }, { jour: "2026-12-01", heures: 2 }], heuresPrevues: 40, avancee: 10, finPrevue: null }, AUJ, cal)).toBeNull();
    expect(prevoirFin({ heuresParJour: [{ jour: "2026-12-01", heures: 8 }, { jour: "2026-12-02", heures: 8 }], heuresPrevues: null, avancee: 10, finPrevue: null }, AUJ, cal)).toBeNull();
  });
});

describe("alertes et résumé", () => {
  const rouge = santeProjet({ ...base, dateFin: "2026-11-28" }, AUJ);
  const deuxRouges = santeProjet({ ...base, dateFin: "2026-11-28", coutReel: 2000, avancee: 90 }, AUJ);
  it("passage au rouge : une alerte ; relancé : rien ; nouvelle raison : une seule ; raison revenue : rien", () => {
    const a = nouvellesAlertes(null, rouge, AUJ);
    expect(a.aEnvoyer.map((r) => r.code)).toEqual(["FIN_DEPASSEE"]);
    expect(nouvellesAlertes(a.etat, rouge, AUJ).aEnvoyer).toEqual([]);
    const b = nouvellesAlertes(a.etat, deuxRouges, AUJ);
    expect(b.aEnvoyer.map((r) => r.code)).toEqual(["COUT_DEPASSE"]);
    const vert = nouvellesAlertes(b.etat, santeProjet(base, AUJ), AUJ);
    expect(vert.etat).toMatchObject({ niveau: "vert", rouges: [], alertees: ["FIN_DEPASSEE", "COUT_DEPASSE"] });
    expect(nouvellesAlertes(vert.etat, deuxRouges, AUJ).aEnvoyer).toEqual([]);
  });
  it("texto d'alerte", () => {
    expect(texteAlerte("Pavé Tremblay", rouge.details[0], "https://crm.test/projets/p1")).toBe("🔴 Pavé Tremblay : fin prévue dépassée de 4 jours. https://crm.test/projets/p1");
  });
  it("résumé du lundi : comptes, rouges puis jaunes, sans montant", () => {
    const jaune = santeProjet({ ...base, achatsEnRetard: 1 }, AUJ);
    const t = texteResumeHebdo({ enChantier: 2, aDemarrer: 1, aFacturer: 1, projets: [{ nom: "Cuisine Roy", sante: jaune }, { nom: "Pavé Tremblay", sante: rouge }, { nom: "Muret", sante: santeProjet(base, AUJ) }] });
    expect(t).toBe("Chantiers : 2 en chantier, 1 à démarrer, 1 à facturer. 🔴 Pavé Tremblay (fin prévue dépassée de 4 jours). 🟡 Cuisine Roy (1 achat à commander en retard).");
    expect(texteResumeHebdo({ enChantier: 1, aDemarrer: 0, aFacturer: 0, projets: [{ nom: "Muret", sante: santeProjet(base, AUJ) }] })).toBe("Chantiers : 1 en chantier. Tout est au vert.");
  });
  it("résumé : 480 caractères au plus, tronqué proprement ; rien sans projet actif", () => {
    const projets = Array.from({ length: 20 }, (_, i) => ({ nom: `Projet numéro ${i + 1} avec un nom assez long`, sante: rouge }));
    const t = texteResumeHebdo({ enChantier: 20, aDemarrer: 0, aFacturer: 0, projets })!;
    expect(t.length).toBeLessThanOrEqual(LONGUEUR_RESUME);
    expect(t).toMatch(/\(\+\d+ autres\)$/);
    expect(t).not.toMatch(/\(fin prévue dépassée de 4 jo\b/);
    expect(texteResumeHebdo({ enChantier: 0, aDemarrer: 0, aFacturer: 3, projets: [] })).toBeNull();
  });
});
