import { describe, expect, it } from "vitest";
import { classer, filtreASigner } from "./a-signer";

const J = (j: number) => new Date(Date.UTC(2026, 11, j, 15));
const maintenant = J(10);

describe("soumission → signature : motif", () => {
  it("ouverte 2 fois et revue cette semaine → à appeler (même si vieille)", () => {
    expect(classer({ envoyeeLe: J(1), vues: 2, derniereVue: J(9) }, maintenant)).toBe("CHAUDE");
    expect(classer({ envoyeeLe: new Date(Date.UTC(2026, 10, 24)), vues: 5, derniereVue: J(8) }, maintenant)).toBe("CHAUDE");
  });
  it("une seule ouverture ou revue il y a longtemps → pas chaude", () => {
    expect(classer({ envoyeeLe: J(5), vues: 1, derniereVue: J(9) }, maintenant)).toBeNull();
    expect(classer({ envoyeeLe: J(1), vues: 3, derniereVue: new Date(Date.UTC(2026, 10, 30)) }, maintenant)).toBeNull();
  });
  it("jamais ouverte après 3 jours → vérifier la réception (seulement depuis le début du compte)", () => {
    expect(classer({ envoyeeLe: J(6), vues: 0, derniereVue: null }, maintenant)).toBe("PAS_OUVERTE");
    expect(classer({ envoyeeLe: J(8), vues: 0, derniereVue: null }, maintenant)).toBeNull();
  });
  it("14 jours sans décision → décision à obtenir", () => {
    expect(classer({ envoyeeLe: new Date(Date.UTC(2026, 10, 20)), vues: 0, derniereVue: null }, maintenant)).toBe("DECISION");
    expect(classer({ envoyeeLe: new Date(Date.UTC(2026, 10, 1)), vues: 0, derniereVue: null }, maintenant)).toBe("DECISION");
  });
});

describe("soumissions à signer : filtre (L2A-31)", () => {
  const f = filtreASigner();
  it("envoyées non signées, aussi celles d'un client sans lead et celles déjà rattachées à un projet", () => {
    expect(f.status).toBe("ENVOYE");
    expect(f.signedAt).toBeNull();
    expect(f.OR).toContainEqual({ leadId: null, clientId: { not: null } });
    expect("projectId" in f).toBe(false);
  });
  it("avec lead : seulement un lead encore en jeu (pas archivé, pas désabonné, pas perdu ni gagné)", () => {
    const avecLead = f.OR.find((x) => "lead" in x) as { lead: { archivedAt: null; optOut: boolean; stage: { notIn: string[] } } };
    expect(avecLead.lead.archivedAt).toBeNull();
    expect(avecLead.lead.optOut).toBe(false);
    expect(avecLead.lead.stage.notIn).toEqual(expect.arrayContaining(["PERDU", "GAGNE"]));
  });
});
