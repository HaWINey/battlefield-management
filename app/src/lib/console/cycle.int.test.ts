/**
 * Module 13 R15 / R17 — cycle de vie d'une entreprise, sur base JETABLE (scripts/tests-integration.sh) :
 *  - suspension : statut, journal (plateforme + entreprise), jobs laissés en attente, pages publiques et liens refusés,
 *    connecteur MCP refusé, données intactes, réactivation en un clic ; l'opératrice jamais suspendue ;
 *  - fermeture : export COMPLET et UNIQUEMENT de l'entreprise (une table par modèle scopé, fichiers), téléchargement
 *    par le propriétaire (mot de passe), échéance qui ne supprime rien, suppression refusée sans confirmation, refusée
 *    pour Exemple, puis suppression effective qui ne touche AUCUNE autre organisation (comptes par table, RLS, fichiers).
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import unzipper from "unzipper";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// tools/list du connecteur charge le pont (actions serveur → lib/session → @/auth → next-auth, introuvable hors de Next) :
// même mock que les autres tests d'intégration qui touchent des actions. Aucune session ici.
vi.mock("@/auth", () => ({ auth: async () => null, authBrut: async () => null }));
import { Prisma, PrismaClient, type ScheduledJob } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg, ORG_SCOPED_MODELS } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { creerOrganisation } from "@/lib/organisation/creation";
import { CHART_ACCOUNTS } from "@/lib/accounting/chart";
import { fabriquerJeu, MARQUEUR_A, type Jeu } from "@/lib/organisation/jeu-isolation";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { emettreJeton, invitationDuJeton } from "@/lib/organisation/invitation";
import { jetonDEntrepriseBloquee } from "@/lib/organisation/jeton-bloque";
import { exigerOrganisationDisponible, OrganisationIndisponible, organisationDisponible, viderCacheStatut } from "@/lib/organisation/statut";
import { organisationsActives } from "@/lib/organisation/taches";
import { jetonExport, traiterExportOrganisation, verifierJetonExport } from "@/lib/organisation/export";
import { purgerOrganisation, tablesAvecOrganisation } from "@/lib/organisation/suppression";
import { reserverJobsDus } from "@/lib/jobs/reservation";
import { handle } from "@/lib/mcp/serveur";
import { stockage } from "@/lib/storage";
import { GET as fichierMarque } from "@/app/api/marque/[org]/[fichier]/route";
import { POST as telechargerExport } from "@/app/api/public/export/[id]/route";
import { CycleRefuse, fermer, reactiver, supprimerEntreprise, suspendre, traiterEcheanceSuppression } from "./cycle";
import { OperationRefusee, modifierGeneral } from "./entreprises";

const A = ORG_OPERATEUR_ID;
const s = Date.now().toString(36);
let B = "";
let C = "";
const admin = { id: "", name: "L'admin cycle", email: "", platformRole: "SUPER_ADMIN" as const };
let proprioB = { id: "", email: "" };
let proprioC = "";
let jeu: Jeu;
let dossier = "";
const ancienUpload = process.env.UPLOAD_DIR;
const MDP = "mot-de-passe-du-proprietaire";
let lecture: PrismaClient;
const ROLE = "t_cycle_lecture";

const db = (org: string) => prismaPourOrg(prisma, org);

/** Lignes par table (toutes organisations SAUF `sauf`) — preuve qu'une suppression ne touche rien d'autre. */
async function comptesHors(sauf: string): Promise<Record<string, number>> {
  const r: Record<string, number> = {};
  for (const t of await tablesAvecOrganisation()) {
    const [x] = await prismaPlateforme.$queryRaw<{ n: bigint }[]>(Prisma.sql`SELECT count(*)::bigint AS n FROM ${Prisma.raw(`"${t}"`)} WHERE "organizationId" <> ${sauf}`);
    r[t] = Number(x.n);
  }
  return r;
}
async function comptesDe(org: string): Promise<Record<string, number>> {
  const r: Record<string, number> = {};
  for (const t of await tablesAvecOrganisation()) {
    const [x] = await prismaPlateforme.$queryRaw<{ n: bigint }[]>(Prisma.sql`SELECT count(*)::bigint AS n FROM ${Prisma.raw(`"${t}"`)} WHERE "organizationId" = ${org}`);
    r[t] = Number(x.n);
  }
  return r;
}
/** Ce que voit un rôle NON propriétaire (RLS) avec app.org_id = org, table par table. */
async function vuParRls(org: string): Promise<Record<string, number>> {
  const r: Record<string, number> = {};
  for (const t of await tablesAvecOrganisation()) {
    const [, x] = await lecture.$transaction([
      lecture.$executeRawUnsafe(`SELECT set_config('app.org_id', '${org}', true)`),
      lecture.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM "${t}"`),
    ]);
    r[t] = Number(x[0].n);
  }
  return r;
}

async function jobsDe(org: string, type: string) {
  return db(org).scheduledJob.findMany({ where: { type } });
}

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  process.env.AUTH_SECRET ??= "secret-de-test-cycle";
  dossier = await mkdtemp(path.join(tmpdir(), "cycle-"));
  process.env.UPLOAD_DIR = dossier;
  if ((await prisma.accountTemplate.count()) === 0) {
    await prisma.accountTemplate.createMany({
      data: CHART_ACCOUNTS.map((a) => ({ numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true })),
      skipDuplicates: true,
    });
  }
  const u = await prisma.user.create({ data: { email: `cycle-admin-${s}@test.local`, name: admin.name, passwordHash: "x", role: "SUPERADMIN", memberships: { create: [{ organizationId: A, role: "SUPERADMIN" }] } } });
  admin.id = u.id;
  admin.email = u.email;
  const pb = await prisma.user.create({ data: { email: `cycle-b-${s}@test.local`, name: "Propriétaire B", passwordHash: await bcrypt.hash(MDP, 4), role: "ADMIN" } });
  proprioB = { id: pb.id, email: pb.email };
  proprioC = (await prisma.user.create({ data: { email: `cycle-c-${s}@test.local`, name: "Propriétaire C", passwordHash: "x", role: "ADMIN" } })).id;
  B = (await creerOrganisation({ nom: `Cycle B ${s}`, proprietaireId: pb.id, par: admin })).organizationId;
  C = (await creerOrganisation({ nom: `Cycle C ${s}`, proprietaireId: proprioC, par: admin })).organizationId;
  // Une ligne de CHAQUE modèle scopé dans C (marquée MARQUEUR_A) et dans B.
  jeu = await fabriquerJeu(prisma, { A: C, B }, { [C]: proprioC, [B]: pb.id });
  expect(jeu.echecs).toEqual([]);
  // Une écriture COMPTABILISÉE dans B (journal immuable) : la suppression doit quand même passer, sans toucher C.
  await prismaPlateforme.$executeRaw`UPDATE "JournalEntry" SET statut = 'COMPTABILISE' WHERE "organizationId" = ${B}`;
  await stockage(B).put(`${B}/documents/devis-b.txt`, Buffer.from("contenu de B"), "text/plain");
  await stockage(B).put(`${B}/.thumbs/devis-b.jpg`, Buffer.from("cache"), "image/jpeg");
  await stockage(C).put(`${C}/documents/devis-c.txt`, Buffer.from(`contenu de C ${MARQUEUR_A}`), "text/plain");
  // Rôle de lecture non propriétaire (comme mcp_readonly / crm_app) pour vérifier la RLS.
  await prismaPlateforme.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ROLE}') THEN CREATE ROLE ${ROLE}; END IF; END $$`);
  await prismaPlateforme.$executeRawUnsafe(`ALTER ROLE ${ROLE} WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD 'cycle-lecture'`);
  await prismaPlateforme.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${ROLE}`);
  await prismaPlateforme.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${ROLE}`);
  const url = new URL(process.env.DATABASE_URL!);
  url.username = ROLE;
  url.password = "cycle-lecture";
  url.searchParams.set("connection_limit", "2");
  lecture = new PrismaClient({ datasourceUrl: url.toString() });
}, 180_000);

