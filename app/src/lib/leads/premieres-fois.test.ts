import { beforeEach, describe, expect, it, vi } from "vitest";

// Base en mémoire : updateMany applique le where (id, organizationId, champ null) comme Postgres.
const h = vi.hoisted(() => {
  type Ligne = Record<string, unknown> & { id: string; organizationId: string };
  const tables: { lead: Ligne[]; quote: Ligne[] } = { lead: [], quote: [] };
  const updateMany = (t: keyof typeof tables) =>
    vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      let count = 0;
      for (const l of tables[t]) {
        if (Object.entries(where).every(([k, v]) => (v === null ? l[k] == null : l[k] === v))) {
          Object.assign(l, data);
          count++;
        }
      }
      return { count };
    });
  return { tables, db: { lead: { updateMany: updateMany("lead") }, quote: { updateMany: updateMany("quote") } } };
});
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: h.db, orgId: "org_principale" }) }));
vi.mock("@/lib/journal", () => ({ journal: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { auditEstUnEnvoi, noterPremierAppel, noterPremierContact, noterPremierEnvoi, premiereDate } from "./premieres-fois";

const T1 = new Date("2026-12-10T15:00:00Z");
const T2 = new Date("2026-12-12T15:00:00Z");

beforeEach(() => {
  h.tables.lead = [
    { id: "l1", organizationId: "org_principale", premierAppelLe: null, premierContactLe: null },
    { id: "l2", organizationId: "org_autre", premierAppelLe: null, premierContactLe: null },
  ];
  h.tables.quote = [{ id: "q1", organizationId: "org_principale", premierEnvoiLe: null }];
});

describe("premières fois (L4-01)", () => {
  it("pose la date la première fois, puis ne l'écrase jamais", async () => {
    expect(await noterPremierAppel("l1", T1)).toBe(true);
    expect(await noterPremierAppel("l1", T2)).toBe(false);
    expect(h.tables.lead[0].premierAppelLe).toEqual(T1);
  });

  it("premier contact : indépendant du premier appel", async () => {
    await noterPremierAppel("l1", T1);
    expect(await noterPremierContact("l1", T2)).toBe(true);
    expect(h.tables.lead[0]).toMatchObject({ premierAppelLe: T1, premierContactLe: T2 });
  });

  it("ignore un lead d'une autre organisation", async () => {
    expect(await noterPremierAppel("l2", T1)).toBe(false);
    expect(await noterPremierContact("l2", T1)).toBe(false);
    expect(h.tables.lead[1]).toMatchObject({ premierAppelLe: null, premierContactLe: null });
  });

  it("renvoi d'une soumission : date du premier envoi inchangée", async () => {
    expect(await noterPremierEnvoi("q1", T1)).toBe(true);
    expect(await noterPremierEnvoi("q1", T2)).toBe(false);
    expect(h.tables.quote[0].premierEnvoiLe).toEqual(T1);
  });

  it("au mieux : une erreur de base ne remonte pas", async () => {
    h.db.lead.updateMany.mockRejectedValueOnce(new Error("base en panne"));
    await expect(noterPremierAppel("l1", T1)).resolves.toBe(false);
  });
});

describe("rattrapage (L4-01)", () => {
  it("premiereDate : la plus ancienne, null si rien", () => {
    expect(premiereDate([T2, null, T1, undefined])).toEqual(T1);
    expect(premiereDate([null, undefined])).toBeNull();
  });
  it("auditEstUnEnvoi : envoi par courriel/texto ou statut passé à Envoyé", () => {
    expect(auditEstUnEnvoi("Soumission envoyée au client (courriel + texto)")).toBe(true);
    expect(auditEstUnEnvoi("Statut : Brouillon → Envoyé")).toBe(true);
    expect(auditEstUnEnvoi("Statut : Envoyé → Accepté")).toBe(false);
    expect(auditEstUnEnvoi("Notes internes du devis SOU-2026-0001 modifiées")).toBe(false);
  });
});
