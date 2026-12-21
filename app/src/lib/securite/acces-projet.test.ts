import { beforeEach, describe, expect, it, vi } from "vitest";

// Client de l'organisation courante simulé : il ne « voit » que les lignes de son organisation (comme prismaPourOrg + RLS).
const findFirst = vi.fn();
const tacheFindUnique = vi.fn();
const todoFindUnique = vi.fn();
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({ db: { project: { findFirst }, scheduleTask: { findUnique: tacheFindUnique }, todo: { findUnique: todoFindUnique } } }),
}));

import { exigerProjetVisible, exigerTacheVisible, exigerTodoVisible, projetVisible } from "./acces-projet";

const admin = { id: "a1", role: "ADMIN" as const };
const superadmin = { id: "s1", role: "SUPERADMIN" as const };
const field = { id: "f1", role: "FIELD" as const };
const charge = { id: "c1", role: "CHARGE_PROJET" as const };

beforeEach(() => {
  findFirst.mockReset();
  tacheFindUnique.mockReset();
  todoFindUnique.mockReset();
});

describe("projetVisible : le projet doit exister dans l'organisation courante, pour tous les rôles (audit C3)", () => {
  it("ADMIN / SUPERADMIN d'une autre organisation : faux (le projet n'est pas lu par le client de son organisation)", async () => {
    findFirst.mockResolvedValue(null);
    expect(await projetVisible(admin, "projet-de-A")).toBe(false);
    expect(await projetVisible(superadmin, "projet-de-A")).toBe(false);
    expect(findFirst).toHaveBeenLastCalledWith({ where: { id: "projet-de-A" }, select: { id: true, responsableId: true } });
    await expect(exigerProjetVisible(admin, "projet-de-A")).rejects.toThrow("Projet introuvable.");
  });

  it("ADMIN et FIELD : projet de son organisation visible (une seule lecture)", async () => {
    findFirst.mockResolvedValue({ id: "p1", responsableId: "autre" });
    expect(await projetVisible(admin, "p1")).toBe(true);
    expect(await projetVisible(field, "p1")).toBe(true);
    expect(findFirst).toHaveBeenCalledTimes(2);
    await expect(exigerProjetVisible(admin, "p1")).resolves.toBeUndefined();
  });

  it("sans id : rôles non restreints passent sans requête (comme avant), rôle restreint refusé", async () => {
    expect(await projetVisible(admin, null)).toBe(true);
    expect(await projetVisible(charge, undefined)).toBe(false);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("chargé de projet : règle inchangée (seulement ses projets), projet absent = introuvable", async () => {
    findFirst.mockResolvedValueOnce({ id: "p1", responsableId: "c1" });
    expect(await projetVisible(charge, "p1")).toBe(true);
    findFirst.mockResolvedValueOnce({ id: "p2", responsableId: "autre" });
    await expect(exigerProjetVisible(charge, "p2")).rejects.toThrow("Accès refusé");
    findFirst.mockResolvedValueOnce(null);
    await expect(exigerProjetVisible(charge, "p3")).rejects.toThrow("Projet introuvable.");
  });
});

describe("tâches : l'objet doit exister dans l'organisation courante, pour tous les rôles", () => {
  it("ADMIN : tâche du Gantt ou tâche (Todo) d'une autre organisation = introuvable", async () => {
    tacheFindUnique.mockResolvedValue(null);
    todoFindUnique.mockResolvedValue(null);
    await expect(exigerTacheVisible(admin, "t-de-A")).rejects.toThrow("Tâche introuvable.");
    await expect(exigerTodoVisible(admin, "todo-de-A")).rejects.toThrow("Tâche introuvable.");
  });

  it("ADMIN : tâche de son organisation acceptée sans lire le projet", async () => {
    tacheFindUnique.mockResolvedValue({ projectId: "p1" });
    todoFindUnique.mockResolvedValue({ projectId: null, clientId: "c", leadId: null, createdById: "x", assignedToId: null, assignations: [] });
    await expect(exigerTacheVisible(admin, "t1")).resolves.toBeUndefined();
    await expect(exigerTodoVisible(admin, "todo1")).resolves.toBeUndefined();
    expect(findFirst).not.toHaveBeenCalled();
  });
});
