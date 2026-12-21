/**
 * L2A-15 — glisser une tâche de chantier dans le calendrier de Planification décale ce qui en dépend, comme le Gantt
 * (base JETABLE : scripts/tests-integration.sh).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const UID = vi.hoisted(() => "utilisateur-test-l2a15");
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: UID, role: "ADMIN", name: "Bureau test", orgId: "org_principale" } }), authBrut: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { moveCalendarEvent } from "./calendar-actions";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const j = (d: Date) => d.toISOString().slice(0, 10);
let a: string;
let b: string;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prismaPlateforme.user.upsert({
    where: { id: UID },
    update: {},
    create: { id: UID, email: "l2a15@test.local", name: "Bureau test", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: ORG, role: "ADMIN" }] } },
  });
  const client = await db.client.create({ data: { organizationId: ORG, name: "Client L2A-15" } });
  const p = await db.project.create({ data: { organizationId: ORG, name: "Projet L2A-15", clientId: client.id, status: "PLANIFIE" } as never });
  // Lundi 2030-06-03 → mardi 4 : Démolition ; mercredi 5 : Plomberie (FS, sans décalage).
  a = (await db.scheduleTask.create({ data: { organizationId: ORG, projectId: p.id, nom: "Démolition", dateDebut: D("2030-06-03"), dateFin: D("2030-06-04"), dureeJours: 2 } })).id;
  b = (await db.scheduleTask.create({ data: { organizationId: ORG, projectId: p.id, nom: "Plomberie", dateDebut: D("2030-06-05"), dateFin: D("2030-06-05"), dureeJours: 1 } })).id;
  await db.taskDependency.create({ data: { organizationId: ORG, predecessorId: a, successorId: b, type: "FS", lagJours: 0 } as never });
}, 120_000);

afterAll(() => prisma.$disconnect());

describe("L2A-15 — tâche glissée dans Planification", () => {
  it("A déplacée de 3 jours ouvrables → B suit (FS), et le message le dit", async () => {
    // Démolition : jeudi 6 → vendredi 7 ; Plomberie doit passer au lundi 10.
    const r = await avecOrganisation(ORG, () => moveCalendarEvent("task", a, "2030-06-06T00:00:00.000Z", "2030-06-07T00:00:00.000Z"));
    expect(r).toMatchObject({ ok: true, message: "Tâche déplacée (1 tâche suivante décalée)" });
    const ta = await db.scheduleTask.findUniqueOrThrow({ where: { id: a } });
    const tb = await db.scheduleTask.findUniqueOrThrow({ where: { id: b } });
    expect([j(ta.dateDebut), j(ta.dateFin), ta.modifieManuellement]).toEqual(["2030-06-06", "2030-06-07", true]);
    expect([j(tb.dateDebut), j(tb.dateFin)]).toEqual(["2030-06-10", "2030-06-10"]);
  });
});
