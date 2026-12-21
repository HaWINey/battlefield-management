/**
 * Partager un document = le DÉPLACER dans le dossier attitré (projectId inchangé : il reste sur la fiche) ;
 * retirer = remettre le dossier d'avant (noté dans AuditLog au partage). Base simulée en mémoire.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Doc = { id: string; nom: string; projectId: string | null; folderId: string | null; categorie: string };
type Log = { entityType: string; entityId: string; summary: string; changes: Record<string, { from: string; to: string }> | null; createdAt: number };
const h = vi.hoisted(() => ({
  docs: new Map<string, Doc>(),
  folders: new Map<string, { id: string; parentId: string | null }>(),
  projets: new Map<string, { dossierSousTraitantsId: string | null }>(),
  logs: [] as Log[],
  n: 0,
}));
vi.mock("@/lib/prisma", () => {
  const prisma = {
    project: {
      findUnique: async ({ where }: { where: { id: string } }) => h.projets.get(where.id) ?? null,
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => h.projets.get(where.id)!,
      update: async ({ where, data }: { where: { id: string }; data: { dossierSousTraitantsId: string } }) => Object.assign(h.projets.get(where.id)!, data),
    },
    folder: {
      findMany: async ({ where }: { where: { parentId: { in: string[] } } }) => [...h.folders.values()].filter((f) => f.parentId && where.parentId.in.includes(f.parentId)),
      findUnique: async ({ where }: { where: { id: string } }) => h.folders.get(where.id) ?? null,
      create: async () => { const id = `attitre-${++h.n}`; h.folders.set(id, { id, parentId: null }); return { id }; },
    },
    document: {
      findUnique: async ({ where }: { where: { id: string } }) => (h.docs.get(where.id) ? { ...h.docs.get(where.id)! } : null),
      update: async ({ where, data }: { where: { id: string }; data: Partial<Doc> }) => Object.assign(h.docs.get(where.id)!, data),
    },
    auditLog: {
      findFirst: async ({ where }: { where: { entityId: string; changes: { path: string[]; equals: string } } }) =>
        h.logs.filter((l) => l.entityId === where.entityId && l.changes?.document?.to === where.changes.equals).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null,
    },
    $executeRaw: async () => 0,
    $transaction: async (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  return { prisma };
});
vi.mock("@/lib/audit", () => ({
  recordAudit: async (a: Omit<Log, "createdAt">) => { h.logs.push({ ...a, createdAt: ++h.n }); },
}));
vi.mock("@/lib/gmail", () => ({ sendEmail: vi.fn() }));

import { partagerDocument, retirerPartage } from "./operatrice";

const orgOp = { id: "u-op", name: "Jean" };
beforeEach(() => {
  h.docs.clear(); h.folders.clear(); h.projets.clear(); h.logs = []; h.n = 0;
  h.projets.set("p1", { dossierSousTraitantsId: null });
  h.projets.set("p2", { dossierSousTraitantsId: null });
  h.folders.set("plans", { id: "plans", parentId: null });
  h.docs.set("d1", { id: "d1", nom: "Plan.pdf", projectId: "p1", folderId: null, categorie: "AUTRE" });
  h.docs.set("d2", { id: "d2", nom: "Plan cuisine.pdf", projectId: "p1", folderId: "plans", categorie: "RAPPORT" });
  h.docs.set("dS", { id: "dS", nom: "SOU-0042.pdf", projectId: "p1", folderId: null, categorie: "SOUMISSION" });
  h.docs.set("dF", { id: "dF", nom: "FAC-0007.pdf", projectId: "p1", folderId: null, categorie: "FACTURE" });
  h.docs.set("dAutre", { id: "dAutre", nom: "Autre projet.pdf", projectId: "p2", folderId: null, categorie: "AUTRE" });
});

describe("partager / retirer un document", () => {
  it("projet SANS dossier attitré : le partage le crée, déplace le document, garde le projet", async () => {
    expect(await partagerDocument(orgOp, "p1", "d1", false)).toEqual({ ok: true });
    const dossier = h.projets.get("p1")!.dossierSousTraitantsId;
    expect(dossier).toMatch(/^attitre-/);
    expect(h.docs.get("d1")).toMatchObject({ folderId: dossier, projectId: "p1" });
  });
  it("chaque partage et chaque retrait s'écrit dans AuditLog (dossier d'avant noté)", async () => {
    await partagerDocument(orgOp, "p1", "d2", false);
    await retirerPartage(orgOp, "p1", "d2");
    expect(h.logs.map((l) => [l.entityType, l.entityId, l.summary])).toEqual([
      ["PROJECT", "p1", "Document « Plan cuisine.pdf » partagé avec les sous-traitants"],
      ["PROJECT", "p1", "Document « Plan cuisine.pdf » retiré du partage avec les sous-traitants"],
    ]);
    expect(h.logs[0].changes?.dossier.from).toBe("plans");
  });
  it("« Retirer du partage » remet le document dans son dossier d'avant (ou sans dossier)", async () => {
    await partagerDocument(orgOp, "p1", "d2", false);
    await partagerDocument(orgOp, "p1", "d1", false);
    await retirerPartage(orgOp, "p1", "d2");
    await retirerPartage(orgOp, "p1", "d1");
    expect(h.docs.get("d2")).toMatchObject({ folderId: "plans", projectId: "p1" });
    expect(h.docs.get("d1")).toMatchObject({ folderId: null, projectId: "p1" });
  });
  it("document déposé DIRECTEMENT dans le dossier attitré (sans projet) : le retrait le garde sur la fiche du projet", async () => {
    h.projets.get("p1")!.dossierSousTraitantsId = "att";
    h.folders.set("att", { id: "att", parentId: null });
    h.docs.set("dDirect", { id: "dDirect", nom: "Déposé.pdf", projectId: null, folderId: "att", categorie: "AUTRE" });
    expect(await retirerPartage(orgOp, "p1", "dDirect")).toEqual({ ok: true });
    expect(h.docs.get("dDirect")).toMatchObject({ folderId: null, projectId: "p1" });
  });
  it("SOUMISSION et FACTURE : pas de partage sans confirmation ; avec confirmation, oui", async () => {
    for (const id of ["dS", "dF"]) {
      expect(await partagerDocument(orgOp, "p1", id, false)).toMatchObject({ ok: false, confirmer: true });
      expect(h.docs.get(id)!.folderId).toBeNull();
      expect(await partagerDocument(orgOp, "p1", id, true)).toEqual({ ok: true });
    }
    expect(h.logs).toHaveLength(2);
  });
  it("un document d'un AUTRE projet ne peut pas être partagé par la fiche de p1", async () => {
    expect((await partagerDocument(orgOp, "p1", "dAutre", false)).ok).toBe(false);
    expect(h.docs.get("dAutre")!.folderId).toBeNull();
    expect(h.projets.get("p1")!.dossierSousTraitantsId).toBeNull();
  });
  it("partager deux fois ne change rien (pas d'entrée en double)", async () => {
    await partagerDocument(orgOp, "p1", "d1", false);
    expect(await partagerDocument(orgOp, "p1", "d1", false)).toEqual({ ok: true, deja: true });
    expect(h.logs).toHaveLength(1);
  });
});
