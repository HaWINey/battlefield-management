import { describe, expect, it } from "vitest";
import { DEBUT_PLAN_22, codeNonSignable, etatSignable, finDeValidite, messageNonSignable, type QuotePourSignature } from "./signable";

const maintenant = new Date("2026-12-16T17:00:00Z");
const recente = new Date("2026-12-10T15:00:00Z");
const ancienne = new Date("2026-11-20T15:00:00Z");
const q = (p: Partial<QuotePourSignature> = {}): QuotePourSignature => ({
  status: "ENVOYE", signedAt: null, brouillonAnnuleLe: null, dateValidite: null, createdAt: recente, ...p,
});
const valide = { statut: "VALIDE" as const, signee: false, manquants: [] as string[] };

describe("soumission signable en ligne (L1-04)", () => {
  it("envoyée avec contrat validé → signable", () => {
    expect(etatSignable(q(), valide, maintenant)).toEqual({ ok: true });
  });
  it("organisation sans contrat → signable comme avant", () => {
    expect(etatSignable(q(), null, maintenant)).toEqual({ ok: true });
  });
  it("déjà signée", () => {
    expect(etatSignable(q({ signedAt: maintenant }), valide, maintenant)).toEqual({ ok: false, raison: "SIGNEE" });
  });
  it("brouillon : jamais, même avec un contrat validé ou sans contrat", () => {
    expect(etatSignable(q({ status: "BROUILLON" }), valide, maintenant)).toEqual({ ok: false, raison: "BROUILLON" });
    expect(etatSignable(q({ status: "BROUILLON" }), null, maintenant)).toEqual({ ok: false, raison: "BROUILLON" });
    expect(etatSignable(q({ status: "BROUILLON", createdAt: ancienne }), { ...valide, statut: "A_FAIRE" }, maintenant)).toEqual({ ok: false, raison: "BROUILLON" });
  });
  it("refusée, brouillon annulé → fermée ; expirée → expirée", () => {
    expect(etatSignable(q({ status: "REFUSE" }), valide, maintenant)).toEqual({ ok: false, raison: "FERMEE" });
    expect(etatSignable(q({ status: "EXPIRE", brouillonAnnuleLe: recente }), valide, maintenant)).toEqual({ ok: false, raison: "FERMEE" });
    expect(etatSignable(q({ status: "EXPIRE" }), valide, maintenant)).toEqual({ ok: false, raison: "EXPIREE" });
  });
  it("contrat à valider : refusé pour une soumission d'après le plan 22", () => {
    expect(etatSignable(q(), { ...valide, statut: "A_FAIRE" }, maintenant)).toEqual({ ok: false, raison: "CONTRAT_A_FAIRE" });
  });
  it("contrat à valider : soumission d'avant le plan 22 déjà envoyée → signable comme avant (D-L1-c)", () => {
    expect(etatSignable(q({ createdAt: ancienne }), { ...valide, statut: "A_FAIRE" }, maintenant)).toEqual({ ok: true });
    expect(etatSignable(q({ createdAt: new Date(DEBUT_PLAN_22.getTime() - 1) }), { ...valide, statut: "A_FAIRE" }, maintenant)).toEqual({ ok: true });
    expect(etatSignable(q({ createdAt: DEBUT_PLAN_22 }), { ...valide, statut: "A_FAIRE" }, maintenant)).toEqual({ ok: false, raison: "CONTRAT_A_FAIRE" });
  });
  it("contrat à revalider ou données manquantes → refusé", () => {
    expect(etatSignable(q(), { ...valide, statut: "A_REVALIDER" }, maintenant)).toEqual({ ok: false, raison: "CONTRAT_A_REVALIDER" });
    expect(etatSignable(q(), { ...valide, manquants: ["Adresse des travaux."] }, maintenant)).toEqual({ ok: false, raison: "CONTRAT_A_REVALIDER" });
  });
  it("contrat déjà signé (soumission à re-signer impossible, mais rien à valider) → aucune exigence de contrat", () => {
    expect(etatSignable(q(), { statut: "A_FAIRE", signee: true, manquants: [] }, maintenant)).toEqual({ ok: true });
  });
});

describe("fin de validité : fin de journée, heure de Québec (rapport 02 B17)", () => {
  // dateValidite est stockée à minuit UTC du jour choisi.
  const hiver = new Date("2026-12-20T00:00:00Z");
  const ete = new Date("2026-07-20T00:00:00Z");
  it("minuit suivant à Québec (hiver : UTC−5, été : UTC−4)", () => {
    expect(finDeValidite(hiver).toISOString()).toBe("2026-12-21T05:00:00.000Z");
    expect(finDeValidite(ete).toISOString()).toBe("2026-07-21T04:00:00.000Z");
  });
  it("signable à 23 h 59 le dernier jour, plus à minuit", () => {
    expect(etatSignable(q({ dateValidite: hiver }), valide, new Date("2026-12-21T04:59:00Z"))).toEqual({ ok: true });
    expect(etatSignable(q({ dateValidite: hiver }), valide, new Date("2026-12-21T05:00:00Z"))).toEqual({ ok: false, raison: "EXPIREE" });
  });
  it("à 20 h le dernier jour (ancienne coupure) : encore signable", () => {
    expect(etatSignable(q({ dateValidite: hiver }), valide, new Date("2026-12-21T01:00:00Z"))).toEqual({ ok: true });
  });
});

describe("messages et codes", () => {
  it("fermée / expirée → 410 ; autres → 409 ; aucun texte vide", () => {
    expect(codeNonSignable("FERMEE")).toBe(410);
    expect(codeNonSignable("EXPIREE")).toBe(410);
    expect(codeNonSignable("BROUILLON")).toBe(409);
    expect(codeNonSignable("CONTRAT_A_FAIRE")).toBe(409);
    for (const r of ["SIGNEE", "BROUILLON", "FERMEE", "EXPIREE", "CONTRAT_A_FAIRE", "CONTRAT_A_REVALIDER"] as const) {
      expect(messageNonSignable(r).length).toBeGreaterThan(10);
    }
  });
});
