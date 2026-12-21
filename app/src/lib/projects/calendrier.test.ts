import { describe, expect, it } from "vitest";
import { Calendrier, jourQuebec, lireFermetures, vacancesConstruction } from "./calendrier";
import { premierCreneauLibre } from "./start";

/** Module 16 (R3) — calendrier ouvrable : fins de semaine, fériés du Québec, vacances de la construction, fermetures. */
const sansVacances = new Calendrier({ vacancesConstruction: false });
const cal = new Calendrier();

describe("calendrier ouvrable", () => {
  it("fériés du Québec 2026 non ouvrables (vacances de la construction coupées pour isoler les fériés)", () => {
    // Jour de l'An (jeu.), Vendredi saint (Pâques = 5 avril), Patriotes (lundi avant le 25 mai : 18 mai),
    // Fête nationale (mer.), Fête du Canada (mer.), Fête du Travail (7 sept.), Action de grâce (12 oct.), Noël (ven.).
    for (const j of ["2026-01-01", "2026-04-03", "2026-05-18", "2026-06-24", "2026-07-01", "2026-09-07", "2026-10-12", "2026-12-25"]) {
      expect(sansVacances.ouvrable(j), j).toBe(false);
    }
    // Lundi de Pâques, veille de la Saint-Jean, mardi après la Fête du Travail : ouvrables.
    for (const j of ["2026-04-06", "2026-06-23", "2026-09-08"]) expect(sansVacances.ouvrable(j), j).toBe(true);
  });

  it("fins de semaine non ouvrables", () => {
    expect(cal.ouvrable("2026-11-28")).toBe(false); // samedi
    expect(cal.ouvrable("2026-11-29")).toBe(false); // dimanche
    expect(cal.ouvrable("2026-11-30")).toBe(true); // lundi
  });

  it("vacances d'été : avant-dernier dimanche de juillet, 14 jours (2026-07-19 → 2026-08-01)", () => {
    // Dimanches de juillet 2026 : 5, 12, 19, 26 → avant-dernier = 19.
    expect(vacancesConstruction(2026)[0]).toMatchObject({ debut: "2026-07-19", fin: "2026-08-01" });
    expect(cal.ouvrable("2026-07-17")).toBe(true); // vendredi d'avant
    expect(cal.ouvrable("2026-07-20")).toBe(false);
    expect(cal.ouvrable("2026-07-31")).toBe(false);
    expect(cal.ouvrable("2026-08-03")).toBe(true); // lundi de la reprise
    expect(sansVacances.ouvrable("2026-07-20")).toBe(true);
  });

  it("vacances des Fêtes : dimanche du 25 décembre ou d'avant, 14 jours, à cheval sur deux années", () => {
    // 25 décembre 2026 = vendredi → dimanche 20 décembre → samedi 2 janvier 2027.
    expect(vacancesConstruction(2026)[1]).toMatchObject({ debut: "2026-12-20", fin: "2027-01-02" });
    expect(cal.ouvrable("2026-12-18")).toBe(true);
    expect(cal.ouvrable("2026-12-21")).toBe(false);
    expect(cal.ouvrable("2026-12-31")).toBe(false);
    expect(cal.prochain("2026-12-21")).toBe("2027-01-04");
    // 25 décembre 2022 = dimanche : les vacances commencent ce jour-là.
    expect(vacancesConstruction(2022)[1].debut).toBe("2022-12-25");
  });

  it("fermetures propres à l'entreprise (Réglages), entrées invalides ignorées", () => {
    const fermetures = lireFermetures([{ debut: "2026-11-02", fin: "2026-11-03", nom: "Inventaire" }, { debut: "2 nov", fin: "x" }, null, "a"]);
    expect(fermetures).toEqual([{ debut: "2026-11-02", fin: "2026-11-03", nom: "Inventaire" }]);
    const c = new Calendrier({ fermetures });
    expect(c.ouvrable("2026-11-02")).toBe(false);
    expect(c.ouvrable("2026-11-03")).toBe(false);
    expect(c.ouvrable("2026-11-04")).toBe(true);
    expect(c.prochain("2026-11-02")).toBe("2026-11-04");
    expect(lireFermetures("rien")).toEqual([]);
  });

  it("decaler : positif, négatif (vers le passé), zéro", () => {
    expect(cal.decaler("2026-11-27", 1)).toBe("2026-11-30"); // vendredi + 1 → lundi
    expect(cal.decaler("2026-11-30", -1)).toBe("2026-11-27"); // lundi − 1 → vendredi
    expect(cal.decaler("2027-01-04", -1)).toBe("2026-12-18"); // par-dessus les Fêtes
    expect(cal.decaler("2026-11-30", 0)).toBe("2026-11-30");
    expect(cal.decaler("2026-11-05", -4)).toBe("2026-10-30"); // jeudi − 4 → vendredi précédent
  });

  it("ecart : signé, en jours ouvrables", () => {
    expect(cal.ecart("2026-11-27", "2026-11-30")).toBe(1);
    expect(cal.ecart("2026-11-30", "2026-11-27")).toBe(-1);
    expect(cal.ecart("2026-11-30", "2026-11-30")).toBe(0);
    expect(cal.ecart("2026-12-18", "2027-01-15")).toBe(10);
    expect(cal.ecart("2027-01-15", "2026-12-18")).toBe(-10);
  });

  it("prochain, precedent, jourN, compter", () => {
    expect(cal.prochain("2026-11-28")).toBe("2026-11-30");
    expect(cal.precedent("2026-11-29")).toBe("2026-11-27");
    expect(cal.jourN("2026-11-28", 1)).toBe("2026-11-30");
    expect(cal.jourN("2026-11-30", 6)).toBe("2026-12-07");
    expect(cal.compter("2026-11-27", "2026-11-30")).toBe(2);
    expect(cal.compter("2026-11-30", "2026-11-27")).toBe(0);
  });

  it("jourQuebec : jour de l'instant à l'heure de Québec (le conteneur est en UTC)", () => {
    expect(jourQuebec(new Date("2026-11-30T03:00:00.000Z"))).toBe("2026-11-29"); // 22 h la veille à Québec
    expect(jourQuebec(new Date("2026-11-30T15:00:00.000Z"))).toBe("2026-11-30");
  });
});

