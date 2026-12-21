/**
 * Audit 2e organisation (M1) : createTodo et createReminder vérifient chaque lien reçu (client, lead, projet, tâche,
 * soumission) dans l'organisation courante AVANT d'écrire. Le client simulé ne « voit » que les ids de son organisation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  visibles: new Set<string>(),
  todoCreate: vi.fn(async (a: { data: Record<string, unknown> }) => ({ id: "t_nouveau", titre: a.data.titre, clientId: a.data.clientId ?? null, leadId: a.data.leadId ?? null, projectId: a.data.projectId ?? null })),
  reminderCreate: vi.fn(async () => ({ id: "r_nouveau" })),
}));

const lecture = { findFirst: async (a: { where: { id: string } }) => (h.visibles.has(a.where.id) ? { id: a.where.id } : null) };
const db = {
  client: lecture,
  lead: lecture,
  project: lecture,
  todo: { ...lecture, create: h.todoCreate, findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  quote: lecture,
  reminder: { create: h.reminderCreate },
};

vi.mock("@/server/action", () => ({
  action: (_o: unknown, fabrique: () => (...a: unknown[]) => unknown) => (...a: unknown[]) => fabrique()({ id: "u_b", name: "B", role: "ADMIN" }, ...a),
}));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db, orgId: "org_b" }) }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => "org_b" }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { count: async (a: { where: { id: { in: string[] } } }) => a.where.id.in.length } } }));
vi.mock("@/lib/securite/acces-projet", () => ({ exigerProjetVisible: vi.fn(), exigerTodoVisible: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createReminder, createTodo } from "./actions";

const fd = (v: Record<string, string>) => {
  const f = new FormData();
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return f;
};

beforeEach(() => {
  h.visibles = new Set(["client_b", "lead_b", "projet_b"]);
  h.todoCreate.mockClear();
  h.reminderCreate.mockClear();
});

describe("createTodo : liens vérifiés dans l'organisation", () => {
  it("client d'une autre organisation : « Client introuvable. », rien n'est écrit", async () => {
    const r = await createTodo(fd({ titre: "À faire", clientId: "client_a" }));
    expect(r).toEqual({ ok: false, error: "Client introuvable." });
    expect(h.todoCreate).not.toHaveBeenCalled();
  });

  it("lead et projet étrangers : refusés", async () => {
    expect(await createTodo(fd({ titre: "À faire", leadId: "lead_operatrice" }))).toEqual({ ok: false, error: "Lead introuvable." });
    expect(await createTodo(fd({ titre: "À faire", projectId: "projet_a" }))).toEqual({ ok: false, error: "Projet introuvable." });
    expect(h.todoCreate).not.toHaveBeenCalled();
  });

  it("liens de sa propre organisation : la tâche est créée comme avant", async () => {
    const r = await createTodo(fd({ titre: "À faire", clientId: "client_b", leadId: "lead_b", projectId: "projet_b" }));
    expect(r).toEqual({ ok: true, id: "t_nouveau" });
    expect(h.todoCreate).toHaveBeenCalledTimes(1);
  });
});

describe("createReminder : liens vérifiés dans l'organisation", () => {
  it("projet étranger : « Projet introuvable. », rien n'est écrit", async () => {
    const r = await createReminder(fd({ rappelAt: "2027-01-10T10:00", projectId: "projet_a" }));
    expect(r).toEqual({ ok: false, error: "Projet introuvable." });
    expect(h.reminderCreate).not.toHaveBeenCalled();
  });

  it("projet de son organisation : rappel créé", async () => {
    const r = await createReminder(fd({ rappelAt: "2027-01-10T10:00", projectId: "projet_b" }));
    expect(r).toEqual({ ok: true, id: "r_nouveau" });
  });
});
