/**
 * Registre de santé-sécurité (étape d), côté serveur, sans base (prismaOrg simulé) :
 * entrée signée non modifiable, notification sans aucun détail de blessure, accès refusé à un collègue.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  entrees: [] as Record<string, unknown>[],
  notes: [] as Record<string, unknown>[],
  textos: [] as string[],
  audits: [] as string[],
}));

vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => {
    const registreSst = {
      findUnique: async ({ where }: { where: { id: string } }) => h.entrees.find((e) => e.id === where.id) ?? null,
      aggregate: async () => ({ _max: { numero: h.entrees.length ? Math.max(...h.entrees.map((e) => e.numero as number)) : null } }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const e = { id: `e${h.entrees.length + 1}`, signedAt: null, ...data };
        h.entrees.push(e);
        return e;
      },
      updateMany: async ({ where, data }: { where: { id: string; signedAt: null }; data: Record<string, unknown> }) => {
        const e = h.entrees.find((x) => x.id === where.id && !x.signedAt);
        if (!e) return { count: 0 };
        Object.assign(e, data);
        return { count: 1 };
      },
      update: async () => {
        throw new Error("update direct interdit dans ce test");
      },
      delete: async () => {
        throw new Error("suppression interdite");
      },
    };
    const db = {
      registreSst,
      registreSstNote: { create: async ({ data }: { data: Record<string, unknown> }) => { const n = { id: `n${h.notes.length + 1}`, ...data }; h.notes.push(n); return n; } },
      project: { findUnique: async () => ({ id: "p1" }) },
      vehicleAccident: { findUnique: async () => ({ id: "a1" }) },
      resource: { findUnique: async () => ({ id: "r1" }) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ registreSst }),
    };
    return { orgId: "org_test", db };
  },
}));
vi.mock("@/lib/organisation/membres", () => ({ utilisateurDeLOrganisation: async (id: string) => ({ id }) }));
vi.mock("@/lib/audit", () => ({ recordAudit: async (a: { summary: string }) => { h.audits.push(a.summary); } }));
vi.mock("@/lib/flotte/reglages", () => ({ lireReglagesFlotte: async () => ({ suiviCnesst: [{ cle: "attestation", libelle: "Attestation" }] }) }));
vi.mock("@/lib/notify-admin", () => ({
  lienCrm: (c: string) => `https://exemple.test${c}`,
  texterAdmin: async (t: string) => { h.textos.push(t); },
}));

import { ajouterNote, creerEntree, modifierEntree, normaliserEntree, signerEntree, entreeLisible } from "./registre";

const travailleur = { id: "u1", name: "Jean Terrain", email: "jean@test", role: "FIELD" as const };
const collegue = { id: "u2", name: "Paul", email: "paul@test", role: "FIELD" as const };
const PNG = "data:image/png;base64,iVBORw0KGgo=";

function donnees(extra: Record<string, unknown> = {}) {
  const n = normaliserEntree({ type: "ACCIDENT", date: "2026-12-10", description: "Coupure en coupant du gypse", blessure: "Coupure profonde à la main gauche", premiersSecours: "Pansement compressif", ...extra }, travailleur);
  if (!n.ok) throw new Error(n.error);
  return n.data;
}

beforeEach(() => {
  h.entrees.length = 0;
  h.notes.length = 0;
  h.textos.length = 0;
  h.audits.length = 0;
});

describe("entrée signée non modifiable", () => {
  it("modification avant signature : permise ; après signature : refusée, la correction passe par une note", async () => {
    const { id } = await creerEntree(travailleur, donnees());
    await modifierEntree(travailleur, id, donnees({ lieu: "Sous-sol" }));
    expect(h.entrees[0].lieu).toBe("Sous-sol");

    await signerEntree(travailleur, id, "Jean Terrain", PNG, "1.2.3.4");
    expect(h.entrees[0].signedAt).toBeInstanceOf(Date);
    expect(h.entrees[0].signedIp).toBe("1.2.3.4");

    await expect(modifierEntree(travailleur, id, donnees({ lieu: "Garage" }))).rejects.toThrow(/signée/);
    expect(h.entrees[0].lieu).toBe("Sous-sol");
    await expect(signerEntree(travailleur, id, "Jean Terrain", PNG, null)).rejects.toThrow(/déjà signée/);

    await ajouterNote(travailleur, id, "Le lieu exact était le garage.");
    expect(h.notes).toHaveLength(1);
  });
  it("numéros séquentiels par organisation", async () => {
    const a = await creerEntree(travailleur, donnees());
    const b = await creerEntree(travailleur, donnees());
    expect([a.numero, b.numero]).toEqual([1, 2]);
  });
});

describe("notifications sans détail de blessure", () => {
  it("texte fixe aux responsables, ni blessure, ni description, ni nom, ni premiers secours", async () => {
    await creerEntree(travailleur, donnees());
    expect(h.textos.length).toBeGreaterThan(0);
    for (const t of h.textos) {
      expect(t).toContain("Un événement de santé-sécurité a été inscrit, ouvre Battlefield");
      expect(t).not.toMatch(/coupure|main|gypse|pansement|Jean|Terrain/i);
    }
  });
  it("accident grave : alerte urgente supplémentaire, toujours sans détail", async () => {
    const r = await creerEntree(travailleur, donnees({ casGraves: ["MEMBRE"] }));
    expect(r.grave).toBe(true);
    expect(h.textos.some((t) => t.startsWith("URGENT"))).toBe(true);
    for (const t of h.textos) expect(t).not.toMatch(/coupure|main|membre|Jean/i);
  });
  it("les résumés d'audit ne contiennent aucune donnée de santé", async () => {
    await creerEntree(travailleur, donnees());
    for (const s of h.audits) expect(s).not.toMatch(/coupure|main|gypse|pansement/i);
  });
});

describe("accès", () => {
  it("un collègue ne lit ni ne modifie l'entrée d'un autre", async () => {
    const { id } = await creerEntree(travailleur, donnees());
    expect(await entreeLisible(collegue, id)).toBeNull();
    await expect(modifierEntree(collegue, id, donnees())).rejects.toThrow(/introuvable/);
    await expect(ajouterNote(collegue, id, "x")).rejects.toThrow(/introuvable/);
  });
});
