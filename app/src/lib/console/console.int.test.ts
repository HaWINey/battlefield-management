/**
 * Module 13 — console de la plateforme (T13.2, T13.6, T13.10, R16), sur base JETABLE (scripts/tests-integration.sh) :
 * accès refusé à un ADMIN d'entreprise et (Conformité) au rôle SUPPORT ; journal de la plateforme immuable ; lectures du
 * mode Conformité isolées par entreprise et journalisées ; session support (refus, journal de l'entreprise, expiration).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { commencerInscription2fa, confirmerInscription2fa } from "@/lib/securite/deux-facteurs";
import { codeTotp } from "@/lib/securite/totp";
import { recordAudit } from "@/lib/audit";
import { decisionPour } from "./garde";
import { journaliserPlateforme } from "./journal";
import { ConformiteRefusee, consulter, documentPourTelechargement, ouvrirConformite, rechercheTransversale, sessionConformite } from "./conformite";
import { SupportRefuse, cibleDeSession, demarrerSupport, terminerSupport } from "./support";
import { annoncesActives } from "./annonces";
import { OperationRefusee, approuverInscription, creerAnnonce, definirMembreActif, reinitialiser2fa } from "./entreprises";
import { avecSupport } from "./support-contexte";
import { jobsEnEchec, listeEntreprises, tableauDeBord, utilisateursEntreprise } from "./tableau";
import { appliquerSupport, supportPourSession, type JetonSupportable } from "./support-jeton";

const A = ORG_OPERATEUR_ID;
const s = Date.now().toString(36);
let B = "";
const admin = { id: "", name: "L'admin test", email: "" };
let secretAdmin = "";
let support = "";
let adminB = "";
let employeB = "";
let employeA = "";
let clientA = "";
let clientB = "";
let docA = "";

async function avec2fa(userId: string, email: string): Promise<string> {
  const { secret } = await commencerInscription2fa(userId, email, "Test");
  const r = await confirmerInscription2fa(userId, codeTotp(secret, Date.now()));
  expect(r.ok).toBe(true);
  return secret;
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const u = await prisma.user.create({
    data: { email: `plateforme-${s}@test.local`, name: admin.name, passwordHash: "x", role: "SUPERADMIN", platformRole: "SUPER_ADMIN", memberships: { create: [{ organizationId: A, role: "SUPERADMIN" }] } },
  });
  admin.id = u.id;
  admin.email = u.email;
  secretAdmin = await avec2fa(u.id, u.email);
  const sup = await prisma.user.create({ data: { email: `support-${s}@test.local`, name: "Support", passwordHash: "x", role: "SUPERADMIN", platformRole: "SUPPORT", memberships: { create: [{ organizationId: A, role: "SUPERADMIN" }] } } });
  support = sup.id;
  await avec2fa(sup.id, sup.email);
  employeA = (await prisma.user.create({ data: { email: `employe-a-${s}@test.local`, name: "Employé A", passwordHash: "x", role: "OFFICE", memberships: { create: [{ organizationId: A, role: "OFFICE" }] } } })).id;

  B = (await prisma.organization.create({ data: { nom: `Entreprise B ${s}` } })).id;
  const ub = await prisma.user.create({ data: { email: `admin-b-${s}@test.local`, name: "Julie B", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: B, role: "ADMIN" }] } } });
  adminB = ub.id;
  await avec2fa(ub.id, ub.email);
  employeB = (await prisma.user.create({ data: { email: `employe-b-${s}@test.local`, name: "Employé B", passwordHash: "x", role: "OFFICE", memberships: { create: [{ organizationId: B, role: "OFFICE" }] } } })).id;

  clientA = (await prismaPourOrg(prisma, A).client.create({ data: { organizationId: A, name: `Client A motclef${s}` } })).id;
  clientB = (await prismaPourOrg(prisma, B).client.create({ data: { organizationId: B, name: `Client B motclef${s}` } })).id;
  docA = (await prismaPourOrg(prisma, A).document.create({ data: { organizationId: A, nom: `plan-a-motclef${s}.pdf`, cheminFichier: `a-${s}.pdf` } })).id;
  await prismaPourOrg(prisma, B).document.create({ data: { organizationId: B, nom: `devis-b-motclef${s}.pdf`, cheminFichier: `${B}/b-${s}.pdf` } });
});

afterAll(() => prisma.$disconnect());

describe("T13.2 / R4 — accès à la console (rôle de plateforme lu en base)", () => {
  const maintenant = () => Date.now();
  it("SUPER_ADMIN avec 2FA, connecté récemment → ok", async () => {
    expect((await decisionPour({ id: admin.id, role: "SUPERADMIN", connecteLe: maintenant() })).decision).toBe("ok");
  });
  it("ADMIN d'une entreprise (2FA active) → refusé", async () => {
    expect((await decisionPour({ id: adminB, role: "ADMIN", orgId: B, connecteLe: maintenant() })).decision).toBe("refuse");
  });
  it("SUPERADMIN de Exemple SANS rôle de plateforme → refusé ; SUPPORT → refusé", async () => {
    expect((await decisionPour({ id: employeA, role: "SUPERADMIN", connecteLe: maintenant() })).decision).toBe("refuse");
    expect((await decisionPour({ id: support, role: "SUPERADMIN", connecteLe: maintenant() })).decision).toBe("refuse");
  });
  it("connexion de plus de 8 h, ou session support → pas d'accès", async () => {
    expect((await decisionPour({ id: admin.id, role: "SUPERADMIN", connecteLe: maintenant() - 9 * 3600_000 })).decision).toBe("reconnexion");
    const sup = { id: "x", reelUid: admin.id, reelNom: "L'admin", cibleNom: "Julie", orgCibleId: B, orgCibleNom: "B", lectureSeule: true, expireLe: maintenant() + 60_000 };
    expect((await decisionPour({ id: admin.id, role: "SUPERADMIN", connecteLe: maintenant(), support: sup })).decision).toBe("refuse");
  });
});

describe("R5 — journal de la plateforme IMMUABLE", () => {
  it("UPDATE, DELETE et TRUNCATE refusés, même par le propriétaire des tables", async () => {
    const id = await journaliserPlateforme({ admin: admin, ressource: "test", action: "CONSULTATION", ip: null });
    await expect(prisma.platformAccessLog.update({ where: { id }, data: { motif: "falsifié" } })).rejects.toThrow(/immuable/);
    await expect(prisma.platformAccessLog.delete({ where: { id } })).rejects.toThrow(/immuable/);
    await expect(prismaPlateforme.$executeRawUnsafe(`UPDATE "PlatformAccessLog" SET motif = 'x' WHERE id = '${id}'`)).rejects.toThrow(/immuable/);
    await expect(prismaPlateforme.$executeRawUnsafe(`DELETE FROM "PlatformAccessLog"`)).rejects.toThrow(/immuable/);
    await expect(prismaPlateforme.$executeRawUnsafe(`TRUNCATE "PlatformAccessLog"`)).rejects.toThrow(/immuable/);
    expect((await prisma.platformAccessLog.findUniqueOrThrow({ where: { id } })).motif).toBeNull();
  });
});

describe("T13.6 / R5 — mode Conformité", () => {
  let sid = "";
  it("refusé au rôle SUPPORT et à un ADMIN d'entreprise, même avec un bon code", async () => {
    await expect(ouvrirConformite({ id: support, name: "Support" }, "123456", "vérification test")).rejects.toBeInstanceOf(ConformiteRefusee);
    await expect(ouvrirConformite({ id: adminB, name: "Julie B" }, "123456", "vérification test")).rejects.toBeInstanceOf(ConformiteRefusee);
    expect(await prisma.platformSession.count({ where: { adminUserId: { in: [support, adminB] } } })).toBe(0);
    expect(await prisma.platformAccessLog.count({ where: { adminUserId: support, action: "CONFORMITE_REFUS" } })).toBe(1);
  });
  it("SUPER_ADMIN : mauvais code ou motif absent refusés ; bon code → session de 30 min", async () => {
    await expect(ouvrirConformite(admin, "000000", "vérification test")).rejects.toThrow(/invalide/);
    await expect(ouvrirConformite(admin, codeTotp(secretAdmin, Date.now()), "")).rejects.toThrow(/Motif/);
    const r = await ouvrirConformite(admin, codeTotp(secretAdmin, Date.now()), "signalement reçu (test)");
    sid = r.sessionId;
    expect(r.expireLe.getTime() - Date.now()).toBeGreaterThan(29 * 60_000);
    expect(r.expireLe.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60_000);
    expect(await sessionConformite(admin.id, sid)).not.toBeNull();
  });
  it("la session est liée à son administrateur et expire", async () => {
    expect(await sessionConformite(support, sid)).toBeNull();
    expect(await sessionConformite(admin.id, sid, new Date(Date.now() + 31 * 60_000))).toBeNull();
    await expect(consulter({ id: support, name: "Support" }, sid, B, "clients")).rejects.toBeInstanceOf(ConformiteRefusee);
    await expect(consulter(admin, "inexistante", B, "clients")).rejects.toBeInstanceOf(ConformiteRefusee);
  });
  it("lecture d'une entreprise : SES données seulement (isolation), journalisée avant la lecture", async () => {
    const avant = await prisma.platformAccessLog.count({ where: { orgCibleId: B, action: "CONSULTATION" } });
    const t = await consulter(admin, sid, B, "clients");
    expect(t.lignes.map((l) => l.id)).toContain(clientB);
    expect(t.lignes.map((l) => l.id)).not.toContain(clientA);
    const ta = await consulter(admin, sid, A, "clients");
    expect(ta.lignes.map((l) => l.id)).toContain(clientA);
    expect(ta.lignes.map((l) => l.id)).not.toContain(clientB);
    expect(await prisma.platformAccessLog.count({ where: { orgCibleId: B, action: "CONSULTATION" } })).toBe(avant + 1);
    for (const r of ["leads", "soumissions", "projets", "factures", "documents", "messages"] as const) await consulter(admin, sid, B, r);
  });
  it("aucune écriture : la consultation ne modifie aucune donnée de l'entreprise", async () => {
    const avant = await prismaPourOrg(prisma, B).client.findUniqueOrThrow({ where: { id: clientB } });
    await consulter(admin, sid, B, "clients", { q: "motclef" });
    expect(await prismaPourOrg(prisma, B).client.findUniqueOrThrow({ where: { id: clientB } })).toEqual(avant);
  });
  it("export et téléchargement exigent un motif ; un document d'une AUTRE entreprise est introuvable", async () => {
    await expect(consulter(admin, sid, B, "clients", { action: "EXPORT" })).rejects.toThrow(/motif/);
    expect((await consulter(admin, sid, B, "clients", { action: "EXPORT", motif: "demande d'un tribunal (test)" })).lignes.length).toBeGreaterThan(0);
    await expect(documentPourTelechargement(admin, sid, B, docA, "")).rejects.toThrow(/motif/);
    await expect(documentPourTelechargement(admin, sid, B, docA, "vérification test")).rejects.toThrow(/introuvable/);
    expect((await documentPourTelechargement(admin, sid, A, docA, "vérification test")).id).toBe(docA);
    expect(await prisma.platformAccessLog.count({ where: { ressourceId: docA, action: "TELECHARGEMENT", motif: "vérification test" } })).toBe(1);
  });
  it("recherche transversale : toutes les entreprises, journalisée", async () => {
    const r = await rechercheTransversale(admin, sid, `motclef${s}`);
    expect(new Set(r.filter((x) => x.type === "document").map((x) => x.organizationId))).toEqual(new Set([A, B]));
    expect(await prisma.platformAccessLog.count({ where: { action: "RECHERCHE", details: { contains: `motclef${s}` } } })).toBe(1);
  });
});

describe("R16 — se connecter en tant que", () => {
  let sid = "";
  it("refus : sans motif, dans l'opératrice, sur un compte de la plateforme, sur soi-même, non-membre", async () => {
    await expect(demarrerSupport({ admin: admin, cibleUserId: adminB, organizationId: B, motif: "", dureeMin: 30, lectureSeule: true })).rejects.toBeInstanceOf(SupportRefuse);
    await expect(demarrerSupport({ admin: admin, cibleUserId: employeA, organizationId: A, motif: "aide au client", dureeMin: 30, lectureSeule: true })).rejects.toThrow(/opératrice/);
    await prisma.membership.create({ data: { userId: support, organizationId: B, role: "OFFICE" } });
    await expect(demarrerSupport({ admin: admin, cibleUserId: support, organizationId: B, motif: "aide au client", dureeMin: 30, lectureSeule: true })).rejects.toThrow(/plateforme/);
    await expect(demarrerSupport({ admin: admin, cibleUserId: admin.id, organizationId: B, motif: "aide au client", dureeMin: 30, lectureSeule: true })).rejects.toThrow(/propre compte/);
    await expect(demarrerSupport({ admin: admin, cibleUserId: employeA, organizationId: B, motif: "aide au client", dureeMin: 30, lectureSeule: true })).rejects.toThrow(/membre actif/);
  });
  it("ouverture : 60 min au plus, journal de la plateforme ET journal de l'entreprise (pas celui de Exemple)", async () => {
    const r = await demarrerSupport({ admin: admin, cibleUserId: adminB, organizationId: B, motif: "aide à la configuration", dureeMin: 240, lectureSeule: true });
    sid = r.sessionId;
    expect(r.expireLe.getTime() - Date.now()).toBeLessThanOrEqual(60 * 60_000);
    const jB = await prismaPourOrg(prisma, B).auditLog.findMany({ where: { entityType: "SESSION_SUPPORT", entityId: sid } });
    expect(jB).toHaveLength(1);
    expect(jB[0].summary).toMatch(/l'admin test.*Julie B.*lecture seule.*aide à la configuration/);
    expect(await prismaPourOrg(prisma, A).auditLog.count({ where: { entityType: "SESSION_SUPPORT", entityId: sid } })).toBe(0);
    expect(await prisma.platformAccessLog.count({ where: { ressourceId: sid, action: "SUPPORT_DEBUT" } })).toBe(1);
  });
  it("bascule du jeton : seulement par son administrateur, toujours SUPER_ADMIN, avant l'expiration", async () => {
    const c = await cibleDeSession(sid, admin.id);
    expect(c).toMatchObject({ cible: { id: adminB, role: "ADMIN" }, organisation: { id: B }, lectureSeule: true });
    expect(await cibleDeSession(sid, support)).toBeNull();
    expect(await cibleDeSession(sid, admin.id, new Date(Date.now() + 61 * 60_000))).toBeNull();
    await prisma.user.update({ where: { id: admin.id }, data: { platformRole: null } });
    expect(await cibleDeSession(sid, admin.id)).toBeNull();
    await prisma.user.update({ where: { id: admin.id }, data: { platformRole: "SUPER_ADMIN" } });
  });
  it("action faite pendant la session : inscrite au journal de l'entreprise avec l'identité RÉELLE", async () => {
    const c = (await cibleDeSession(sid, admin.id))!;
    const jeton = appliquerSupport({ uid: admin.id, role: "SUPERADMIN", orgId: A, name: admin.name, email: admin.email } as JetonSupportable, c)!;
    const info = supportPourSession(jeton.support)!;
    await avecSupport(info, () => avecOrganisation(B, () => recordAudit({ entityType: "CLIENT", entityId: clientB, action: "UPDATE", user: { id: adminB, name: "Julie B" }, summary: `test support ${s}` })));
    const l = await prismaPourOrg(prisma, B).auditLog.findFirstOrThrow({ where: { summary: `test support ${s}` } });
    expect(l.userId).toBe(admin.id);
    expect(l.userName).toBe("L'admin test (session support, pour Julie B)");
  });
  it("fin : inscrite une seule fois, la session ne peut plus servir", async () => {
    expect(await terminerSupport(sid, { id: support, name: "x" })).toBe(false);
    expect(await terminerSupport(sid, admin)).toBe(true);
    expect(await terminerSupport(sid, admin)).toBe(true);
    expect(await cibleDeSession(sid, admin.id)).toBeNull();
    expect(await prisma.platformAccessLog.count({ where: { ressourceId: sid, action: "SUPPORT_FIN" } })).toBe(1);
    expect(await prismaPourOrg(prisma, B).auditLog.count({ where: { entityType: "SESSION_SUPPORT", entityId: sid } })).toBe(2);
  });
});

describe("T13.10 — annonces, utilisateurs, inscriptions", () => {
  it("annonce de B : visible dans B seulement ; annonce générale : partout", async () => {
    await creerAnnonce(admin, { message: `pour B ${s}`, niveau: "INFO", orgCibleId: B, finLe: "" });
    await creerAnnonce(admin, { message: `pour tous ${s}`, niveau: "ATTENTION", orgCibleId: "", finLe: "" });
    const dansA = (await annoncesActives(A)).map((a) => a.message);
    const dansB = (await annoncesActives(B)).map((a) => a.message);
    expect(dansA).toContain(`pour tous ${s}`);
    expect(dansA).not.toContain(`pour B ${s}`);
    expect(dansB).toEqual(expect.arrayContaining([`pour B ${s}`, `pour tous ${s}`]));
  });
  it("réinitialiser la 2FA et désactiver : jamais sur soi, jamais hors de l'entreprise ; journal de l'entreprise", async () => {
    await expect(reinitialiser2fa(admin, A, admin.id)).rejects.toBeInstanceOf(OperationRefusee);
    await expect(definirMembreActif(admin, B, employeA, false)).rejects.toThrow(/pas membre/);
    await reinitialiser2fa(admin, B, adminB);
    expect(await prisma.userTwoFactor.findUnique({ where: { userId: adminB } })).toBeNull();
    await definirMembreActif(admin, B, employeB, false);
    expect((await prisma.membership.findUniqueOrThrow({ where: { userId_organizationId: { userId: employeB, organizationId: B } } })).actif).toBe(false);
    expect(await prismaPourOrg(prisma, B).auditLog.count({ where: { entityType: "USER", entityId: { in: [adminB, employeB] } } })).toBe(2);
  });
  it("approuver une inscription : organisation créée (ESSAI), une seule fois", async () => {
    if ((await prisma.accountTemplate.count()) === 0) {
      const { CHART_ACCOUNTS } = await import("@/lib/accounting/chart");
      const dbA = prismaPourOrg(prisma, A);
      for (const a of CHART_ACCOUNTS) {
        await dbA.account.upsert({
          where: { organizationId_numero: { organizationId: A, numero: a.numero } },
          update: {},
          create: { organizationId: A, numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true },
        });
      }
      const sql = readFileSync(path.join(process.cwd(), "prisma/migrations/20261116180000_account_template/migration.sql"), "utf8");
      await prismaPlateforme.$executeRawUnsafe(sql.slice(sql.indexOf('INSERT INTO "AccountTemplate"'), sql.indexOf("DO NOTHING;") + "DO NOTHING;".length));
    }
    const e = await prisma.waitlistEntry.create({ data: { email: `beta-${s}@test.local` } });
    const r = await approuverInscription(admin, e.id, { nom: `Bêta ${s}`, nomProprietaire: "Paul Bêta" });
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: r.organizationId } });
    expect(org.statut).toBe("ESSAI");
    expect(await prisma.membership.count({ where: { organizationId: org.id, role: "ADMIN", user: { email: `beta-${s}@test.local` } } })).toBe(1);
    expect((await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: e.id } })).orgCreeeId).toBe(org.id);
    await expect(approuverInscription(admin, e.id, { nom: `Bêta 2 ${s}`, nomProprietaire: "" })).rejects.toThrow(/déjà traitée/);
  });
});

describe("T13.10 — données de la console (toutes les entreprises)", () => {
  it("tableau de bord, liste triée et filtrée, utilisateurs d'une entreprise, tâches en échec", async () => {
    const t = await tableauDeBord();
    expect(t.totalEntreprises).toBeGreaterThanOrEqual(2);
    expect(t.statuts.ACTIVE).toBeGreaterThanOrEqual(2);
    const l = await listeEntreprises({ q: `Entreprise B ${s}` });
    expect(l.map((o) => o.id)).toEqual([B]);
    expect(l[0].utilisateurs).toBeGreaterThanOrEqual(1);
    expect((await listeEntreprises({ tri: "creation" })).length).toBeGreaterThanOrEqual(2);
    const u = await utilisateursEntreprise(B);
    expect(u.map((x) => x.id)).toEqual(expect.arrayContaining([adminB, employeB]));
    expect(u.find((x) => x.id === employeB)?.membreActif).toBe(false);
    expect(Array.isArray(await jobsEnEchec())).toBe(true);
  });
});
