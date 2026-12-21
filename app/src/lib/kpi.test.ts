/**
 * L2B-19 : marge d'Analytique hors taxes, factures annulées exclues, M.O. du mois au coût de chaque employé.
 * Faux client Prisma : chaque modèle répond une valeur vide, sauf les réponses posées par le test.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Args = { where?: { statut?: { notIn?: string[]; not?: string } } } & Record<string, unknown>;

const h = vi.hoisted(() => ({
  appels: [] as { modele: string; methode: string; args: unknown }[],
  reponses: {} as Record<string, (args: never) => unknown>,
}));

function fauxDb(): unknown {
  return new Proxy({}, {
    get: (_c, modele) => {
      if (typeof modele !== "string" || modele === "then") return undefined;
      return new Proxy({}, {
        get: (_m, methode) => {
          if (typeof methode !== "string" || methode === "then") return undefined;
          return async (args: unknown) => {
            h.appels.push({ modele, methode, args });
            const f = h.reponses[`${modele}.${methode}`];
            if (f) return f(args as never);
            if (methode === "count") return 0;
            if (methode === "aggregate") return { _sum: {} };
            return [];
          };
        },
      });
    },
  });
}

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: fauxDb() }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_test", prismaPourOrg: () => fauxDb() }));

import { coutMainOeuvre, getCompanyKpis } from "@/lib/kpi";

const FACTURES = [
  { statut: "ENVOYEE", sousTotal: 1000, total: 1149.75, payments: [] },
  { statut: "ANNULEE", sousTotal: 5000, total: 5748.75, payments: [] },
  { statut: "BROUILLON", sousTotal: 700, total: 804.83, payments: [] },
];
const retenues = (a: Args) => FACTURES.filter((f) => !(a.where?.statut?.notIn ?? []).includes(f.statut) && a.where?.statut?.not !== f.statut);

const POINTAGES = [
  { heuresTravaillees: 10, resourceId: "a", resource: { coutHoraire: 40 } },
  { heuresTravaillees: 5, resourceId: "b", resource: { coutHoraire: null } },
];

beforeEach(() => {
  h.appels.length = 0;
  h.reponses = {
    "invoice.aggregate": (a: Args) => ({
      _sum: {
        sousTotal: (a._sum as Record<string, boolean>).sousTotal ? retenues(a).reduce((s, f) => s + f.sousTotal, 0) : null,
        total: (a._sum as Record<string, boolean>).total ? retenues(a).reduce((s, f) => s + f.total, 0) : null,
      },
    }),
    "invoice.findMany": (a: Args) => retenues(a),
    "expense.aggregate": () => ({ _sum: { montant: 175 } }),
    "timeClockEntry.findMany": (a: Args) => ("approved" in ((a.select as object) ?? {}) ? [] : POINTAGES),
  };
});

describe("coutMainOeuvre", () => {
  it("coût de l'employé s'il est connu, 65 $/h sinon", () => {
    expect(coutMainOeuvre(POINTAGES)).toBe(10 * 40 + 5 * 65);
    expect(coutMainOeuvre([{ heuresTravaillees: 2, resource: { coutHoraire: 0 } }])).toBe(130);
  });
});

describe("getCompanyKpis — finance (L2B-19)", () => {
  it("facture annulée ignorée et marge sur le hors-taxes", async () => {
    const k = await getCompanyKpis();
    expect(k.finance.factureMois).toBe(1000);
    // (1000 HT − 175 dépenses − 725 M.O.) / 1000 = 10 %
    expect(k.finance.coutMoMois).toBe(725);
    expect(k.finance.margeBruteMoisPct).toBe(10);
    expect(k.finance.comptesClients).toBe(1149.75);
    const agg = h.appels.find((c) => c.modele === "invoice" && c.methode === "aggregate")!.args as Args;
    expect(agg.where?.statut?.notIn).toEqual(["BROUILLON", "ANNULEE"]);
  });
  it("heures et coût de la semaine au coût de chaque employé", async () => {
    const k = await getCompanyKpis();
    expect(k.equipe.heuresMois).toBe(15);
    expect(k.equipe.coutSemaine).toBe(725);
  });
});
