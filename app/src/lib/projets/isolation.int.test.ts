import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Étape 7, lot 4 — isolation des projets, du terrain, des documents et des sous-traitants entre deux
 * organisations (base jetable). Exemple (org_principale) et une organisation de test ont chacune un projet (MÊME numéro :
 * unique composite), des tâches, un dossier, des documents, un todo, un pointage, un sous-traitant et un lien de
 * partage : les lectures principales appelées pour B ne voient rien de A, et le partage par jeton se lit dans
 * l'organisation de la ligne trouvée.
 */
const orgActive = vi.hoisted(() => ({ id: "org_principale" }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => orgActive.id }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async () => undefined , texterAdminSeulement: async () => undefined, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));

import { prisma } from "@/lib/prisma";
import { prismaPourOrg, ContexteOrganisationManquant } from "@/lib/organisation/contexte";
import { orgDeLigne, prismaDeLigne } from "@/lib/organisation/ligne";
import { getProjectsForSelect } from "@/lib/queries";
import { getProjectSchedule } from "@/lib/schedule-data";
import { getDashboardData } from "@/server/dashboard";
import { vueEmplacement } from "@/lib/fichiers/explorateur";
import { resoudrePartage, contenuPublic, documentDuPartage } from "@/lib/fichiers/partage";
import { MCP_TOOLS_BY_NAME } from "@/lib/mcp/tools";

const A = "org_principale";
const B = "org_test_projets";
type Ids = { projet: string; tache: string; dossier: string; doc: string; todo: string; st: string; jeton: string; pointage: string };
const ids: Record<string, Ids> = {};
let userId = "";

async function jeu(org: string, nom: string) {
  const db = prismaPourOrg(prisma, org);
  const client = await db.client.create({ data: { organizationId: org, name: `Client ${nom}` } });
  const projet = await db.project.create({ data: { organizationId: org, numero: "PRJ-0001", name: `Projet ${nom}`, clientId: client.id, status: "EN_COURS" } });
  const t1 = await db.scheduleTask.create({ data: { organizationId: org, projectId: projet.id, nom: `Démolition ${nom}`, dateDebut: new Date("2026-11-20"), dateFin: new Date("2026-11-21") } });
  const t2 = await db.scheduleTask.create({ data: { organizationId: org, projectId: projet.id, nom: `Finition ${nom}`, dateDebut: new Date("2026-11-22"), dateFin: new Date("2026-11-23") } });
  await db.taskDependency.create({ data: { organizationId: org, predecessorId: t1.id, successorId: t2.id } });
  const ressource = await db.resource.create({ data: { organizationId: org, nom: `Employé ${nom}`, type: "EMPLOYE", userId } });
  await db.taskAssignment.create({ data: { organizationId: org, taskId: t1.id, resourceId: ressource.id } });
  const pointage = await db.timeClockEntry.create({
    data: { organizationId: org, resourceId: ressource.id, projectId: projet.id, clockIn: new Date(), breaks: { create: { organizationId: org, debut: new Date() } } },
  });
  const dossier = await db.folder.create({ data: { organizationId: org, nom: `Dossier ${nom}` } });
  const doc = await db.document.create({ data: { organizationId: org, nom: `Photo ${nom}.jpg`, cheminFichier: `${org}.jpg`, categorie: "PHOTO", projectId: projet.id, folderId: dossier.id } });
  const todo = await db.todo.create({
    data: { organizationId: org, titre: `Appeler ${nom}`, projectId: projet.id, assignedToId: userId, echeance: new Date(), assignations: { create: { organizationId: org, userId } } },
  });
  const st = await db.sousTraitant.create({ data: { organizationId: org, nom: `Plomberie ${nom}`, specialite: "plomberie" } });
  await db.sousTraitantMessage.create({ data: { organizationId: org, sousTraitantId: st.id, sens: "ENTRANT", corps: `Bonjour ${nom}`, providerId: `gmail-${org}` } });
  await db.attributionSousTraitant.create({ data: { organizationId: org, projectId: projet.id, sousTraitantId: st.id, debutAcces: new Date("2026-01-01") } });
  const jeton = `jeton_${org}_${"x".repeat(24)}`.slice(0, 40);
  await db.partageFichier.create({ data: { organizationId: org, jeton, folderId: dossier.id } });
  ids[org] = { projet: projet.id, tache: t1.id, dossier: dossier.id, doc: doc.id, todo: todo.id, st: st.id, jeton, pointage: pointage.id };
}

beforeAll(async () => {
  await prisma.organization.create({ data: { id: B, nom: "Entreprise de test des projets" } });
  const u = await prisma.user.create({ data: { name: "Bureau", email: "bureau-l4@test.local", passwordHash: "x", role: "ADMIN" } });
  userId = u.id;
  await jeu(A, "Exemple");
  await jeu(B, "B");
});

afterAll(async () => {
  orgActive.id = A;
  await prisma.$disconnect();
});

const bureau = () => ({ id: userId, name: "Bureau", role: "ADMIN" as const });