describe("R3 — date de début", () => {
  it("signature le vendredi 2026-12-18 + délai de 10 jours ouvrables → 2027-01-15", () => {
    // Le 18 décembre est ouvrable (dernier jour avant les Fêtes de la construction, 2026-12-20 → 2027-01-02 ; le 1er
    // janvier est aussi férié). Jours ouvrables suivants : 4, 5, 6, 7, 8 janvier (1 à 5), puis 11, 12, 13, 14, 15
    // janvier (6 à 10) → le 10e jour ouvrable est le vendredi 2027-01-15.
    expect(cal.decaler(cal.prochain("2026-12-18"), 10)).toBe("2027-01-15");
    expect(premierCreneauLibre(cal, cal.decaler("2026-12-18", 10), 3, new Set())).toBe("2027-01-15");
  });

  it("premierCreneauLibre : décale après les jours déjà occupés du responsable", () => {
    // 3 jours voulus à partir du lundi 2 novembre ; le mercredi 4 est occupé → premier bloc libre jeudi 5 (5, 6, 9).
    expect(premierCreneauLibre(cal, "2026-11-02", 3, new Set(["2026-11-04"]))).toBe("2026-11-05");
    // Tout occupé du 2 au 6 → lundi 9.
    expect(premierCreneauLibre(cal, "2026-11-02", 2, new Set(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"]))).toBe("2026-11-09");
    // Aucun conflit : le premier jour ouvrable ≥ la date demandée (samedi → lundi).
    expect(premierCreneauLibre(cal, "2026-11-28", 5, new Set(["2026-11-27"]))).toBe("2026-11-30");
    // Un jour occupé APRÈS le bloc ne gêne pas.
    expect(premierCreneauLibre(cal, "2026-11-02", 2, new Set(["2026-11-04"]))).toBe("2026-11-02");
  });
});
