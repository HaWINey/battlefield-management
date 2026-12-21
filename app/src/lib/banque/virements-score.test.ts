import { describe, expect, it } from "vitest";
import {
  cleNumero, concordanceNoms, memeNumero, motsDuNom, nomExpediteur, numerosDans, proposerRapprochements, validerAvisIa,
  type Attendu, type TxCandidat,
} from "./virements-score";

const att = (o: Partial<Attendu> & { id: string; montant: number }): Attendu => ({
  type: "DEPOT", clientId: "c1", clientNom: "Jean Tremblay", noms: [], projectId: "p1", projectNom: "Pavé", invoiceId: null,
  libelle: "dépôt", numeros: ["SOU-2026-0069"], depuis: new Date("2026-11-01T12:00:00Z"), ...o,
});
const tx = (o: Partial<TxCandidat> & { id: string; montant: number }): TxCandidat => ({
  date: new Date("2026-11-20T12:00:00Z"), description: "Interac e-Transfer from /Jean Tremblay/", contrepartie: "Jean Tremblay", ecartes: [], ...o,
});

describe("normalisation des noms", () => {
  it("accents, casse, ponctuation, « inc. »", () => {
    expect(motsDuNom("Tremblay, Jean-Philippe Inc.")).toEqual(["tremblay", "jean", "philippe"]);
    expect(motsDuNom("Éloïse Côté")).toEqual(["eloise", "cote"]);
  });
  it("ordre prénom / nom, initiales, casse", () => {
    expect(concordanceNoms("TREMBLAY JEAN", "Jean Tremblay")).toBe("complet");
    expect(concordanceNoms("J. Tremblay", "Jean Tremblay")).toBe("complet");
    expect(concordanceNoms("jean tremblay", "Jean-Philippe Tremblay")).toBe("complet");
    expect(concordanceNoms("Gestion ABC", "Gestion ABC inc.")).toBe("complet");
  });
  it("conjoint (même nom de famille) = famille ; autre personne = non", () => {
    expect(concordanceNoms("Sophie Tremblay", "Jean Tremblay")).toBe("famille");
    expect(concordanceNoms("Marc Gagnon", "Jean Tremblay")).toBe("non");
    expect(concordanceNoms("J T", "Jean Tremblay")).toBe("non"); // initiales seules : rien d'entier
  });
  it("expéditeur : contrepartie, sinon description sans les mots de la banque", () => {
    expect(nomExpediteur("Interac e-Transfer from /Jean Tremblay/", "Jean Tremblay")).toBe("Jean Tremblay");
    expect(nomExpediteur("Money transfer received from MARIE COTE", null)).toBe("marie cote");
    expect(nomExpediteur("Mobile Deposit", null)).toBeNull();
  });
});

describe("numéros SOU- / FAC-", () => {
  it("lus dans la description et comparés", () => {
    expect(cleNumero("SOU-2026-0069")).toBe("SOU:2026:69");
    expect(cleNumero("FAC-000031")).toBe("FAC::31");
    expect(numerosDans("Paiement fac 31 merci")).toEqual(["FAC::31"]);
    expect(numerosDans("depot SOU 2026-0069")).toEqual(["SOU:2026:69"]);
    expect(memeNumero("FAC::31", "FAC::31")).toBe(true);
    expect(memeNumero("SOU::69", "SOU:2026:69")).toBe(true);
    expect(memeNumero("SOU:2025:69", "SOU:2026:69")).toBe(false);
  });
});

