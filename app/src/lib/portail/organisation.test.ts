/**
 * Portail : l'organisation est celle du COMPTE connecté (fiche du sous-traitant), jamais l'opératrice par repli
 * (audit 2e organisation, constat M3). Pages, actions, journal et alertes tournent dans cette organisation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  orgDesFiches: {} as Record<string, string>,
  users: {} as Record<string, { role: string; sousTraitantId: string | null }>,
  compte: { id: "u-st", nom: "Sous-traitant B", courriel: "st@b.test", actif: true, sous_traitant_id: "st-b" as string | null },
  etat: null as unknown,
  audits: [] as { org: string; entityId: string }[],
  alertes: [] as { org: string; texte: string }[],
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (u: string) => {
    throw new Error(`NEXT_REDIRECT ${u}`);
  },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: async (a: { where: { id: string } }) => h.users[a.where.id] ?? null } },
  prismaPlateforme: {},
}));
vi.mock("@/lib/organisation/ligne", () => ({
  orgDeLigne: async (table: string, _c: string, v: string) => (table === "SousTraitant" ? h.orgDesFiches[v] ?? null : null),
}));
vi.mock("./garde", () => ({
  exigerPortail: async () => h.compte,
  etatPortail: async () => h.etat,
}));
vi.mock("@/lib/audit", () => ({
  recordAudit: async (a: { entityId: string }) => {
    const { getOrgId } = await import("@/lib/organisation/contexte");
    h.audits.push({ org: await getOrgId(), entityId: a.entityId });
  },
}));
vi.mock("@/lib/notify-admin", () => ({
  texterAdminSeulement: async (texte: string) => {
    const { getOrgId } = await import("@/lib/organisation/contexte");
    h.alertes.push({ org: await getOrgId(), texte });
  },
}));

import { getOrgId } from "@/lib/organisation/contexte";
import { dansPortail, etatPortailOrganisation, organisationDuCompte } from "./organisation";
import { tracerPortail } from "./trace";
import { alerterOperatrice } from "./alerte";

beforeEach(() => {
  h.orgDesFiches = { "st-b": "org-b", "st-rose": "org_principale" };
  h.users = { "u-st": { role: "SOUS_TRAITANT", sousTraitantId: "st-b" }, "u-crm": { role: "ADMIN", sousTraitantId: null } };
  h.compte = { id: "u-st", nom: "Sous-traitant B", courriel: "st@b.test", actif: true, sous_traitant_id: "st-b" };
  h.audits = [];
  h.alertes = [];
});

describe("portail — organisation du compte", () => {
  it("dansPortail exécute la page DANS l'organisation de la fiche du sous-traitant", async () => {
    const r = await dansPortail(async (compte, orgId) => ({ compte: compte.id, orgId, active: await getOrgId() }));
    expect(r).toEqual({ compte: "u-st", orgId: "org-b", active: "org-b" });
  });

  it("compte de Exemple : l'organisation de Exemple (comportement inchangé)", async () => {
    h.compte.sous_traitant_id = "st-rose";
    expect(await dansPortail(async (_c, orgId) => orgId)).toBe("org_principale");
  });

  it("fiche du sous-traitant inconnue → introuvable, jamais l'opératrice", async () => {
    h.compte.sous_traitant_id = "st-disparue";
    const fn = vi.fn();
    await expect(dansPortail(fn)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(fn).not.toHaveBeenCalled();
  });

  it("organisationDuCompte : par User.sousTraitantId ; pas un compte du portail → null", async () => {
    expect(await organisationDuCompte("u-st")).toBe("org-b");
    expect(await organisationDuCompte("u-crm")).toBeNull();
    expect(await organisationDuCompte("inconnu")).toBeNull();
  });

  it("gabarit : compte désactivé ou portail fermé → organisation tirée du compte (pour nommer SON entreprise)", async () => {
    h.etat = { etat: "inactif", uid: "u-st" };
    expect((await etatPortailOrganisation()).orgId).toBe("org-b");
    h.etat = { etat: "ferme", uid: "u-st" };
    expect((await etatPortailOrganisation()).orgId).toBe("org-b");
    h.etat = { etat: "ok", compte: h.compte };
    expect((await etatPortailOrganisation()).orgId).toBe("org-b");
    h.etat = { etat: "non-connecte" };
    expect((await etatPortailOrganisation()).orgId).toBeNull();
  });

  it("journal du portail : écrit dans l'organisation du sous-traitant, même hors de toute organisation posée", async () => {
    await tracerPortail(h.compte, "photo envoyée");
    expect(h.audits).toEqual([{ org: "org-b", entityId: "st-b" }]);
  });

  it("journal : compte sans fiche → rien d'écrit (jamais chez l'opératrice)", async () => {
    await tracerPortail({ ...h.compte, sous_traitant_id: null }, "x");
    expect(h.audits).toEqual([]);
  });

  it("alerte : envoyée dans l'organisation du sous-traitant (Exemple : l'admin ; autre : ses administrateurs)", async () => {
    await alerterOperatrice("org-b", "signalement");
    expect(h.alertes).toEqual([{ org: "org-b", texte: "Portail sous-traitants — signalement" }]);
  });
});
