import { describe, expect, it } from "vitest";
import {
  avisProjetActif, avisProjetFerme, cleChoixProjet, clientDuDossier, decisionALaSignature, lireChoixProjet, projetActif, projetsProposables, refusProjetChoisi,
  type ProjetDuClient,
} from "./ajout-projet-regles";

const projet = (o: Partial<ProjetDuClient> = {}): ProjetDuClient => ({ id: "p1", name: "Cuisine Fictif", status: "EN_COURS", clientId: "c1", archivedAt: null, ...o });

describe("ajout au projet — projets proposables (décision 1)", () => {
  it("planifié, en cours et EN PAUSE sont actifs ; terminé, annulé, archivé non", () => {
    expect(projetActif(projet({ status: "PLANIFIE" }))).toBe(true);
    expect(projetActif(projet({ status: "EN_COURS" }))).toBe(true);
    expect(projetActif(projet({ status: "EN_PAUSE" }))).toBe(true);
    expect(projetActif(projet({ status: "TERMINE" }))).toBe(false);
    expect(projetActif(projet({ status: "ANNULE" }))).toBe(false);
    expect(projetActif(projet({ archivedAt: new Date() }))).toBe(false);
  });

  it("seulement les projets actifs DU client", () => {
    const liste = [
      projet({ id: "a", name: "Cuisine" }),
      projet({ id: "b", name: "Salle de bain", status: "EN_PAUSE" }),
      projet({ id: "c", name: "Vieux", status: "TERMINE" }),
      projet({ id: "d", name: "Annulé", status: "ANNULE" }),
      projet({ id: "e", name: "Autre client", clientId: "c2" }),
      projet({ id: "f", name: "Archivé", archivedAt: new Date() }),
    ];
    expect(projetsProposables(liste, "c1")).toEqual([
      { id: "a", nom: "Cuisine", statut: "EN_COURS" },
      { id: "b", nom: "Salle de bain", statut: "EN_PAUSE" },
    ]);
  });

  it("aucun client (lead sans fiche, même si son téléphone ressemble à un client) : rien proposé (décision 5)", () => {
    expect(clientDuDossier(null, null)).toBeNull();
    expect(projetsProposables([projet()], null)).toEqual([]);
  });

  it("client du dossier : fiche de l'estimation, sinon celle RELIÉE au lead", () => {
    expect(clientDuDossier("c1", "c2")).toBe("c1");
    expect(clientDuDossier(null, "c2")).toBe("c2");
  });

  it("avis sans choix : un ou plusieurs projets actifs, rien sinon", () => {
    expect(avisProjetActif([])).toBeNull();
    expect(avisProjetActif([{ id: "a", nom: "Cuisine", statut: "EN_COURS" }])).toContain("déjà un projet actif : « Cuisine »");
    expect(avisProjetActif([{ id: "a", nom: "Cuisine", statut: "EN_COURS" }, { id: "b", nom: "Bain", statut: "EN_PAUSE" }])).toContain("« Cuisine », « Bain »");
  });
});

describe("ajout au projet — validation du projetId", () => {
  it("lit projetId / nouveauProjet et refuse les deux ensemble", () => {
    expect(lireChoixProjet({})).toEqual({ ok: true, projetId: null, nouveauProjet: false });
    expect(lireChoixProjet({ projetId: " p1 " })).toEqual({ ok: true, projetId: "p1", nouveauProjet: false });
    expect(lireChoixProjet({ projetId: "", nouveauProjet: true })).toEqual({ ok: true, projetId: null, nouveauProjet: true });
    expect(lireChoixProjet({ projetId: "p1", nouveauProjet: true }).ok).toBe(false);
    expect(lireChoixProjet({ projetId: 42 }).ok).toBe(false);
  });

  it("projet introuvable (ou d'une autre organisation), d'un autre client, fermé ou archivé : refusé", () => {
    expect(refusProjetChoisi(null, "c1")).toMatch(/introuvable/);
    expect(refusProjetChoisi(projet({ clientId: "c2" }), "c1")).toMatch(/pas un projet de ce client/);
    expect(refusProjetChoisi(projet({ status: "TERMINE" }), "c1")).toMatch(/terminé/);
    expect(refusProjetChoisi(projet({ status: "ANNULE" }), "c1")).toMatch(/annulé/);
    expect(refusProjetChoisi(projet({ archivedAt: new Date() }), "c1")).toMatch(/archivé/);
  });

  it("estimation sans fiche client : ajout impossible", () => {
    expect(refusProjetChoisi(projet(), null)).toMatch(/aucune fiche client/);
  });

  it("projet actif (même en pause) du client : permis", () => {
    expect(refusProjetChoisi(projet(), "c1")).toBeNull();
    expect(refusProjetChoisi(projet({ status: "EN_PAUSE" }), "c1")).toBeNull();
  });

  it("clé du choix gardé", () => {
    expect(cleChoixProjet("q1")).toBe("ajout-projet:q1");
  });
});

