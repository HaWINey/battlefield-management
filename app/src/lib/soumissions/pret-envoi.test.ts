import { describe, expect, it } from "vitest";
import { etatPretEnvoi, type EntreePretEnvoi } from "./pret-envoi";

const base: EntreePretEnvoi = {
  numero: "SOU-2026-0123",
  statut: "BROUILLON",
  signee: false,
  annule: false,
  pdf: { present: true, perime: false },
  refusContrat: null,
  contrat: { statut: "VALIDE", manquants: [], garanties: [{ libelle: "Pavé-uni", dureeMois: 24, confirmee: true }] },
  paiement: [20, 80],
  destinataires: { nom: "Julie Tremblay", email: "julie@exemple.ca", phone: "4185551234" },
  textosActifs: true,
  texteDesabonne: false,
  lien: "https://exemple/soumission/x/y",
  validiteDepassee: false,
};
const etape = (r: ReturnType<typeof etatPretEnvoi>, cle: string) => r.etapes.find((e) => e.cle === cle)!;

describe("etatPretEnvoi (L4-10)", () => {
  it("tout est en ordre : prêt, courriel et texto cochés, aucun bloquant", () => {
    const r = etatPretEnvoi(base);
    expect(r.pret).toBe(true);
    expect(r.bloquants).toEqual([]);
    expect(r.canaux).toEqual({ courriel: true, texto: true });
    expect(r.etapes.every((e) => e.etat === "ok")).toBe(true);
    expect(r.etapes.map((e) => e.cle)).toEqual(["document", "contrat", "garantie", "paiement", "destinataires", "lien"]);
  });

  it("PDF périmé : orange, pas bloquant", () => {
    const r = etatPretEnvoi({ ...base, pdf: { present: true, perime: true } });
    expect(etape(r, "document").etat).toBe("a_faire");
    expect(r.pret).toBe(true);
  });

  it("contrat à valider (refusEnvoi) : bloquant, raison écrite", () => {
    const r = etatPretEnvoi({
      ...base,
      refusContrat: "Le contrat et la garantie de cette soumission ne sont pas encore validés",
      contrat: { statut: "A_FAIRE", manquants: [], garanties: [{ libelle: "Pavé-uni", dureeMois: 24, confirmee: false }] },
    });
    expect(etape(r, "contrat").etat).toBe("bloquant");
    expect(etape(r, "garantie").etat).toBe("a_faire");
    expect(r.pret).toBe(false);
    expect(r.bloquants).toEqual(["Contrat et garantie à valider."]);
  });

  it("contrat à revalider : bloquant avec sa raison", () => {
    const r = etatPretEnvoi({ ...base, refusContrat: "La soumission a changé…", contrat: { statut: "A_REVALIDER", manquants: [], garanties: [] } });
    expect(r.bloquants).toEqual(["Contrat à revalider (la soumission a changé)."]);
  });

  it("entreprise sans contrat : pas d'étape garantie, rien de bloquant", () => {
    const r = etatPretEnvoi({ ...base, contrat: null });
    expect(etape(r, "contrat").etat).toBe("ok");
    expect(r.etapes.some((e) => e.cle === "garantie")).toBe(false);
    expect(r.pret).toBe(true);
  });

  it("contrat impossible à charger : bloquant", () => {
    const r = etatPretEnvoi({ ...base, contrat: "erreur" });
    expect(etape(r, "contrat").etat).toBe("bloquant");
    expect(r.pret).toBe(false);
  });

  it("aucun destinataire : bloquant", () => {
    const r = etatPretEnvoi({ ...base, destinataires: { nom: "Julie", email: null, phone: null } });
    expect(etape(r, "destinataires").etat).toBe("bloquant");
    expect(r.canaux).toEqual({ courriel: false, texto: false });
    expect(r.pret).toBe(false);
  });

  it("client désabonné des textos : texto décoché d'office, courriel seul, prêt", () => {
    const r = etatPretEnvoi({ ...base, texteDesabonne: true });
    expect(r.canaux).toEqual({ courriel: true, texto: false });
    expect(etape(r, "destinataires").etat).toBe("a_faire");
    expect(etape(r, "destinataires").phrase).toMatch(/STOP/);
    expect(r.pret).toBe(true);
  });

  it("désabonné ET sans courriel : bloquant", () => {
    const r = etatPretEnvoi({ ...base, texteDesabonne: true, destinataires: { nom: "Julie", email: null, phone: "4185551234" } });
    expect(r.pret).toBe(false);
  });

  it("textos non configurés : courriel seul, sans orange pour le texto", () => {
    const r = etatPretEnvoi({ ...base, textosActifs: false });
    expect(r.canaux).toEqual({ courriel: true, texto: false });
    expect(etape(r, "destinataires").etat).toBe("ok");
  });

  it("modalités absentes et validité passée : orange", () => {
    const r = etatPretEnvoi({ ...base, paiement: null, validiteDepassee: true });
    expect(etape(r, "paiement").etat).toBe("a_faire");
    expect(etape(r, "lien").etat).toBe("a_faire");
    expect(r.pret).toBe(true);
  });

  it("soumission signée ou annulée : ne s'envoie plus", () => {
    expect(etatPretEnvoi({ ...base, signee: true }).bloquants[0]).toMatch(/déjà signée/);
    expect(etatPretEnvoi({ ...base, annule: true }).pret).toBe(false);
    expect(etatPretEnvoi({ ...base, statut: "REFUSE" }).pret).toBe(false);
  });

  it("aucun prix dans les phrases (le panneau ne montre pas de montant)", () => {
    const r = etatPretEnvoi(base);
    expect(r.etapes.map((e) => e.phrase).join(" ")).not.toMatch(/\$/);
  });
});
