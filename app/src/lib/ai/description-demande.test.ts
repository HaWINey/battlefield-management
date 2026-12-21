import { describe, expect, it } from "vitest";
import { detailsApercu, entiteDe, genreDe, libelleArgument, premierePhrase, resumeCourt, titreDe, valeurLisible } from "./description-demande";
import { EXPIRATION_MS } from "./tool-policy";

describe("approbations en clair", () => {
  it("expiration à 12 h", () => {
    expect(EXPIRATION_MS).toBe(12 * 3_600_000);
  });

  it("titres écrits à la main, sinon première phrase de la description", () => {
    expect(titreDe("send_quote")).toMatch(/^Envoyer la soumission/);
    expect(titreDe("action:clients.deleteClient")).toMatch(/Supprimer DÉFINITIVEMENT le client/);
    expect(titreDe("action:x.inconnue", "Fait une chose précise. Autre phrase.")).toBe("Fait une chose précise");
    expect(titreDe("action:x.inconnue")).toBe("x.inconnue");
  });

  it("genre selon la catégorie, sinon selon le nom", () => {
    expect(genreDe("sortant", "action:a.b")).toBe("envoi");
    expect(genreDe("argent", "action:a.b")).toBe("argent");
    expect(genreDe("suppression", "action:a.b")).toBe("suppression");
    expect(genreDe(undefined, "void_invoice")).toBe("suppression");
    expect(genreDe(undefined, "create_client_invoice")).toBe("argent");
    expect(genreDe(undefined, "send_quote")).toBe("envoi");
  });

  it("identifiants reconnus par la clé, la description du schéma ou le module", () => {
    expect(entiteDe("quoteId", undefined, "contrat.valider")).toBe("devis");
    expect(entiteDe("id", "Estimation", "estimations.supprimer")).toBe("estimation");
    expect(entiteDe("id", undefined, "clients.deleteClient")).toBe("client");
    expect(entiteDe("id", undefined, "comptabilite.postInvoice")).toBe("facture");
    expect(entiteDe("id", "Facture fournisseur", "comptabilite.payerFournisseur")).toBeNull();
    expect(entiteDe("documentId", "Rendu (Document)", "rendus.retirer")).toBe("document");
    expect(entiteDe("note", undefined, "a.b")).toBeNull();
  });

  it("valeurs lisibles : montants, booléens, canaux, lignes, textes longs", () => {
    expect(valeurLisible("montant", 1954.39)?.valeur).toMatch(/1\s?954,39\s?\$/);
    expect(valeurLisible("envoyer", false)?.valeur).toBe("Non");
    expect(valeurLisible("canal", "les_deux")?.valeur).toBe("courriel + texto");
    const l = valeurLisible("lignes", [{ description: "Acompte 25 %", montant: 3002.5 }]);
    expect(l?.long).toBe(true);
    expect(l?.valeur).toMatch(/^• Acompte 25 % — 3\s?002,50\s?\$/);
    expect(valeurLisible("texto", "Bonjour")?.long).toBe(true);
    expect(valeurLisible("x", "")).toBeNull();
    expect(libelleArgument("rang")).toBe("Versement no");
    expect(libelleArgument("billId")).toBe("Bill Id");
    expect(libelleArgument("foo", "Moment de la vidéo (facultatif)")).toBe("Moment de la vidéo");
  });

  it("aperçu : destinataire et textes qui partiront", () => {
    const d = detailsApercu({ destinataire: { nom: "Annie", courriel: "a@x.ca", telephone: null }, courriel: { objet: "Votre maquette", texte: "Bonjour" }, texto: "Salut", lien: "https://l" });
    expect(d.map((x) => x.libelle)).toEqual(["Destinataire", "Objet du courriel", "Courriel qui partira", "Texto qui partira", "Lien"]);
    expect(d[0].valeur).toBe("Annie · a@x.ca");
  });

  it("résumé court du texto à l'admin (sans parenthèse)", () => {
    expect(resumeCourt({ titre: "Envoyer la soumission au client (courriel + texto)", genre: "envoi", personne: "Amélie", cibles: [], details: [] })).toBe("Envoyer la soumission au client — Amélie");
    expect(premierePhrase("Un. Deux.")).toBe("Un.");
  });
});