afterAll(async () => {
  // C (jeu d'isolation fabriqué : valeurs uniques déterministes) est purgée elle aussi : rien ne reste pour les autres
  // tests (isolation-modeles fabrique le même jeu dans org_principale).
  if (C) {
    await prisma.organization.update({ where: { id: C }, data: { statut: "FERMEE" } }).catch(() => undefined);
    await purgerOrganisation(C).catch(() => undefined);
  }
  process.env.UPLOAD_DIR = ancienUpload;
  await rm(dossier, { recursive: true, force: true }).catch(() => undefined);
  await lecture?.$disconnect();
  await prisma.$disconnect();
});

describe("R15 — suspension", () => {
  it("l'organisation opératrice ne peut JAMAIS être suspendue ni fermée (garde serveur), ni par la fiche Général", async () => {
    await expect(suspendre(admin, A, "essai")).rejects.toBeInstanceOf(CycleRefuse);
    await expect(fermer(admin, A, "essai")).rejects.toBeInstanceOf(CycleRefuse);
    await expect(supprimerEntreprise(admin, A, "Exemple")).rejects.toBeInstanceOf(CycleRefuse);
    await expect(modifierGeneral(admin, A, { statut: "SUSPENDUE", finEssaiLe: "", notesInternes: "" })).rejects.toBeInstanceOf(OperationRefusee);
    // La fiche Général ne suspend pas une autre entreprise non plus (onglet Cycle de vie).
    await expect(modifierGeneral(admin, B, { statut: "SUSPENDUE", finEssaiLe: "", notesInternes: "" })).rejects.toBeInstanceOf(OperationRefusee);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: A } })).statut).toBe("ACTIVE");
  });

  it("suspendre : motif requis ; statut, journal de la plateforme ET de l'entreprise", async () => {
    await expect(suspendre(admin, B, "")).rejects.toBeInstanceOf(CycleRefuse);
    const avant = await comptesDe(B);
    await suspendre(admin, B, "Contenu à vérifier");
    const o = await prisma.organization.findUniqueOrThrow({ where: { id: B } });
    expect(o).toEqual(expect.objectContaining({ statut: "SUSPENDUE", statutAvantSuspension: "ACTIVE", motifSuspension: "Contenu à vérifier" }));
    expect(await prisma.platformAccessLog.count({ where: { orgCibleId: B, action: "SUSPENSION" } })).toBe(1);
    expect(await db(B).auditLog.count({ where: { summary: { contains: "suspendue par la plateforme" } } })).toBe(1);
    // Données intactes (seul le journal de l'entreprise a une ligne de plus).
    const apres = await comptesDe(B);
    expect({ ...apres, AuditLog: apres.AuditLog - 1 }).toEqual(avant);
  });

  it("session et entrées : l'entreprise est refusée, C et Exemple non", async () => {
    expect(await organisationDisponible(B)).toBe(false);
    expect(await organisationDisponible(C)).toBe(true);
    expect(await organisationDisponible(A)).toBe(true);
    await expect(exigerOrganisationDisponible(B)).rejects.toBeInstanceOf(OrganisationIndisponible);
    // Tâches périodiques : B n'y est plus.
    const actives = await organisationsActives();
    expect(actives).not.toContain(B);
    expect(actives).toContain(C);
    expect(actives[0]).toBe(A);
  });

  it("jobs : ceux de B restent PENDING (jamais FAILED), ceux de C sont pris", async () => {
    const vieux = new Date("2000-01-01T00:00:00Z");
    const jb = await db(B).scheduledJob.create({ data: { organizationId: B, type: "SEND_SMS", runAt: vieux, payload: { cycle: s } } });
    const jc = await db(C).scheduledJob.create({ data: { organizationId: C, type: "SEND_SMS", runAt: vieux, payload: { cycle: s } } });
    const pris = await reserverJobsDus(100, new Date("2000-01-02T00:00:00Z"));
    expect(pris.map((j) => j.id)).toContain(jc.id);
    expect(pris.map((j) => j.id)).not.toContain(jb.id);
    expect((await db(B).scheduledJob.findUniqueOrThrow({ where: { id: jb.id } })).status).toBe("PENDING");
    await db(C).scheduledJob.update({ where: { id: jc.id }, data: { status: "CANCELLED" } });
  });

  it("pages publiques : rendu « indisponible » au lieu de la page ; liens d'invitation refusés", async () => {
    const clientB = jeu.B.get("Client")!.ligne.id as string;
    const clientC = jeu.A.get("Client")!.ligne.id as string;
    let appele = false;
    const r = await dansOrgDeLigne("Client", "id", clientB, async () => { appele = true; return "page"; }, () => "indisponible");
    expect(r).toBe("indisponible");
    expect(appele).toBe(false);
    await expect(dansOrgDeLigne("Client", "id", clientB, async () => "page")).rejects.toBeInstanceOf(OrganisationIndisponible);
    expect(await dansOrgDeLigne("Client", "id", clientC, async () => "page", () => "indisponible")).toBe("page");
    // Fichiers publics de la marque : 503.
    const rep = await fichierMarque(new Request("http://x/"), { params: { org: B, fichier: "logo" } });
    expect(rep.status).toBe(503);
    // Lien d'invitation (JetonActivation) de B : invalide et signalé « indisponible ».
    const invite = await prisma.user.create({ data: { email: `cycle-inv-${s}@test.local`, name: "Invité B", passwordHash: "x", role: "OFFICE", memberships: { create: [{ organizationId: B, role: "OFFICE" }] } } });
    const { jeton } = await db(B).$transaction((tx) => emettreJeton(tx as unknown as PrismaClient, B, invite.id));
    expect(await invitationDuJeton(jeton)).toBeNull();
    expect(await jetonDEntrepriseBloquee(jeton)).toBe(true);
  });

  it("connecteur MCP de B refusé ; celui de C répond", async () => {
    const rb = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" } as never, false, { mode: "oauth", userId: proprioB.id, nom: "B", orgId: B })) as { error?: { code: number } };
    expect(rb.error?.code).toBe(-32004);
    const rc = (await handle({ jsonrpc: "2.0", id: 2, method: "tools/list" } as never, false, { mode: "oauth", userId: proprioC, nom: "C", orgId: C })) as { result?: unknown };
    expect(rc.result).toBeTruthy();
  });

  it("réactivation en un clic : statut d'avant, jobs repris, entrées rouvertes", async () => {
    expect(await reactiver(admin, B)).toBe("ACTIVE");
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: B } })).statut).toBe("ACTIVE");
    expect(await organisationDisponible(B)).toBe(true);
    expect(await prisma.platformAccessLog.count({ where: { orgCibleId: B, action: "REACTIVATION" } })).toBe(1);
    const pris = await reserverJobsDus(100, new Date("2000-01-02T00:00:00Z"));
    const jb = pris.find((j) => j.organizationId === B);
    expect(jb).toBeTruthy();
    await db(B).scheduledJob.update({ where: { id: jb!.id }, data: { status: "CANCELLED" } });
    await expect(reactiver(admin, B)).rejects.toBeInstanceOf(CycleRefuse);
  });
});

