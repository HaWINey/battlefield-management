/**
 * Audit 2e organisation (E1, E7, ISO-OBJ-PARENT-23 / 25) : Gantt — la personne assignée doit être membre actif de
 * l'organisation, la tâche parente du même projet, la ressource affectée de l'organisation. Le client simulé ne
 * « voit » que les ids de son organisation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ressources: new Set<string>(),
  taches: new Map<string, string>(), // id → projectId
  membres: new Set<string>(),
  taskCreate: vi.fn(async () => ({ id: "tache_nouvelle" })),
  assignCreate: vi.fn(async () => ({ id: "affectation_nouvelle" })),
}));

const db = {
  resource: { findFirst: async (a: { where: { id: string } }) => (h.ressources.has(a.where.id) ? { id: a.where.id } : null) },
  membership: { findFirst: async (a: { where: { userId: string; organizationId: string } }) => (h.membres.has(a.where.userId) && a.where.organizationId === "org_b" ? { userId: a.where.userId } : null) },
  scheduleTask: {
    findFirst: async (a: { where: { id?: string; projectId: string } }) => {
      if (!a.where.id) return null; // « dernière tâche du projet » : aucune
      return h.taches.get(a.where.id) === a.where.projectId ? { id: a.where.id } : null;
    },
    findUnique: async () => ({ projectId: "projet_b" }),
    create: h.taskCreate,
  },
  taskAssignment: { create: h.assignCreate },
};

vi.mock("@/server/action", () => ({
  action: (_o: unknown, fabrique: () => (...a: unknown[]) => unknown) => (...a: unknown[]) => fabrique()({ id: "u_b", name: "B", role: "ADMIN" }, ...a),
}));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db, orgId: "org_b" }) }));
vi.mock("@/lib/securite/acces-projet", () => ({ exigerProjetVisible: vi.fn(), exigerTacheVisible: vi.fn(), exigerDependanceVisible: vi.fn(), exigerAffectationVisible: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { assignResource, createTask } from "./schedule";

const fd = (v: Record<string, string>) => {
  const f = new FormData();
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return f;
};
const tache = (autre: Record<string, string> = {}) => fd({ projectId: "projet_b", nom: "Tâche", dateDebut: "2027-02-01", dureeJours: "1", ...autre });

beforeEach(() => {
  h.ressources = new Set(["ressource_b"]);
  h.taches = new Map([["tache_b", "projet_b"], ["tache_a", "projet_a"]]);
  h.membres = new Set(["u_b", "terrain_b"]);
  h.taskCreate.mockClear();
  h.assignCreate.mockClear();
});

describe("createTask", () => {
  it("personne assignée d'une autre organisation : refusée, rien n'est écrit", async () => {
    expect(await createTask(tache({ assignedToUserId: "proprietaire_a" }))).toEqual({ ok: false, error: "Personne assignée introuvable." });
    expect(h.taskCreate).not.toHaveBeenCalled();
  });
  it("tâche parente d'un autre projet (ou d'ailleurs) : refusée", async () => {
    expect(await createTask(tache({ parentTaskId: "tache_a" }))).toEqual({ ok: false, error: "Tâche parente introuvable." });
    expect(h.taskCreate).not.toHaveBeenCalled();
  });
  it("assignée et parente de son organisation : créée comme avant", async () => {
    expect(await createTask(tache({ assignedToUserId: "terrain_b", parentTaskId: "tache_b" }))).toEqual({ ok: true, id: "tache_nouvelle" });
    expect(h.taskCreate).toHaveBeenCalledTimes(1);
  });
});

describe("assignResource", () => {
  it("ressource d'une autre organisation : « Ressource introuvable. »", async () => {
    expect(await assignResource("tache_b", "ressource_a")).toEqual({ ok: false, error: "Ressource introuvable." });
    expect(h.assignCreate).not.toHaveBeenCalled();
  });
  it("ressource de son organisation : affectée", async () => {
    expect(await assignResource("tache_b", "ressource_b")).toEqual({ ok: true, id: "affectation_nouvelle" });
  });
});
