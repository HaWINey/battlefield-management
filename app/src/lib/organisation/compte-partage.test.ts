import { describe, expect, it } from "vitest";
import { estComptePartage, estInvitationEnAttente, messageComptePartage, peutModifierCompteGlobal, type AppartenanceCompte } from "./compte-partage";

/** Audit « 2e organisation » C1/C2 — règles pures du compte global partagé (décision du propriétaire 2026-12-19). */
const a = (organizationId: string, actif = true, invitationEnAttente = false): AppartenanceCompte => ({ organizationId, actif, invitationEnAttente });

describe("compte partagé ?", () => {
  it("compte qui n'appartient qu'à sa compagnie (employés de Exemple) : non partagé", () => {
    expect(estComptePartage({ platformRole: null, appartenances: [a("org_principale")] }, "org_principale")).toBe(false);
    expect(estComptePartage({ platformRole: null, appartenances: [] }, "org_principale")).toBe(false);
  });
  it("membre actif d'une autre compagnie : partagé", () => {
    expect(estComptePartage({ platformRole: null, appartenances: [a("org_a"), a("org_b")] }, "org_b")).toBe(true);
  });
  it("ANCIEN membre d'une autre compagnie (appartenance inactive, pas une invitation en attente) : partagé", () => {
    expect(estComptePartage({ platformRole: null, appartenances: [a("org_a", false), a("org_b")] }, "org_b")).toBe(true);
  });
  it("invitation jamais acceptée ailleurs : ne rend pas le compte partagé (Exemple garde la gestion de son employé)", () => {
    expect(estComptePartage({ platformRole: null, appartenances: [a("org_principale"), a("org_pirate", false, true)] }, "org_principale")).toBe(false);
  });
  it("compte de la plateforme : toujours partagé", () => {
    expect(estComptePartage({ platformRole: "SUPER_ADMIN", appartenances: [] }, "org_b")).toBe(true);
    expect(estComptePartage({ platformRole: "SUPER_ADMIN", appartenances: [a("org_b")] }, "org_b")).toBe(true);
  });
  it("son appartenance à l'entreprise elle-même (active ou non) ne compte jamais", () => {
    expect(estComptePartage({ platformRole: null, appartenances: [a("org_b", false)] }, "org_b")).toBe(false);
  });
});

describe("invitation en attente ?", () => {
  const t = new Date("2026-12-19T12:00:00Z");
  it("inactive + jetons tous inutilisés = invitation en attente (même expirée)", () => {
    expect(estInvitationEnAttente({ actif: false }, [{ utiliseLe: null }])).toBe(true);
    expect(estInvitationEnAttente({ actif: false }, [{ utiliseLe: null }, { utiliseLe: null }])).toBe(true);
  });
  it("jeton utilisé (invitation acceptée puis accès retiré) = ancien membre", () => {
    expect(estInvitationEnAttente({ actif: false }, [{ utiliseLe: t }, { utiliseLe: null }])).toBe(false);
  });
  it("aucun jeton (membre créé directement puis désactivé) = ancien membre", () => {
    expect(estInvitationEnAttente({ actif: false }, [])).toBe(false);
  });
  it("appartenance active : jamais une invitation en attente", () => {
    expect(estInvitationEnAttente({ actif: true }, [{ utiliseLe: null }])).toBe(false);
  });
});

describe("qui peut modifier le compte global", () => {
  const admin = { id: "admin_b" };
  it("administrateur de l'entreprise : compte non partagé oui, compte partagé non", () => {
    expect(peutModifierCompteGlobal(admin, { id: "u1", partage: false })).toBe(true);
    expect(peutModifierCompteGlobal(admin, { id: "u1", partage: true })).toBe(false);
  });
  it("le titulaire lui-même : toujours", () => {
    expect(peutModifierCompteGlobal({ id: "u1" }, { id: "u1", partage: true })).toBe(true);
  });
  it("la plateforme : toujours", () => {
    expect(peutModifierCompteGlobal({ id: "plateforme", plateforme: true }, { id: "u1", partage: true })).toBe(true);
  });
  it("message clair pour le mot de passe", () => {
    expect(messageComptePartage("motDePasse")).toBe("Ce compte est partagé avec une autre entreprise : la personne change elle-même son mot de passe.");
    expect(messageComptePartage("nom")).toMatch(/partagé avec une autre entreprise.*son nom/);
  });
});
