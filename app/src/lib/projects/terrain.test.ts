import { describe, expect, it } from "vitest";
import { bornesJourQuebec, compteurDeficiences, heuresPointees, messageImprevu, messageRapport, numeroAvenant, texteAlerteBlocage, transitionAvenantPermise } from "./terrain";

describe("heures pointées du jour", () => {
  it("additionne les entrées fermées (heures calculées sinon durée) et l'entrée ouverte jusqu'à maintenant, au quart d'heure", () => {
    const t = (h: number, m = 0) => new Date(Date.UTC(2030, 5, 4, h, m));
    expect(heuresPointees([], t(20))).toBe(0);
    expect(heuresPointees([{ clockIn: t(11), clockOut: t(15), heuresTravaillees: 3.5 }], t(20))).toBe(3.5);
    expect(heuresPointees([{ clockIn: t(11), clockOut: t(15, 10), heuresTravaillees: null }], t(20))).toBe(4.25);
    expect(heuresPointees([{ clockIn: t(11), clockOut: t(12), heuresTravaillees: 1 }, { clockIn: t(13), clockOut: null, heuresTravaillees: null }], t(15, 7))).toBe(3);
  });
  it("bornes d'une journée de Québec (heure avancée : UTC-4)", () => {
    const b = bornesJourQuebec("2030-06-04");
    expect(b.debut.toISOString()).toBe("2030-06-04T04:00:00.000Z");
    expect(b.fin.toISOString()).toBe("2030-06-05T04:00:00.000Z");
    expect(bornesJourQuebec("2030-01-15").debut.toISOString()).toBe("2030-01-15T05:00:00.000Z");
  });
});

describe("messages du chantier (jamais de prix)", () => {
  it("rapport : fait, détails, blocage avec mention du responsable", () => {
    const m = messageRapport({ auteur: "Maxime", jour: "2030-06-04", fait: "Armoires posées", bloque: "Comptoir pas livré", heures: 7.5, meteo: "Pluie", nbPhotos: 2, responsableId: "u1" });
    expect(m).toContain("Rapport de fin de journée — Maxime, mardi 4 juin");
    expect(m).toContain("Armoires posées");
    expect(m).toContain("7,5 h · météo : Pluie · 2 photos");
    expect(m).toContain("⚠ Bloqué : Comptoir pas livré <@u1>");
    expect(m).not.toMatch(/\$/);
  });
  it("rapport sans blocage : ni « Bloqué » ni mention ; modification signalée", () => {
    const m = messageRapport({ auteur: "Maxime", jour: "2030-06-04", fait: "Peinture", responsableId: "u1", modifie: true });
    expect(m).toContain("(mis à jour)");
    expect(m).not.toContain("Bloqué");
    expect(m).not.toContain("<@u1>");
  });
  it("imprévu : numéro, impact, à faire approuver, jamais de montant", () => {
    const m = messageImprevu({ auteur: "Maxime", numero: "AV-P-0012-1", description: "Pourriture sous le plancher", impactJours: 2, responsableId: "u1" });
    expect(m).toContain("AV-P-0012-1");
    expect(m).toContain("2 jours de plus");
    expect(m).toContain("approuver");
    expect(m).not.toMatch(/\$|montant/i);
  });
  it("alerte de blocage : courte, avec le lien", () => {
    expect(texteAlerteBlocage({ projet: "Cuisine", auteur: "Maxime", bloque: "x".repeat(400), lien: "https://crm.test/projets/p1" })).toMatch(/^⚠ Chantier bloqué — Cuisine \(Maxime\) : x{299}…\nhttps:\/\/crm\.test\/projets\/p1$/);
  });
});

describe("avenants", () => {
  it("numéro : AV-<n° du projet>-<n>, premier libre ; AV-<n> sans numéro", () => {
    expect(numeroAvenant("P-0012", [])).toBe("AV-P-0012-1");
    expect(numeroAvenant("P-0012", ["AV-P-0012-1"])).toBe("AV-P-0012-2");
    expect(numeroAvenant("P-0012", ["AV-P-0012-2"])).toBe("AV-P-0012-3");
    expect(numeroAvenant(null, ["AV-1", "AV-2"])).toBe("AV-3");
    expect(numeroAvenant("  ", [])).toBe("AV-1");
  });
  it("statuts : BROUILLON → ENVOYE → ACCEPTE / REFUSE, retours prévus seulement", () => {
    expect(transitionAvenantPermise("BROUILLON", "ENVOYE")).toBe(true);
    expect(transitionAvenantPermise("BROUILLON", "ACCEPTE")).toBe(false);
    expect(transitionAvenantPermise("ENVOYE", "ACCEPTE")).toBe(true);
    expect(transitionAvenantPermise("ENVOYE", "REFUSE")).toBe(true);
    expect(transitionAvenantPermise("REFUSE", "ACCEPTE")).toBe(false);
    expect(transitionAvenantPermise("ACCEPTE", "ENVOYE")).toBe(true);
  });
});

describe("déficiences", () => {
  it("compteur", () => {
    expect(compteurDeficiences([])).toEqual({ aFaire: 0, faites: 0, libelle: "aucune" });
    expect(compteurDeficiences(["A_FAIRE", "FAIT", "A_FAIRE", "A_FAIRE"]).libelle).toBe("3 à faire");
    expect(compteurDeficiences(["FAIT", "FAIT"]).libelle).toBe("tout est fait");
  });
});
