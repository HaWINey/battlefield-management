import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

const h = vi.hoisted(() => ({ requetes: [] as { org: string; sql: Prisma.Sql }[] }));
vi.mock("@/lib/prisma", () => ({
  prisma: {},
  sqlOrg: (org: string) => ({
    $queryRaw: async (sql: Prisma.Sql) => {
      h.requetes.push({ org, sql });
      return [];
    },
  }),
}));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_a" }));

import { chercherPartout, portee } from "./globale";

const tables = () => h.requetes.map((r) => r.sql.sql.match(/FROM "([A-Za-z]+)" [a-z]\s/)?.[1]).sort();

beforeEach(() => {
  h.requetes = [];
});

describe("portée par rôle", () => {
  it("bureau : tout, sans filtre de projet", () => {
    for (const role of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) expect(portee({ id: "u", role })).toEqual({ bureau: true, factures: true, projets: true, responsableId: undefined });
  });
  it("chargé de projet : ses projets seulement, rien d'autre", () => {
    expect(portee({ id: "cp1", role: "CHARGE_PROJET" })).toEqual({ bureau: false, factures: false, projets: true, responsableId: "cp1" });
  });
  it("comptable : projets (lecture) et factures", () => {
    expect(portee({ id: "c", role: "COMPTABLE" })).toEqual({ bureau: false, factures: true, projets: true, responsableId: undefined });
  });
  it("terrain, vendeur, sous-traitant : rien", () => {
    for (const role of ["FIELD", "VENDEUR_PAP", "SOUS_TRAITANT"] as const) expect(portee({ id: "u", role })).toEqual({ bureau: false, factures: false, projets: false, responsableId: undefined });
  });
});

describe("chercherPartout", () => {
  it("moins de 2 caractères : aucune requête", async () => {
    expect(await chercherPartout({ id: "u", role: "ADMIN" }, "a")).toEqual([]);
    expect(h.requetes).toHaveLength(0);
  });
  it("bureau : les 9 types, tous dans l'entreprise active", async () => {
    await chercherPartout({ id: "u", role: "ADMIN" }, "levesque");
    expect(tables()).toEqual(["Client", "Invoice", "Lead", "Project", "Quote", "Referrer", "Resource", "SousTraitant", "Vendor"]);
    for (const r of h.requetes) {
      expect(r.org).toBe("org_a");
      expect(r.sql.text).toMatch(/"organizationId" = \$\d+/);
      expect(r.sql.values).toContain("org_a");
    }
  });
  it("chargé de projet : seulement les projets, filtrés sur lui", async () => {
    await chercherPartout({ id: "cp1", role: "CHARGE_PROJET" }, "chalet");
    expect(tables()).toEqual(["Project"]);
    expect(h.requetes[0].sql.text).toMatch(/"responsableId" = \$\d+/);
    expect(h.requetes[0].sql.values).toContain("cp1");
  });
  it("le texte tapé n'entre jamais dans le SQL : seulement en paramètres liés", async () => {
    const piege = "x'); DROP TABLE \"Lead\"; --";
    await chercherPartout({ id: "u", role: "SUPERADMIN" }, piege);
    expect(h.requetes.length).toBe(9);
    for (const r of h.requetes) {
      expect(r.sql.sql).not.toContain("DROP");
      expect(r.sql.values.some((v) => typeof v === "string" && v.includes("drop"))).toBe(true);
    }
  });
  it("téléphone : les chiffres sont cherchés dans les téléphones (leads, clients…)", async () => {
    await chercherPartout({ id: "u", role: "OFFICE" }, "418 555-1234");
    const lead = h.requetes.find((r) => r.sql.sql.includes('FROM "Lead" l'))!;
    expect(lead.sql.values).toContain("%4185551234%");
    expect(lead.sql.sql).toContain("t.chiffres LIKE");
  });
});
