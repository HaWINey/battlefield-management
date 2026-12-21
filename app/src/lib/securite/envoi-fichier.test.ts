import { describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: { project: { findFirst } } }) }));

import { envoiFichierPermis, roleRestreintAuxProjets } from "./acces-projet";

const vide = { projectId: null, clientId: null, leadId: null, folderId: null, scheduleTaskId: null, dailyLogId: null };
const charge = { id: "u1", role: "CHARGE_PROJET" as const };

describe("envoi de fichier d'un rôle restreint à ses projets", () => {
  it("les autres rôles : comme avant, sans requête", async () => {
    expect(await envoiFichierPermis({ id: "u2", role: "OFFICE" }, { ...vide, clientId: "c1" })).toBe(true);
    expect(await envoiFichierPermis({ id: "u3", role: "FIELD" }, vide)).toBe(true);
    expect(findFirst).not.toHaveBeenCalled();
    expect(roleRestreintAuxProjets({ id: "u2", role: "OFFICE" })).toBe(false);
    expect(roleRestreintAuxProjets(charge)).toBe(true);
  });

  it("chargé de projet : un projet exigé, aucun autre rattachement", async () => {
    expect(await envoiFichierPermis(charge, vide)).toBe(false);
    for (const cle of ["clientId", "leadId", "folderId", "scheduleTaskId", "dailyLogId"] as const) {
      expect(await envoiFichierPermis(charge, { ...vide, projectId: "p1", [cle]: "x" })).toBe(false);
    }
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("chargé de projet : seulement un projet dont il est responsable", async () => {
    findFirst.mockResolvedValueOnce({ id: "p1", responsableId: "u1" });
    expect(await envoiFichierPermis(charge, { ...vide, projectId: "p1" })).toBe(true);
    expect(findFirst).toHaveBeenLastCalledWith({ where: { id: "p1" }, select: { id: true, responsableId: true } });
    findFirst.mockResolvedValueOnce({ id: "p2", responsableId: "autre" });
    expect(await envoiFichierPermis(charge, { ...vide, projectId: "p2" })).toBe(false);
    findFirst.mockResolvedValueOnce(null);
    expect(await envoiFichierPermis(charge, { ...vide, projectId: "p3" })).toBe(false);
  });
});
