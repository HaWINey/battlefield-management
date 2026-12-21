/**
 * Module 13 T13.5 — invitation du propriétaire d'une nouvelle entreprise, sur base JETABLE (scripts/tests-integration.sh) :
 * création → invitation → acceptation → Membership actif ; jeton réutilisé / remplacé / expiré refusé ; séparation d'avec
 * le portail des sous-traitants ; isolation : le nouveau propriétaire ne voit que sa nouvelle organisation.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "./contexte";
import { creerOrganisation } from "./creation";
import { organisationsDe } from "./membres";
import { choisirOrganisation } from "./active";
import { ORG_OPERATEUR_ID } from "./parametres";
import { getUsersForSelect } from "@/lib/queries";
import { compteDuJeton } from "@/lib/portail/activation";
import { ROLES_2FA_OBLIGATOIRE } from "@/lib/securite/deux-facteurs";
import {
  accepterInvitation, emettreJeton, empreinteJeton, envoyerAvis, envoyerInvitation, invitationDuJeton, journalOrganisation,
  renvoyerInvitation, statutInvitation,
} from "./invitation";

const A = ORG_OPERATEUR_ID;
const s = Date.now().toString(36);
const MDP = "un-mot-de-passe-solide";
const admin = { id: "", name: "L'admin test" };
let B = "";
let jetonB = "";
let proprioB = "";
let uOperatrice = "";
let clientOperatrice = "";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  if ((await prisma.accountTemplate.count()) === 0) {
    // Rejoue l'INSERT … SELECT de la migration du modèle (base jetable vide quand elle a tourné) : plan de Exemple d'abord.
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
  admin.id = (await prisma.user.create({ data: { email: `sa-${s}@test.local`, name: admin.name, passwordHash: "x", role: "SUPERADMIN", memberships: { create: [{ organizationId: A, role: "SUPERADMIN" }] } } })).id;
  uOperatrice = (await prisma.user.create({ data: { email: `rose-${s}@test.local`, name: "Employé de A", passwordHash: "x", role: "OFFICE", memberships: { create: [{ organizationId: A, role: "OFFICE" }] } } })).id;
  clientOperatrice = (await prismaPourOrg(prisma, A).client.create({ data: { organizationId: A, name: `Client de A ${s}` } })).id;

  const r = await creerOrganisation({ nom: `Invitée ${s}`, nouveauProprietaire: { courriel: `Proprio-${s}@Test.local`, nom: "Julie Proprio" }, par: admin });
  B = r.organizationId;
  expect(r.invitation).toBeDefined();
  jetonB = r.invitation!.jeton;
  proprioB = r.invitation!.userId;
});

afterAll(() => prisma.$disconnect());

describe("T13.5 — création avec un nouveau propriétaire", () => {
  it("compte créé : rôle ADMIN, aucun mot de passe utilisable, Membership ADMIN actif de B seulement", async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: proprioB } });
    expect(u.email).toBe(`proprio-${s}@test.local`);
    expect(u.role).toBe("ADMIN");
    expect(u.active).toBe(true);
    for (const essai of ["", "x", MDP, jetonB]) expect(await bcrypt.compare(essai, u.passwordHash)).toBe(false);
    expect(await prisma.membership.findMany({ where: { userId: proprioB }, select: { organizationId: true, role: true, actif: true } }))
      .toEqual([{ organizationId: B, role: "ADMIN", actif: true }]);
  });

  it("jeton stocké en EMPREINTE seulement, dans l'organisation B, expire dans 72 h", async () => {
    const js = await prismaPourOrg(prisma, B).jetonActivation.findMany({ where: { userId: proprioB } });
    expect(js).toHaveLength(1);
    expect(js[0].empreinte).toBe(empreinteJeton(jetonB));
    expect(js[0].organizationId).toBe(B);
    const [{ n }] = await prismaPlateforme.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "JetonActivation" WHERE empreinte = ${jetonB}`;
    expect(Number(n)).toBe(0);
    const h = (js[0].expireLe.getTime() - js[0].createdAt.getTime()) / 3600_000;
    expect(h).toBeGreaterThan(71.9);
    expect(h).toBeLessThan(72.1);
    expect((await statutInvitation(B))?.etat).toBe("EN_ATTENTE");
  });

  it("courriel d'invitation (bloqué hors production) + journal de B", async () => {
    expect(await envoyerInvitation({ organizationId: B, organisation: `Invitée ${s}`, nom: "Julie Proprio", courriel: `proprio-${s}@test.local`, jeton: jetonB }, admin)).toBe(true);
    const j = await journalOrganisation(B);
    expect(j.some((l) => /Entreprise créée/.test(l.summary) && l.summary.includes(`proprio-${s}@test.local`))).toBe(true);
    expect(j.some((l) => /Invitation envoyée/.test(l.summary))).toBe(true);
    expect(j.some((l) => l.summary.includes(jetonB))).toBe(false);
  });

  it("le lien d'invitation n'ouvre pas le portail des sous-traitants (et inversement)", async () => {
    expect(await compteDuJeton(jetonB)).toBeNull();
    expect((await invitationDuJeton(jetonB))?.organisation).toBe(`Invitée ${s}`);
  });
});

describe("T13.5 — acceptation", () => {
  it("mot de passe trop court refusé, jeton intact", async () => {
    expect(await accepterInvitation(jetonB, "court", "court")).toEqual({ ok: false, erreur: expect.stringMatching(/12/) });
    expect(await invitationDuJeton(jetonB)).not.toBeNull();
  });

  it("acceptation : mot de passe posé, jeton consommé, statut « acceptée », journal", async () => {
    expect(await accepterInvitation(jetonB, MDP, MDP)).toEqual({ ok: true, courriel: `proprio-${s}@test.local` });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: proprioB } });
    expect(await bcrypt.compare(MDP, u.passwordHash)).toBe(true);
    expect((await statutInvitation(B))?.etat).toBe("ACCEPTEE");
    expect((await journalOrganisation(B)).some((l) => /Invitation acceptée/.test(l.summary))).toBe(true);
    expect((await prisma.membership.findUniqueOrThrow({ where: { userId_organizationId: { userId: proprioB, organizationId: B } } })).actif).toBe(true);
  });

  it("jeton réutilisé : refusé, mot de passe inchangé", async () => {
    expect(await invitationDuJeton(jetonB)).toBeNull();
    const r = await accepterInvitation(jetonB, "un-autre-mot-de-passe", "un-autre-mot-de-passe");
    expect(r.ok).toBe(false);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: proprioB } });
    expect(await bcrypt.compare(MDP, u.passwordHash)).toBe(true);
  });

  it("renvoyer une invitation acceptée : refusé", async () => {
    expect(await renvoyerInvitation(B, admin)).toEqual({ ok: false, error: expect.stringMatching(/déjà été acceptée/) });
  });

  it("deux acceptations simultanées : une seule passe", async () => {
    const r = await creerOrganisation({ nom: `Course ${s}`, nouveauProprietaire: { courriel: `course-${s}@test.local`, nom: "Course" }, par: admin });
    const res = await Promise.all([accepterInvitation(r.invitation!.jeton, MDP, MDP), accepterInvitation(r.invitation!.jeton, MDP, MDP)]);
    expect(res.filter((x) => x.ok)).toHaveLength(1);
  });
});

describe("T13.5 — isolation : le nouveau propriétaire ne voit que sa nouvelle organisation", () => {
  it("connexion : seule organisation possible = B, rôle ADMIN (2FA obligatoire)", async () => {
    expect((await organisationsDe(proprioB)).map((o) => o.id)).toEqual([B]);
    const ms = await prisma.membership.findMany({ where: { userId: proprioB, actif: true }, select: { organizationId: true, role: true, actif: true } });
    expect(choisirOrganisation(ms, A, A)).toEqual(expect.objectContaining({ organizationId: B, role: "ADMIN" }));
    expect(ROLES_2FA_OBLIGATOIRE).toContain("ADMIN");
  });

  it("depuis B : aucun compte ni client de A ; depuis A : le propriétaire de B n'apparaît pas", async () => {
    const vusB = (await avecOrganisation(B, () => getUsersForSelect())).map((u) => u.id);
    expect(vusB).toContain(proprioB);
    expect(vusB).not.toContain(uOperatrice);
    expect(await prismaPourOrg(prisma, B).client.findUnique({ where: { id: clientOperatrice } })).toBeNull();
    expect((await prismaPourOrg(prisma, B).client.findMany()).some((c) => c.organizationId !== B)).toBe(false);
    expect((await avecOrganisation(A, () => getUsersForSelect())).map((u) => u.id)).not.toContain(proprioB);
    expect(await statutInvitation(A)).toBeNull();
  });
});

describe("T13.5 — renvoyer, expiration, compte existant", () => {
  it("renvoyer : nouveau jeton, l'ancien annulé ; un jeton expiré est refusé", async () => {
    const r = await creerOrganisation({ nom: `Renvoi ${s}`, nouveauProprietaire: { courriel: `renvoi-${s}@test.local`, nom: "Renvoi" }, par: admin });
    const C = r.organizationId;
    const ancien = r.invitation!.jeton;
    const rr = await renvoyerInvitation(C, admin);
    expect(rr).toEqual(expect.objectContaining({ ok: true, envoye: true }));
    expect(await invitationDuJeton(ancien)).toBeNull();
    expect((await accepterInvitation(ancien, MDP, MDP)).ok).toBe(false);
    const js = await prismaPourOrg(prisma, C).jetonActivation.findMany({ where: { userId: r.invitation!.userId }, orderBy: { createdAt: "asc" } });
    expect(js).toHaveLength(2);
    expect(js[0].expireLe.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await statutInvitation(C))?.etat).toBe("EN_ATTENTE");
    expect((await journalOrganisation(C)).some((l) => /Invitation renouvelée/.test(l.summary))).toBe(true);

    // Jeton émis il y a 73 h : expiré.
    const passe = new Date(Date.now() - 73 * 3600_000);
    const { jeton } = await emettreJeton(prismaPourOrg(prisma, C), C, r.invitation!.userId, passe);
    expect((await statutInvitation(C))?.etat).toBe("EXPIREE");
    expect(await invitationDuJeton(jeton)).toBeNull();
    expect((await accepterInvitation(jeton, MDP, MDP)).ok).toBe(false);
  });

  it("compte existant : Membership ADMIN, avis (sans jeton), aucune invitation", async () => {
    const existant = await prisma.user.create({ data: { email: `existant-${s}@test.local`, name: "Existant", passwordHash: "x", role: "ADMIN" } });
    const r = await creerOrganisation({ nom: `Existant ${s}`, proprietaireId: existant.id, par: admin });
    expect(r.invitation).toBeUndefined();
    expect(await envoyerAvis({ organizationId: r.organizationId, organisation: `Existant ${s}`, nom: "Existant", courriel: existant.email }, admin)).toBe(true);
    expect(await statutInvitation(r.organizationId)).toBeNull();
    expect(await prismaPourOrg(prisma, r.organizationId).jetonActivation.count()).toBe(0);
    expect((await prisma.membership.findUniqueOrThrow({ where: { userId_organizationId: { userId: existant.id, organizationId: r.organizationId } } })).role).toBe("ADMIN");
    expect((await journalOrganisation(r.organizationId)).some((l) => /Avis envoyé/.test(l.summary))).toBe(true);
    expect(await renvoyerInvitation(r.organizationId, admin)).toEqual({ ok: false, error: expect.stringMatching(/Aucune invitation/) });
  });

  it("courriel déjà pris (course) : création refusée, rien de créé ; opératrice : renvoi refusé", async () => {
    const avant = await prisma.organization.count();
    await expect(creerOrganisation({ nom: `Doublon ${s}`, nouveauProprietaire: { courriel: `rose-${s}@test.local`, nom: "X" }, par: admin })).rejects.toThrow(/déjà celui d'un compte/);
    expect(await prisma.organization.count()).toBe(avant);
    expect(await renvoyerInvitation(A, admin)).toEqual({ ok: false, error: "Organisation introuvable." });
  });
});
