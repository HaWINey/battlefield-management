/**
 * L10-03 — variante légère de getDashboardData (page /dashboard) : saute le fil d'activité, le résultat des 12 mois et
 * les compteurs des KPI ; rend les MÊMES actions, alertes, tâches, projets en cours et heures de la semaine que la
 * version complète (outil MCP). Base simulée : chaque lecture est notée.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ appels: [] as string[], sql: vi.fn() }));

const maintenant = new Date();
const hier = new Date(maintenant.getTime() - 86_400_000);
const demain = new Date(maintenant.getTime() + 86_400_000);
const DONNEES: Record<string, unknown> = {
  "lead.findMany": [
    { id: "l1", title: "Cuisine A", stage: "RDV_BOOKE", valeurEstimee: 10000, rdvAt: hier, activities: [], quotes: [] },
    { id: "l2", title: "Sdb B", stage: "CONTACTE", valeurEstimee: null, rdvAt: demain, activities: [{ createdAt: maintenant }], quotes: [] },
  ],
  "scheduleTask.findMany": [{ nom: "Coffrage", projectId: "p1", dateFin: hier, project: { name: "Projet 1" } }],
  "project.findMany": [],
  "todo.findMany": [],
  "timeClockEntry.findMany": [{ resourceId: "r1", heuresTravaillees: 8, resource: { nom: "Jo", coutHoraire: 40 } }],
  "client.findMany": [{ id: "c1", name: "Client C", rdvAt: demain }],
};

function faux(): unknown {
  return new Proxy({}, {
    get: (_c, modele: string) => new Proxy({}, {
      get: (_m, op: string) => async () => {
        const cle = `${modele}.${op}`;
        h.appels.push(cle);
        if (cle in DONNEES) return DONNEES[cle];
        if (op === "count") return 3;
        return [];
      },
    }),
  });
}

vi.mock("@/lib/prisma", () => ({ prisma: {}, sqlOrg: () => ({ $queryRaw: (...a: unknown[]) => { h.sql(...a); return Promise.resolve([{ mois: "2026-01", revenu: 5, depenses: 2 }]); } }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org1", prismaPourOrg: () => faux() }));
vi.mock("@/lib/a-faire-retraits", () => ({ lireRetraits: async () => ({}) }));

import { getDashboardData } from "./dashboard";

beforeEach(() => {
  h.appels.length = 0;
  h.sql.mockClear();
});

describe("getDashboardData — variante légère", () => {
  it("saute le fil d'activité, l'agrégat 12 mois et les compteurs des KPI", async () => {
    await getDashboardData("u1", "ADMIN", { leger: true });
    expect(h.sql).not.toHaveBeenCalled();
    expect(h.appels).not.toContain("activity.findMany");
    expect(h.appels.filter((a) => a.endsWith(".count"))).toEqual([]);
  });

  it("mêmes actions, alertes, tâches, projets et heures que la version complète", async () => {
    const complet = await getDashboardData("u1", "ADMIN");
    expect(h.sql).toHaveBeenCalledTimes(1);
    expect(h.appels).toContain("activity.findMany");
    const leger = await getDashboardData("u1", "ADMIN", { leger: true });
    for (const k of ["actions", "alerts", "myTodos", "projetsEnCoursList", "weeklyLabor", "weeklyLaborTotal"] as const) {
      expect(leger[k], k).toEqual(complet[k]);
    }
    expect(leger.actions.length).toBeGreaterThan(0);
    expect(leger.kpis.leadsActifs).toBe(complet.kpis.leadsActifs);
    expect(leger.revenue.pipelineValue).toBe(complet.revenue.pipelineValue);
    expect(leger.recent).toEqual([]);
  });
});
