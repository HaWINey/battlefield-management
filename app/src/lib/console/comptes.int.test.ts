/** Comptes de toutes les entreprises (console de la plateforme) — base JETABLE. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { OperationRefusee } from "./entreprises";
import { changerRoleMembre, definirCompteActif, listerComptes, reinitialiser2faCompte } from "./comptes";

const B = `org_comptes_${Date.now()}`;
const t = Date.now();
let admin = { id: "", name: "Plateforme" };
let employe = "";
let roseEmploye = "";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  await prismaPlateforme.organization.upsert({ where: { id: "org_principale" }, update: {}, create: { id: "org_principale", nom: "Exemple (test)", estOperateur: true } });
  await prismaPlateforme.organization.create({ data: { id: B, nom: "Entreprise comptes" } });
  admin.id = (await prisma.user.create({ data: { email: `plat-${t}@test.local`, name: "Plateforme", passwordHash: "x", role: "ADMIN", platformRole: "SUPER_ADMIN" } })).id;
  employe = (await prisma.user.create({ data: { email: `emp-${t}@test.local`, name: "Employé B", passwordHash: "x", role: "OFFICE", memberships: { create: [{ organizationId: B, role: "OFFICE" }] } } })).id;
  roseEmploye = (await prisma.user.create({ data: { email: `rose-${t}@test.local`, name: "Employé Exemple", passwordHash: "x", role: "OFFICE", memberships: { create: [{ organizationId: "org_principale", role: "OFFICE" }] } } })).id;
});
afterAll(async () => {
  await prismaPlateforme.user.deleteMany({ where: { id: { in: [admin.id, employe, roseEmploye] } } });
  await prismaPlateforme.organization.deleteMany({ where: { id: B } });
  await prisma.$disconnect();
  await prismaPlateforme.$disconnect();
});

describe("console : comptes", () => {
  it("liste tous les comptes avec leurs entreprises ; recherche", async () => {
    const tous = await listerComptes(`${t}@test.local`);
    expect(tous.map((c) => c.id).sort()).toEqual([admin.id, employe, roseEmploye].sort());
    expect((await listerComptes("Employé B")).find((c) => c.id === employe)?.memberships[0].organization.nom).toBe("Entreprise comptes");
  });
  it("désactiver / réactiver un compte, journal de l'entreprise", async () => {
    await definirCompteActif(admin, employe, false);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: employe } })).active).toBe(false);
    await definirCompteActif(admin, employe, true);
    expect(await prismaPourOrg(prisma, B).auditLog.count({ where: { entityId: employe } })).toBe(2);
  });
  it("rôle dans une entreprise ; jamais SUPERADMIN ; jamais dans Exemple", async () => {
    await changerRoleMembre(admin, employe, B, "ADMIN");
    expect((await prisma.membership.findUniqueOrThrow({ where: { userId_organizationId: { userId: employe, organizationId: B } } })).role).toBe("ADMIN");
    await expect(changerRoleMembre(admin, employe, B, "SUPERADMIN")).rejects.toBeInstanceOf(OperationRefusee);
    await expect(changerRoleMembre(admin, roseEmploye, "org_principale", "ADMIN")).rejects.toBeInstanceOf(OperationRefusee);
  });
  it("refus : soi-même, compte de la plateforme", async () => {
    await expect(definirCompteActif(admin, admin.id, false)).rejects.toBeInstanceOf(OperationRefusee);
    await expect(reinitialiser2faCompte(admin, admin.id)).rejects.toBeInstanceOf(OperationRefusee);
  });
});
