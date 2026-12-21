/**
 * Audit 2e organisation (MODIF-53, M2, E7) : un ADMIN ne gère ni ne voit un dossier qui n'existe pas dans SON
 * organisation (avant : true sans lecture) ; shareFolder refuse un utilisateur sans appartenance à l'organisation ;
 * moveDocuments refuse un dossier ou un fichier d'ailleurs. Le client simulé ne « voit » que les ids de son organisation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  dossiers: new Set<string>(),
  documents: new Set<string>(),
  membres: new Set<string>(),
  shareCreate: vi.fn(() => "create"),
  docUpdate: vi.fn(async () => ({ count: 1 })),
}));

const db = {
  folder: {
    findUnique: async (a: { where: { id: string } }) => (h.dossiers.has(a.where.id) ? { createdById: "u_b", parentId: null, shares: [], clientId: null, projectId: null, leadId: null } : null),
    count: async (a: { where: { id: string } }) => (h.dossiers.has(a.where.id) ? 1 : 0),
  },
  folderShare: { deleteMany: vi.fn(() => "delete"), createMany: h.shareCreate },
  membership: {
    findMany: async (a: { where: { userId: { in: string[] } } }) => a.where.userId.in.filter((u) => h.membres.has(u)).map((userId) => ({ userId })),
  },
  document: {
    count: async (a: { where: { id: { in: string[] } } }) => a.where.id.in.filter((d) => h.documents.has(d)).length,
    updateMany: h.docUpdate,
  },
  $transaction: async (ops: unknown[]) => ops,
};

vi.mock("@/server/action", () => ({
  action: (_o: unknown, fabrique: () => (...a: unknown[]) => unknown) => (...a: unknown[]) => fabrique()({ id: "u_b", name: "B", role: "ADMIN" }, ...a),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findMany: async (a: { where: { id: { in: string[] } } }) => a.where.id.in.map((id) => ({ id })) } } }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db, orgId: "org_b" }) }));
vi.mock("@/lib/organisation/membres", () => ({ membreDe: () => ({}) }));
vi.mock("@/lib/session", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/fichiers/effacement", () => ({ effacerFichiersOrphelins: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { moveDocuments, peutVoirDossier, shareFolder } from "./actions";

const admin = { id: "u_b", name: "B", role: "ADMIN" } as Parameters<typeof peutVoirDossier>[0];

beforeEach(() => {
  h.dossiers = new Set(["dossier_b"]);
  h.documents = new Set(["doc_b"]);
  h.membres = new Set(["u_b", "collegue_b"]);
  h.shareCreate.mockClear();
  h.docUpdate.mockClear();
});

describe("peutVoirDossier : un ADMIN ne voit que les dossiers de son organisation", () => {
  it("dossier d'une autre organisation : false ; le sien : true", async () => {
    expect(await peutVoirDossier(admin, "dossier_a")).toBe(false);
    expect(await peutVoirDossier(admin, "dossier_b")).toBe(true);
  });
});

describe("shareFolder", () => {
  it("dossier d'une autre organisation : « Dossier introuvable. », aucun partage écrit", async () => {
    expect(await shareFolder("dossier_operatrice", ["collegue_b"])).toEqual({ ok: false, error: "Dossier introuvable." });
    expect(h.shareCreate).not.toHaveBeenCalled();
  });
  it("utilisateur sans appartenance à l'organisation : « Utilisateur introuvable. »", async () => {
    expect(await shareFolder("dossier_b", ["proprietaire_a"])).toEqual({ ok: false, error: "Utilisateur introuvable." });
    expect(h.shareCreate).not.toHaveBeenCalled();
  });
  it("son dossier avec un collègue : partagé comme avant", async () => {
    expect(await shareFolder("dossier_b", ["collegue_b"])).toEqual({ ok: true, id: "dossier_b" });
    expect(h.shareCreate).toHaveBeenCalledTimes(1);
  });
});

describe("moveDocuments", () => {
  it("dossier de destination étranger : « Dossier introuvable. », rien ne bouge", async () => {
    expect(await moveDocuments(["doc_b"], "dossier_a")).toEqual({ ok: false, error: "Dossier introuvable." });
    expect(h.docUpdate).not.toHaveBeenCalled();
  });
  it("fichier d'une autre organisation : « Fichier introuvable. »", async () => {
    expect(await moveDocuments(["doc_a"], null)).toEqual({ ok: false, error: "Fichier introuvable." });
    expect(h.docUpdate).not.toHaveBeenCalled();
  });
  it("son fichier vers la racine : déplacé", async () => {
    expect(await moveDocuments(["doc_b"], null)).toEqual({ ok: true });
    expect(h.docUpdate).toHaveBeenCalledTimes(1);
  });
});