describe("R17 — fermeture, export, suppression", () => {
  let exportId = "";
  let cheminZip = "";

  it("fermer : statut FERMEE (= bloquée), export demandé, suppression PLANIFIÉE à 30 jours", async () => {
    const maintenant = new Date();
    const r = await fermer(admin, B, "Fin de l'essai", maintenant);
    exportId = r.exportId;
    expect(r.suppressionPrevueLe.getTime() - maintenant.getTime()).toBe(30 * 86_400_000);
    const o = await prisma.organization.findUniqueOrThrow({ where: { id: B } });
    expect(o).toEqual(expect.objectContaining({ statut: "FERMEE", statutAvantSuspension: "ACTIVE" }));
    expect(await organisationDisponible(B)).toBe(false);
    expect((await jobsDe(B, "EXPORT_ORGANISATION")).length).toBe(1);
    expect((await jobsDe(B, "ECHEANCE_SUPPRESSION"))[0].runAt.getTime()).toBe(r.suppressionPrevueLe.getTime());
    expect(await prisma.platformAccessLog.count({ where: { orgCibleId: B, action: "FERMETURE" } })).toBe(1);
  });

  it("les jobs du cycle de vie passent pour une entreprise fermée ; les autres restent en attente", async () => {
    const vieux = new Date("2000-01-01T00:00:00Z");
    const [exp] = await jobsDe(B, "EXPORT_ORGANISATION");
    await db(B).scheduledJob.update({ where: { id: exp.id }, data: { runAt: vieux } });
    const autre = await db(B).scheduledJob.create({ data: { organizationId: B, type: "SEND_SMS", runAt: vieux, payload: {} } });
    const pris = await reserverJobsDus(100, new Date("2000-01-02T00:00:00Z"));
    expect(pris.map((j) => j.id)).toContain(exp.id);
    expect(pris.map((j) => j.id)).not.toContain(autre.id);
    await db(B).scheduledJob.update({ where: { id: autre.id }, data: { status: "CANCELLED" } });
  });

  it("export : COMPLET (chaque table, fichiers) et UNIQUEMENT de B", async () => {
    const [job] = await jobsDe(B, "EXPORT_ORGANISATION");
    await avecOrganisation(B, () => traiterExportOrganisation(job as ScheduledJob));
    const e = await db(B).exportOrganisation.findUniqueOrThrow({ where: { id: exportId } });
    expect(e.statut).toBe("PRET");
    expect(e.cle).toBe(`${B}/.exports/${exportId}.zip`);
    expect(e.expireLe!.getTime() - e.termineLe!.getTime()).toBeLessThan(7 * 86_400_000 + 60_000);
    expect((await jobsDe(B, "EXPIRATION_EXPORT")).length).toBe(1);
    const local = await stockage(B).versFichierLocal(e.cle!);
    cheminZip = path.join(dossier, "copie.zip");
    await (await import("node:fs/promises")).copyFile(local.chemin, cheminZip);
    await local.nettoyer();
    const zip = await unzipper.Open.file(cheminZip);
    const noms = new Set(zip.files.map((f) => f.path));
    for (const m of ORG_SCOPED_MODELS) {
      expect(noms.has(`json/${m}.json`), m).toBe(true);
      expect(noms.has(`csv/${m}.csv`), m).toBe(true);
    }
    expect(noms.has("fichiers/documents/devis-b.txt")).toBe(true);
    expect([...noms].some((n) => n.includes(".thumbs") || n.includes(".exports"))).toBe(false);
    expect(noms.has("manifeste.json") && noms.has("membres.csv")).toBe(true);
    // Chaque ligne exportée est de B ; le nombre de lignes = celui de la base pour B (lu AVANT la fin du job).
    const manifeste = JSON.parse((await zip.files.find((f) => f.path === "manifeste.json")!.buffer()).toString());
    for (const m of ORG_SCOPED_MODELS) {
      const lignes = JSON.parse((await zip.files.find((f) => f.path === `json/${m}.json`)!.buffer()).toString()) as { organizationId: string }[];
      expect(lignes.every((l) => l.organizationId === B), m).toBe(true);
      expect(lignes.length, m).toBe(manifeste.tables[m]);
      if (m !== "ExportOrganisation" && m !== "ScheduledJob" && m !== "AuditLog" && m !== "CompteurUsage") expect(lignes.length, m).toBeGreaterThan(0);
    }
    // Rien de C (marqueur de ses lignes et de son fichier) ni de Exemple.
    const tout = Buffer.concat(await Promise.all(zip.files.map((f) => f.buffer()))).toString("utf8");
    expect(tout).not.toContain(MARQUEUR_A);
    expect(tout).not.toContain(C);
    expect(await prisma.platformAccessLog.count({ where: { orgCibleId: B, action: "EXPORT" } })).toBe(0); // fermeture : journalisée en FERMETURE
  });

  it("téléchargement par le propriétaire : lien signé + mot de passe ; refus sinon", async () => {
    const exp = Date.now() + 86_400_000;
    const j = jetonExport(exportId, proprioB.id, exp);
    expect(verifierJetonExport(exportId, j)).toEqual({ userId: proprioB.id, exp });
    const envoi = (champs: Record<string, string>) => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(champs)) fd.set(k, v);
      return telechargerExport(new Request(`http://x/api/public/export/${exportId}`, { method: "POST", body: fd }), { params: { id: exportId } });
    };
    const mauvais = await envoi({ jeton: j, courriel: proprioB.email, motDePasse: "faux" });
    expect(mauvais.status).toBe(303);
    expect(mauvais.headers.get("location")).toContain("erreur=identifiants");
    const autre = await envoi({ jeton: jetonExport(exportId, proprioC, exp), courriel: `cycle-c-${s}@test.local`, motDePasse: MDP });
    expect(autre.headers.get("location")).toContain("erreur=identifiants"); // C n'est pas propriétaire de B
    const bon = await envoi({ jeton: j, courriel: proprioB.email, motDePasse: MDP });
    expect(bon.status).toBe(200);
    expect(bon.headers.get("content-type")).toContain("zip");
    expect(Buffer.from(await bon.arrayBuffer()).equals(await readFile(cheminZip))).toBe(true);
  });

  it("l'échéance des 30 jours ne supprime RIEN (avis seulement)", async () => {
    const [ech] = await jobsDe(B, "ECHEANCE_SUPPRESSION");
    await avecOrganisation(B, () => traiterEcheanceSuppression(ech as ScheduledJob));
    expect(await prisma.organization.count({ where: { id: B } })).toBe(1);
  });

  it("suppression refusée : avant 30 jours, sans confirmation exacte, hors SUPER_ADMIN, entreprise non fermée", async () => {
    await expect(supprimerEntreprise(admin, B, `Cycle B ${s}`)).rejects.toThrow(/30 jours/);
    await prisma.organization.update({ where: { id: B }, data: { suppressionPrevueLe: new Date(Date.now() - 1000) } });
    await expect(supprimerEntreprise(admin, B, undefined)).rejects.toThrow(/nom exact/);
    await expect(supprimerEntreprise(admin, B, "Cycle B")).rejects.toThrow(/nom exact/);
    await expect(supprimerEntreprise({ ...admin, platformRole: "SUPPORT" as never }, B, `Cycle B ${s}`)).rejects.toThrow(/super-administrateur/);
    await expect(supprimerEntreprise(admin, C, `Cycle C ${s}`)).rejects.toThrow(/fermée/);
    expect(await prisma.organization.count({ where: { id: B } })).toBe(1);
  });

  it("suppression confirmée : B disparaît entièrement ; C et Exemple intactes (tables, RLS, fichiers, comptes)", async () => {
    const autresAvant = await comptesHors(B);
    const rlsCAvant = await vuParRls(C);
    const rlsAAvant = await vuParRls(A);
    expect(Object.values(await comptesDe(B)).reduce((a, b) => a + b, 0)).toBeGreaterThan(ORG_SCOPED_MODELS.length);

    const bilan = await supprimerEntreprise(admin, B, `Cycle B ${s}`);
    expect(bilan.fichiersEffaces).toBe(true);
    viderCacheStatut();

    expect(await prisma.organization.count({ where: { id: B } })).toBe(0);
    expect(Object.entries(await comptesDe(B)).filter(([, n]) => n > 0)).toEqual([]);
    expect(await comptesHors(B)).toEqual(autresAvant);
    expect(await vuParRls(C)).toEqual(rlsCAvant);
    expect(await vuParRls(A)).toEqual(rlsAAvant);
    // RLS toujours en place sur chaque table d'organisation.
    const sansRls = await prismaPlateforme.$queryRaw<{ t: string }[]>`
      SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY(${await tablesAvecOrganisation()}) AND NOT c.relrowsecurity`;
    expect(sansRls).toEqual([]);
    // Fichiers : ceux de B effacés (export compris), ceux de C intacts.
    expect(await stockage(C).exists(`${C}/documents/devis-c.txt`)).toBe(true);
    expect(await stockage(B, { sansQuota: true }).exists(`${B}/documents/devis-b.txt`)).toBe(false);
    // Comptes : le propriétaire de B (seulement membre de B) anonymisé ; ceux de C et de Exemple intacts.
    const pb = await prisma.user.findUniqueOrThrow({ where: { id: proprioB.id } });
    expect(pb).toEqual(expect.objectContaining({ active: false, name: "Compte supprimé" }));
    expect(pb.email).not.toContain("cycle-b");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: proprioC } })).active).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).active).toBe(true);
    // Trace immuable de la plateforme.
    expect(await prisma.platformAccessLog.count({ where: { orgCibleId: B, action: { in: ["SUPPRESSION_DEMANDEE", "SUPPRESSION"] } } })).toBe(2);
    // Exemple toujours active, C aussi.
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: A } })).statut).toBe("ACTIVE");
    expect(await organisationDisponible(C)).toBe(true);
  });
});