describe("lot 4 : garde et uniques composites", () => {
  it("refuse une lecture sans organisation", async () => {
    await expect(prisma.project.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.document.count()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.sousTraitant.findFirst()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("permet le même numéro de projet dans les deux organisations, pas deux fois dans la même", async () => {
    const a = await prismaPourOrg(prisma, A).project.findUnique({ where: { organizationId_numero: { organizationId: A, numero: "PRJ-0001" } } });
    const b = await prismaPourOrg(prisma, B).project.findUnique({ where: { organizationId_numero: { organizationId: B, numero: "PRJ-0001" } } });
    expect(a?.id).toBe(ids[A].projet);
    expect(b?.id).toBe(ids[B].projet);
    const client = await prismaPourOrg(prisma, B).client.create({ data: { organizationId: B, name: "Doublon" } });
    await expect(prismaPourOrg(prisma, B).project.create({ data: { organizationId: B, numero: "PRJ-0001", name: "x", clientId: client.id } })).rejects.toThrow();
  });

  it("un même compte peut être employé dans les deux organisations (Resource organizationId + userId)", async () => {
    expect(await prismaPourOrg(prisma, A).resource.count({ where: { userId } })).toBe(1);
    expect(await prismaPourOrg(prisma, B).resource.count({ where: { userId } })).toBe(1);
  });
});

describe("lot 4 : lectures pour B", () => {
  it("liste des projets", async () => {
    orgActive.id = B;
    const p = await getProjectsForSelect();
    expect(p.map((x) => x.id)).toEqual([ids[B].projet]);
  });

  it("Gantt : rien pour un projet de A, ses tâches pour son projet", async () => {
    orgActive.id = B;
    const deA = await getProjectSchedule(ids[A].projet);
    expect(JSON.stringify(deA)).not.toContain("Exemple");
    const deB = await getProjectSchedule(ids[B].projet);
    expect(JSON.stringify(deB)).toContain("Démolition B");
  });

  it("todos du tableau de bord", async () => {
    orgActive.id = B;
    const d = await getDashboardData(userId, "ADMIN");
    const texte = JSON.stringify(d);
    expect(texte).not.toContain("Appeler Exemple");
    expect(texte).not.toContain("Projet Exemple");
    expect(texte).not.toContain("Plomberie Exemple");
  });

  it("documents (explorateur : photos, recherche, dossier de A)", async () => {
    orgActive.id = B;
    const photos = await vueEmplacement(bureau(), { type: "cat", cat: "PHOTO" }, "");
    expect(JSON.stringify(photos)).toContain("Photo B.jpg");
    expect(JSON.stringify(photos)).not.toContain("Photo Exemple.jpg");
    const recherche = await vueEmplacement(bureau(), { type: "recents" }, "Photo");
    expect(JSON.stringify(recherche)).not.toContain("Photo Exemple.jpg");
    const dossierA = await vueEmplacement(bureau(), { type: "dossier", id: ids[A].dossier }, "").catch(() => null);
    expect(JSON.stringify(dossierA ?? {})).not.toContain("Photo Exemple.jpg");
  });

  it("todos, pointages, sous-traitants et messages : comptes par organisation", async () => {
    const db = prismaPourOrg(prisma, B);
    expect(await db.todo.findMany({ select: { id: true } })).toEqual([{ id: ids[B].todo }]);
    expect((await db.timeClockEntry.findMany({ select: { id: true } })).map((x) => x.id)).toEqual([ids[B].pointage]);
    expect(await db.timeClockBreak.count()).toBe(1);
    expect((await db.sousTraitant.findMany({ select: { id: true } })).map((x) => x.id)).toEqual([ids[B].st]);
    expect(await db.document.findUnique({ where: { id: ids[A].doc } })).toBeNull();
    expect(await db.folder.findUnique({ where: { id: ids[A].dossier } })).toBeNull();
    expect(await db.sousTraitantMessage.findUnique({ where: { providerId: `gmail-${A}` } })).toBeNull();
  });

  it("outils MCP list_projects / get_project", async () => {
    orgActive.id = B;
    const liste = JSON.stringify(await MCP_TOOLS_BY_NAME.get("list_projects")!.handler({}));
    expect(liste).toContain("Projet B");
    expect(liste).not.toContain("Projet Exemple");
    const get = JSON.stringify(await MCP_TOOLS_BY_NAME.get("get_project")!.handler({ id: ids[A].projet }).catch((e: Error) => e.message));
    expect(get).not.toContain("Projet Exemple");
  });
});

describe("lot 4 : sans session, l'organisation vient de la ligne", () => {
  it("orgDeLigne / prismaDeLigne", async () => {
    expect(await orgDeLigne("PartageFichier", "jeton", ids[B].jeton)).toBe(B);
    expect(await orgDeLigne("SousTraitant", "id", ids[A].st)).toBe(A);
    expect(await orgDeLigne("Project", "id", "inconnu")).toBeNull();
    const o = await prismaDeLigne("SousTraitant", "id", ids[B].st);
    expect(o?.orgId).toBe(B);
    expect(await o!.db.sousTraitant.findUnique({ where: { id: ids[A].st } })).toBeNull();
  });

  it("partage par jeton : contenu de l'organisation du lien, même si la session active est Exemple", async () => {
    orgActive.id = A;
    const p = await resoudrePartage(ids[B].jeton);
    expect(p?.organizationId).toBe(B);
    const c = await contenuPublic(p!, null);
    expect(JSON.stringify(c)).toContain("Photo B.jpg");
    expect(JSON.stringify(c)).not.toContain("Photo Exemple.jpg");
    expect(await documentDuPartage(p!, ids[A].doc)).toBeNull();
    expect((await documentDuPartage(p!, ids[B].doc))?.id).toBe(ids[B].doc);
  });
});