describe("proposerRapprochements", () => {
  it("montant exact + nom concordant, un seul attendu → SÛR", () => {
    const [p] = proposerRapprochements([tx({ id: "t1", montant: 776.08 })], [att({ id: "DEPOT:p1", montant: 776.08 }), att({ id: "DEPOT:p2", projectId: "p2", clientId: "c2", clientNom: "Marc Gagnon", montant: 500 })]);
    expect(p).toMatchObject({ txId: "t1", attenduIds: ["DEPOT:p1"], niveau: "SUR", montant: "exact", nom: "complet" });
  });
  it("montant exact mais nom inconnu → PROBABLE (jamais SÛR), l'IA peut départager", () => {
    const [p] = proposerRapprochements([tx({ id: "t1", montant: 776.08, description: "Interac e-Transfer from /Sophie Roy/", contrepartie: "Sophie Roy" })], [att({ id: "DEPOT:p1", montant: 776.08 })]);
    expect(p.niveau).toBe("PROBABLE");
    expect(p.aiderIa).toBe(true);
    expect(p.plausibles).toEqual(["DEPOT:p1"]);
  });
  it("numéro de soumission écrit + montant exact → SÛR même sans nom", () => {
    const [p] = proposerRapprochements([tx({ id: "t1", montant: 776.08, description: "Virement SOU-2026-0069", contrepartie: null })], [att({ id: "DEPOT:p1", montant: 776.08 })]);
    expect(p.niveau).toBe("SUR");
    expect(p.numero).toBe(true);
  });
  it("deux attendus du même client au même montant → pas SÛR", () => {
    const r = proposerRapprochements([tx({ id: "t1", montant: 500 })], [att({ id: "DEPOT:p1", montant: 500 }), att({ id: "FACTURE:f1", type: "FACTURE", invoiceId: "f1", projectId: "p3", montant: 500, numeros: ["FAC-000031"] })]);
    expect(r).toHaveLength(1);
    expect(r[0].niveau).toBe("PROBABLE");
  });
  it("somme de deux attendus du même client = PROBABLE avec nom", () => {
    const [p] = proposerRapprochements([tx({ id: "t1", montant: 1500 })], [
      att({ id: "FACTURE:f1", type: "FACTURE", invoiceId: "f1", montant: 1000, numeros: [] }),
      att({ id: "FACTURE:f2", type: "FACTURE", invoiceId: "f2", montant: 500, numeros: [] }),
    ]);
    expect(p).toMatchObject({ montant: "somme", niveau: "PROBABLE" });
    expect(p.attenduIds.sort()).toEqual(["FACTURE:f1", "FACTURE:f2"]);
  });
  it("virement antérieur à la signature : jamais pour cet attendu", () => {
    const r = proposerRapprochements([tx({ id: "t1", montant: 776.08, date: new Date("2026-10-01T12:00:00Z") })], [att({ id: "DEPOT:p1", montant: 776.08 })]);
    expect(r).toEqual([]);
  });
  it("jamais deux transactions pour le même attendu, ni deux attendus pour une transaction", () => {
    const r = proposerRapprochements(
      [tx({ id: "t1", montant: 776.08 }), tx({ id: "t2", montant: 776.08, date: new Date("2026-11-21T12:00:00Z") })],
      [att({ id: "DEPOT:p1", montant: 776.08 })],
    );
    expect(r).toHaveLength(1);
    expect(r[0].txId).toBe("t1");
    // Deux candidats forts pour le même attendu : pas SÛR.
    expect(r[0].niveau).not.toBe("SUR");
    const ids = r.flatMap((p) => p.attenduIds);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("attendu écarté : plus jamais reproposé pour cette transaction", () => {
    expect(proposerRapprochements([tx({ id: "t1", montant: 776.08, ecartes: ["DEPOT:p1"] })], [att({ id: "DEPOT:p1", montant: 776.08 })])).toEqual([]);
  });
  it("versement « suivant » seulement en paire avec le dépôt du même projet", () => {
    const depot = att({ id: "DEPOT:p1", montant: 300 });
    const v2 = att({ id: "VERSEMENT:p1:2", type: "VERSEMENT", montant: 700, libelle: "versement 2 de 2", seulementEnPaire: true });
    // 700 $ seul : jamais le versement « suivant » (au plus le dépôt du même client, montant différent → INCERTAIN).
    const seul = proposerRapprochements([tx({ id: "t1", montant: 700 })], [depot, v2]);
    expect(seul.flatMap((p) => p.attenduIds)).not.toContain("VERSEMENT:p1:2");
    expect(seul.every((p) => p.niveau === "INCERTAIN")).toBe(true);
    const [p] = proposerRapprochements([tx({ id: "t1", montant: 1000 })], [depot, v2]);
    expect(p.attenduIds.sort()).toEqual(["DEPOT:p1", "VERSEMENT:p1:2"]);
  });
  it("nom complet, montant différent → INCERTAIN (paiement partiel ?)", () => {
    const [p] = proposerRapprochements([tx({ id: "t1", montant: 100 })], [att({ id: "DEPOT:p1", montant: 776.08 })]);
    expect(p).toMatchObject({ niveau: "INCERTAIN", montant: "autre" });
  });
  it("rien de plausible → aucune proposition", () => {
    expect(proposerRapprochements([tx({ id: "t1", montant: 42, description: "Mobile Deposit", contrepartie: null })], [att({ id: "DEPOT:p1", montant: 776.08 })])).toEqual([]);
  });
});

describe("réponse de l'IA", () => {
  it("JSON strict validé ; hors liste ou confiance invalide → null", () => {
    expect(validerAvisIa({ attenduId: "A1", confiance: 0.9, raison: "conjoint" }, ["A1"])).toEqual({ attenduId: "A1", confiance: 0.9, raison: "conjoint" });
    expect(validerAvisIa({ attenduId: null, confiance: 0.2, raison: "" }, ["A1"])).toMatchObject({ attenduId: null });
    expect(validerAvisIa({ attenduId: "A9", confiance: 0.9 }, ["A1"])).toBeNull();
    expect(validerAvisIa({ attenduId: "A1", confiance: 3 }, ["A1"])).toBeNull();
    expect(validerAvisIa("n'importe quoi", ["A1"])).toBeNull();
  });
});
