import { describe, expect, it } from "vitest";
import { attributsChamp, optionsConfirmation, optionsDemande, verbeDuDebut } from "./confirmation-texte";

describe("fenêtre « demander » (L3-09) : options", () => {
  it("valeurs par défaut : champ texte vide, « OK » / « Annuler »", () => {
    expect(optionsDemande({ titre: "Nom du gabarit" })).toEqual({ titre: "Nom du gabarit", libelle: undefined, valeur: "", type: "texte", aide: undefined, action: "OK", annuler: "Annuler", aCopier: false });
  });
  it("options explicites gardées", () => {
    expect(optionsDemande({ titre: "Contact fait", libelle: "Jours", valeur: "60", type: "nombre", aide: "Vide = aucune.", action: "Noter" }))
      .toMatchObject({ libelle: "Jours", valeur: "60", type: "nombre", aide: "Vide = aucune.", action: "Noter", annuler: "Annuler" });
  });
  it("repli de copie : lecture seule, un bouton « Fermer », aide pour copier à la main", () => {
    const o = optionsDemande({ titre: "Copier le lien", valeur: "https://x.ca/a", aCopier: true });
    expect(o).toMatchObject({ aCopier: true, action: "Fermer", valeur: "https://x.ca/a" });
    expect(o.aide).toMatch(/copiez/i);
  });
  it("titre vide → titre générique", () => {
    expect(optionsDemande({ titre: "  " }).titre).toBe("Votre réponse");
  });
  it("clavier selon le type", () => {
    expect(attributsChamp("nombre")).toEqual({ type: "text", inputMode: "decimal" });
    expect(attributsChamp("url")).toEqual({ type: "url", inputMode: "url" });
    expect(attributsChamp("texte")).toEqual({ type: "text", inputMode: "text" });
  });
});

describe("fenêtre de confirmation : options tirées du texte", () => {
  it("titre = 1re question, reste = explication, verbe = bouton rouge", () => {
    const o = optionsConfirmation("Supprimer cette dépense? Son écriture comptabilisée sera contrepassée automatiquement.");
    expect(o).toMatchObject({ titre: "Supprimer cette dépense?", message: "Son écriture comptabilisée sera contrepassée automatiquement.", action: "Supprimer", annuler: "Annuler", destructif: true });
  });
  it("saut de ligne double = séparation titre / explication", () => {
    const o = optionsConfirmation("Annuler le rendez-vous du 3 déc. ?\n\nIl sera retiré de l'horaire.");
    expect(o).toMatchObject({ titre: "Annuler le rendez-vous du 3 déc. ?", message: "Il sera retiré de l'horaire.", action: "Oui, annuler", annuler: "Retour", destructif: true });
  });
  it("verbe neutre → bouton normal ; sans verbe → « Confirmer »", () => {
    expect(optionsConfirmation("Envoyer la demande de prix (3 matériaux) à a@b.ca?")).toMatchObject({ action: "Envoyer", destructif: false, message: undefined });
    expect(optionsConfirmation("Tous les marchands INCONNUS → personnel ?")).toMatchObject({ action: "Confirmer", destructif: false });
  });
  it("texte très long sans question → titre générique, tout en explication", () => {
    const long = "x".repeat(200);
    expect(optionsConfirmation(long)).toMatchObject({ titre: "Confirmer ?", message: long });
  });
  it("options explicites prioritaires", () => {
    expect(optionsConfirmation({ titre: "Remplacer tout ?", action: "Tout remplacer", annuler: "Remplir les vides", destructif: false })).toMatchObject({ action: "Tout remplacer", annuler: "Remplir les vides", destructif: false });
  });
  it("verbeDuDebut", () => {
    expect(verbeDuDebut("Révoquer ce lien ?")).toBe("Révoquer");
    expect(verbeDuDebut("Ce document est privé.")).toBeNull();
    expect(verbeDuDebut("Désactiver « Nord » ?")).toBe("Désactiver");
  });
});
