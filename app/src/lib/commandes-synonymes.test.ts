import { describe, expect, it } from "vitest";
import { correspondAvecSynonymes, SYNONYMES, termesEquivalents } from "./commandes-synonymes";
import { simplifier } from "./recherche/normaliser";

describe("synonymes des commandes ⌘K (L3-07)", () => {
  it("devis, estimé, estimation, quote → soumission", () => {
    for (const m of ["devis", "estimé", "Estimation", "quote", "DEV"]) expect(termesEquivalents(m), m).toContain("soumission");
  });
  it("chantier / job → projet ; agenda / calendrier → planification ; rdv → rendez-vous ; texto → messages", () => {
    expect(termesEquivalents("chantier")).toContain("projet");
    expect(termesEquivalents("job")).toContain("projet");
    expect(termesEquivalents("agenda")).toContain("planification");
    expect(termesEquivalents("calendrier")).toContain("planification");
    expect(termesEquivalents("rdv")).toContain("rendez-vous");
    expect(termesEquivalents("texto")).toContain("messages");
    expect(termesEquivalents("punch")).toContain("pointage");
  });
  it("mot de moins de 3 lettres : seulement lui-même ; mot inconnu : lui-même", () => {
    expect(termesEquivalents("de")).toEqual(["de"]);
    expect(termesEquivalents("zzz")).toEqual(["zzz"]);
    expect(termesEquivalents("  ")).toEqual([]);
  });
  it("le texte de la commande garde son vrai nom : « devis » trouve « Créer Nouvelle soumission »", () => {
    expect(correspondAvecSynonymes("Créer Nouvelle soumission", "devis")).toBe(true);
    expect(correspondAvecSynonymes("Créer Nouvelle soumission", "nouv estimé")).toBe(true);
    expect(correspondAvecSynonymes("Aller à Planification", "agenda")).toBe(true);
    expect(correspondAvecSynonymes("Créer Nouveau rendez-vous", "rdv")).toBe(true);
    expect(correspondAvecSynonymes("Aller à Projets", "devis")).toBe(false);
    // chaque mot doit trouver : « devis zzz » ne trouve rien
    expect(correspondAvecSynonymes("Créer Nouvelle soumission", "devis zzz")).toBe(false);
  });
  it("clés et synonymes déjà simplifiés (sans accents, minuscules)", () => {
    for (const [cle, syns] of Object.entries(SYNONYMES)) {
      expect(simplifier(cle)).toBe(cle);
      for (const s of syns) expect(simplifier(s), s).toBe(s);
    }
  });
});