describe("ajout au projet — règle à la signature (décision 4)", () => {
  const base = { choix: "p1", quoteProjectId: null, clientId: "c1", projet: projet() };

  it("aucun choix : rien ne change", () => {
    expect(decisionALaSignature({ ...base, choix: null })).toEqual({ type: "SANS_CHOIX" });
  });

  it("projet choisi encore actif : ajout", () => {
    expect(decisionALaSignature(base)).toEqual({ type: "AJOUT", projectId: "p1" });
    expect(decisionALaSignature({ ...base, projet: projet({ status: "EN_PAUSE" }) })).toEqual({ type: "AJOUT", projectId: "p1" });
    expect(decisionALaSignature({ ...base, quoteProjectId: "p1" })).toEqual({ type: "AJOUT", projectId: "p1" });
  });

  it("projet terminé, annulé, archivé, fusionné (disparu) ou passé à un autre client : nouveau projet", () => {
    expect(decisionALaSignature({ ...base, projet: projet({ status: "TERMINE" }) })).toMatchObject({ type: "PROJET_FERME", raison: "TERMINE" });
    expect(decisionALaSignature({ ...base, projet: projet({ status: "ANNULE" }) })).toMatchObject({ type: "PROJET_FERME", raison: "ANNULE" });
    expect(decisionALaSignature({ ...base, projet: projet({ archivedAt: new Date() }) })).toMatchObject({ type: "PROJET_FERME", raison: "ARCHIVE" });
    expect(decisionALaSignature({ ...base, projet: null })).toMatchObject({ type: "PROJET_FERME", raison: "FUSIONNE_OU_SUPPRIME", nomProjet: null });
    expect(decisionALaSignature({ ...base, projet: projet({ clientId: "c2" }) })).toMatchObject({ type: "PROJET_FERME", raison: "AUTRE_CLIENT" });
    expect(decisionALaSignature({ ...base, clientId: null })).toMatchObject({ type: "PROJET_FERME", raison: "AUTRE_CLIENT" });
  });

  it("soumission rattachée entre-temps à un AUTRE projet : ce rattachement l'emporte", () => {
    expect(decisionALaSignature({ ...base, quoteProjectId: "p9" })).toEqual({ type: "SANS_CHOIX" });
    expect(decisionALaSignature({ ...base, quoteProjectId: "p9", projet: projet({ status: "TERMINE" }) })).toEqual({ type: "SANS_CHOIX" });
  });

  it("avis interne à l'admin : numéro, projet et raison, jamais de prix", () => {
    const d = decisionALaSignature({ ...base, projet: projet({ status: "TERMINE" }) });
    if (d.type !== "PROJET_FERME") throw new Error("attendu : PROJET_FERME");
    const texte = avisProjetFerme("SOU-2026-0300", d);
    expect(texte).toContain("SOU-2026-0300");
    expect(texte).toContain("« Cuisine Fictif »");
    expect(texte).toContain("est terminé");
    expect(texte).toContain("NOUVEAU projet");
    expect(texte).not.toMatch(/\$/);
  });
});
