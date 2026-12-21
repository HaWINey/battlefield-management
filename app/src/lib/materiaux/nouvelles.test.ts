import { describe, expect, it } from "vitest";
import { IDENTITE_FICTIVE, IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { ErreurNouvelles, aRappeler, courrielNouvelles, dateLisible, joursOuvrablesEntre } from "./nouvelles-courriel";

describe("courriel « votre soumission avance »", () => {
  it("signé de l'entreprise, avec la date, sans prix", () => {
    const c = courrielNouvelles(IDENTITE_OPERATRICE, { prenom: "Julie", date: "2026-11-27" });
    expect(c.sujet).toContain("Votre soumission avance");
    expect(c.html).toContain("Bonjour Julie,");
    expect(c.html).toContain("vendredi 27 novembre");
    expect(c.texte.trim().endsWith(IDENTITE_OPERATRICE.signature)).toBe(true);
    expect(c.html).not.toMatch(/\d\s*\$/);
    expect(c.html).not.toMatch(/<img|<table/); // courriel ordinaire, pas le gabarit de la marque
  });
  it("sans date : « très bientôt » ; autre entreprise : sa signature", () => {
    const c = courrielNouvelles(IDENTITE_FICTIVE, { prenom: "Marc" });
    expect(c.texte).toContain("très bientôt");
    expect(c.texte).toContain(IDENTITE_FICTIVE.signature);
  });
  it("refuse un prix dans le mot personnel et une date invalide", () => {
    expect(() => courrielNouvelles(IDENTITE_OPERATRICE, { prenom: "J", mot: "ce sera environ 12 000 $" })).toThrow(ErreurNouvelles);
    expect(() => courrielNouvelles(IDENTITE_OPERATRICE, { prenom: "J", date: "demain" })).toThrow(ErreurNouvelles);
    expect(courrielNouvelles(IDENTITE_OPERATRICE, { prenom: "J", mot: "On a bien noté le comptoir blanc." }).texte).toContain("comptoir blanc");
  });
  it("dates et jours ouvrables", () => {
    expect(dateLisible("2026-12-01")).toBe("mardi 1 décembre");
    expect(dateLisible("x")).toBeNull();
    // jeudi 19 nov. → mardi 24 nov. = ven, lun, mar = 3 jours ouvrables
    expect(joursOuvrablesEntre(new Date("2026-11-19T15:00:00Z"), new Date("2026-11-24T15:00:00Z"))).toBe(3);
    expect(joursOuvrablesEntre(new Date("2026-11-20T15:00:00Z"), new Date("2026-11-23T02:00:00Z"))).toBe(0); // ven → dim soir (Québec)
  });
});

describe("rappel « Donner des nouvelles »", () => {
  const mardi = new Date("2026-11-24T15:00:00Z");
  it("3 jours ouvrables sans soumission ni nouvelles → rappel", () => {
    expect(aRappeler({ depuis: new Date("2026-11-19T15:00:00Z"), soumissionEnvoyeeDepuis: false, nouvellesDepuis: false }, mardi)).toBe(true);
    expect(aRappeler({ depuis: new Date("2026-11-20T15:00:00Z"), soumissionEnvoyeeDepuis: false, nouvellesDepuis: false }, mardi)).toBe(false);
  });
  it("soumission envoyée, nouvelles déjà données ou dossier trop vieux → rien", () => {
    const d = new Date("2026-11-16T15:00:00Z");
    expect(aRappeler({ depuis: d, soumissionEnvoyeeDepuis: true, nouvellesDepuis: false }, mardi)).toBe(false);
    expect(aRappeler({ depuis: d, soumissionEnvoyeeDepuis: false, nouvellesDepuis: true }, mardi)).toBe(false);
    expect(aRappeler({ depuis: new Date("2026-10-01T15:00:00Z"), soumissionEnvoyeeDepuis: false, nouvellesDepuis: false }, mardi)).toBe(false);
  });
});
