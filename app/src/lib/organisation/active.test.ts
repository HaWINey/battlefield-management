import { beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AccesOrganisationRefuse, choisirOrganisation, organisationDuJeton, selecteurVisible } from "./active";

/**
 * Étape 7 T7.9 (R5) — organisation active : choix à la connexion, jetons d'avant T7.9, refus sans
 * Membership actif, sélecteur caché avec un seul Membership.
 */
const h = vi.hoisted(() => ({
  headers: vi.fn((): object => {
    throw new Error("hors requête");
  }),
  session: null as null | { user: { id: string; orgId?: string } },
  membership: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: h.headers, cookies: () => ({ get: () => undefined }) }));
vi.mock("@/auth", () => ({ auth: async () => h.session }));
vi.mock("@/lib/prisma", () => ({ prisma: { membership: { findUnique: h.membership }, organization: { findUnique: async () => ({ statut: "ACTIVE" }) } }, horsOrganisation: (fn: () => Promise<unknown>) => fn() }));
vi.mock("@/lib/actions/organisation", () => ({ changerOrganisation: vi.fn() }));

const OP = "org_principale";
const m = (organizationId: string, actif = true, role = "ADMIN") => ({ organizationId, role, actif });

describe("T7.9 — choix de l'organisation active à la connexion", () => {
  it("dernier choix (préférence) s'il est encore un Membership actif", () => {
    expect(choisirOrganisation([m(OP), m("org_b")], "org_b", OP)?.organizationId).toBe("org_b");
  });
  it("préférence inconnue ou inactive → organisation opératrice si membre", () => {
    expect(choisirOrganisation([m("org_b"), m(OP)], "org_x", OP)?.organizationId).toBe(OP);
    expect(choisirOrganisation([m("org_b", false), m(OP)], "org_b", OP)?.organizationId).toBe(OP);
  });
  it("non membre de l'opératrice → 1er Membership actif", () => {
    expect(choisirOrganisation([m("org_c", false), m("org_b"), m("org_d")], null, OP)?.organizationId).toBe("org_b");
  });
  it("aucun Membership actif → null (connexion refusée)", () => {
    expect(choisirOrganisation([], null, OP)).toBeNull();
    expect(choisirOrganisation([m(OP, false)], OP, OP)).toBeNull();
  });
  it("Exemple (un seul Membership, rôle = User.role) → org_principale avec son rôle", () => {
    expect(choisirOrganisation([m(OP, true, "SUPERADMIN")], null, OP)).toEqual(m(OP, true, "SUPERADMIN"));
  });
  it("jeton d'avant T7.9 (sans orgId) → organisation opératrice", () => {
    expect(organisationDuJeton(undefined, OP)).toBe(OP);
    expect(organisationDuJeton("", OP)).toBe(OP);
    expect(organisationDuJeton("org_b", OP)).toBe("org_b");
  });
});

describe("T7.9 — getOrgId() et la session", () => {
  beforeEach(async () => {
    h.membership.mockReset();
    h.session = null;
    h.headers.mockImplementation(() => {
      throw new Error("hors requête");
    });
    (await import("./session")).viderCacheAppartenance();
  });

  it("hors requête (job, script, test) → organisation opératrice, sans lire la base", async () => {
    const { getOrgId } = await import("./contexte");
    expect(await getOrgId()).toBe(OP);
    expect(h.membership).not.toHaveBeenCalled();
  });

  it("requête sans session (webhook, MCP par jeton) → organisation opératrice", async () => {
    h.headers.mockImplementation(() => ({}));
    const { getOrgId } = await import("./contexte");
    expect(await getOrgId()).toBe(OP);
  });

  it("session avec orgId et Membership actif → cette organisation (une seule vérification par requête)", async () => {
    const req = {};
    h.headers.mockImplementation(() => req);
    h.session = { user: { id: "u1", orgId: "org_b" } };
    h.membership.mockResolvedValue({ actif: true, user: { active: true } });
    const { getOrgId } = await import("./contexte");
    expect(await getOrgId()).toBe("org_b");
    expect(await getOrgId()).toBe("org_b");
    expect(h.membership).toHaveBeenCalledTimes(1);
  });

  it("session d'avant T7.9 (sans orgId) → opératrice, Membership vérifié", async () => {
    h.headers.mockImplementation(() => ({}));
    h.session = { user: { id: "u1" } };
    h.membership.mockResolvedValue({ actif: true, user: { active: true } });
    const { getOrgId } = await import("./contexte");
    expect(await getOrgId()).toBe(OP);
    expect(h.membership.mock.calls[0][0]).toEqual(expect.objectContaining({ where: { userId_organizationId: { userId: "u1", organizationId: OP } } }));
  });

  it("sans Membership actif dans l'organisation de la session → AccesOrganisationRefuse", async () => {
    const { getOrgId } = await import("./contexte");
    h.session = { user: { id: "u2", orgId: "org_b" } };
    h.headers.mockImplementation(() => ({}));
    h.membership.mockResolvedValue(null);
    await expect(getOrgId()).rejects.toBeInstanceOf(AccesOrganisationRefuse);
    h.headers.mockImplementation(() => ({}));
    h.session = { user: { id: "u3", orgId: "org_c" } };
    h.membership.mockResolvedValue({ actif: false, user: { active: true } });
    await expect(getOrgId()).rejects.toBeInstanceOf(AccesOrganisationRefuse);
    h.headers.mockImplementation(() => ({}));
    h.session = { user: { id: "u4", orgId: "org_c" } };
    h.membership.mockResolvedValue({ actif: true, user: { active: false } });
    await expect(getOrgId()).rejects.toBeInstanceOf(AccesOrganisationRefuse);
  });
});

describe("T7.9 — sélecteur d'organisation", () => {
  it("caché avec 0 ou 1 Membership, visible à partir de 2", () => {
    expect(selecteurVisible(undefined)).toBe(false);
    expect(selecteurVisible([{ id: OP, nom: "Exemple" }])).toBe(false);
    expect(selecteurVisible([{ id: OP, nom: "Exemple" }, { id: "b", nom: "B" }])).toBe(true);
  });
  it("composant : rien rendu pour un seul Membership ; une liste pour deux", async () => {
    // Le JSX du composant est compilé en React.createElement par vitest (tsconfig : jsx preserve).
    (globalThis as { React?: unknown }).React = React;
    const { SelecteurOrganisation } = await import("@/components/organisation/selecteur");
    expect(renderToStaticMarkup(createElement(SelecteurOrganisation, { organisations: [{ id: OP, nom: "Exemple" }], active: OP }))).toBe("");
    expect(renderToStaticMarkup(createElement(SelecteurOrganisation, { organisations: undefined }))).toBe("");
    const html = renderToStaticMarkup(createElement(SelecteurOrganisation, { organisations: [{ id: OP, nom: "Exemple" }, { id: "b", nom: "Entreprise B" }], active: OP }));
    expect(html).toContain("<select");
    expect(html).toContain("Entreprise B");
  });
});
