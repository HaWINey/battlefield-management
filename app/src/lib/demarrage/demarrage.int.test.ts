/**
 * Module 13 R14 (assistant de démarrage) et R26 (rétroaction), sur base JETABLE : progression par organisation, jamais
 * pour Exemple ; invitation d'un employé (généralisation de l'invitation du propriétaire) ; import CSV de clients isolé ;
 * signalements rangés dans l'organisation de leur auteur, listés dans la console, statut changé seulement dans la bonne
 * organisation.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { creerOrganisation } from "@/lib/organisation/creation";
import { CHART_ACCOUNTS } from "@/lib/accounting/chart";
import { accepterInvitation, invitationDuJeton, InvitationRefusee, inviterMembre, lienInvitation } from "@/lib/organisation/invitation";
import { stockage } from "@/lib/storage";
import { changerStatutRetroaction, creerRetroaction, listerRetroactions, RetroactionRefusee } from "@/lib/retroaction/retroaction";
import { CLE_DEMARRAGE, lireEtat, marquerEtape, marquerVu, rappelDemarrage } from "./etat";
import { importerClients } from "./import-clients";

const A = ORG_OPERATEUR_ID;
const s = Date.now().toString(36);
let B = "";
let C = "";
let proprioB = "";
let dossier = "";
const ancien = process.env.UPLOAD_DIR;
const par = { id: "", name: "Propriétaire B" };

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "demarrage-"));
  process.env.UPLOAD_DIR = dossier;
  if ((await prisma.accountTemplate.count()) === 0) {
    await prisma.accountTemplate.createMany({
      data: CHART_ACCOUNTS.map((a) => ({ numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true })),
      skipDuplicates: true,
    });
  }
  proprioB = (await prisma.user.create({ data: { email: `dem-b-${s}@test.local`, name: "Propriétaire B", passwordHash: "x", role: "ADMIN" } })).id;
  par.id = proprioB;
  const pc = (await prisma.user.create({ data: { email: `dem-c-${s}@test.local`, name: "Propriétaire C", passwordHash: "x", role: "ADMIN" } })).id;
  B = (await creerOrganisation({ nom: `Démarrage B ${s}`, proprietaireId: proprioB, par })).organizationId;
  C = (await creerOrganisation({ nom: `Démarrage C ${s}`, proprietaireId: pc, par: { id: pc } })).organizationId;
}, 120_000);

afterAll(async () => {
  process.env.UPLOAD_DIR = ancien;
  await rm(dossier, { recursive: true, force: true }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("R14 — assistant de démarrage", () => {
  it("jamais pour Exemple : aucun rappel, aucune écriture", async () => {
    expect(await rappelDemarrage({ id: proprioB, role: "ADMIN", orgId: A })).toBeNull();
    await expect(marquerEtape(A, "infos", "fait")).rejects.toThrow();
    expect(await prismaPourOrg(prisma, A).appSetting.count({ where: { key: CLE_DEMARRAGE } })).toBe(0);
  });

  it("premier login du propriétaire → assistant ; progression reprenable, étape passée, puis terminé", async () => {
    const u = { id: proprioB, role: "ADMIN", orgId: B };
    expect(await rappelDemarrage(u)).toEqual(expect.objectContaining({ premiereFois: true }));
    await marquerVu(B);
    expect(await rappelDemarrage(u)).toEqual(expect.objectContaining({ premiereFois: false }));
    await marquerEtape(B, "infos", "fait");
    await marquerEtape(B, "marque", "passe");
    await marquerEtape(B, "infos", "passe"); // « fait » ne redevient pas « passé »
    expect((await lireEtat(B)).etapes).toEqual({ infos: "fait", marque: "passe" });
    expect((await lireEtat(C)).etapes).toEqual({}); // isolé par organisation
    for (const e of ["equipe", "clients", "finances"] as const) await marquerEtape(B, e, "passe");
    expect((await lireEtat(B)).termineLe).toBeTruthy();
    expect(await rappelDemarrage(u)).toBeNull();
    // Un employé (non ADMIN) ne voit pas l'assistant.
    expect(await rappelDemarrage({ id: proprioB, role: "OFFICE", orgId: B })).toBeNull();
  });

  it("inviter l'équipe : compte + Membership dans B seulement, lien à usage unique (rôle employé)", async () => {
    const r = await inviterMembre(B, { nom: "Léa Employée", courriel: `dem-lea-${s}@test.local`, role: "OFFICE" }, par);
    expect(r.statut).toBe("invite");
    expect(await prisma.membership.findMany({ where: { userId: r.userId }, select: { organizationId: true, role: true } })).toEqual([{ organizationId: B, role: "OFFICE" }]);
    const j = await prismaPourOrg(prisma, B).jetonActivation.findFirstOrThrow({ where: { userId: r.userId } });
    expect(j.utiliseLe).toBeNull();
    await expect(inviterMembre(B, { nom: "Léa", courriel: `dem-lea-${s}@test.local`, role: "OFFICE" }, par)).rejects.toBeInstanceOf(InvitationRefusee);
    await expect(inviterMembre(B, { nom: "X", courriel: `dem-x-${s}@test.local`, role: "SUPERADMIN" }, par)).rejects.toBeInstanceOf(InvitationRefusee);
    await expect(inviterMembre(A, { nom: "X", courriel: `dem-y-${s}@test.local`, role: "OFFICE" }, par)).rejects.toBeInstanceOf(InvitationRefusee);
    expect(lienInvitation("abc")).toContain("/invitation/abc");
  });

  it("l'invitation généralisée accepte un employé (rôle conservé) et se consomme une fois", async () => {
    const r = await inviterMembre(B, { nom: "Marc Terrain", courriel: `dem-marc-${s}@test.local`, role: "FIELD" }, par);
    // Jeton en clair inconnu (seule l'empreinte est gardée) : on en émet un nouveau pour le test.
    const { emettreJeton } = await import("@/lib/organisation/invitation");
    const { jeton } = await prismaPourOrg(prisma, B).$transaction((tx) => emettreJeton(tx as never, B, r.userId));
    expect(await invitationDuJeton(jeton)).toEqual(expect.objectContaining({ userId: r.userId, organizationId: B, role: "FIELD" }));
    expect(await accepterInvitation(jeton, "un-mot-de-passe-long", "un-mot-de-passe-long")).toEqual(expect.objectContaining({ ok: true }));
    expect(await invitationDuJeton(jeton)).toBeNull();
  });

  it("import CSV de clients : dans B seulement, doublons de courriel ignorés", async () => {
    const csv = `nom;courriel;ville\nClient Un;un-${s}@exemple.com;Québec\nClient Deux;deux-${s}@exemple.com;Lévis\nDoublon;UN-${s}@exemple.com;\n`;
    const r = await importerClients(B, csv);
    expect(r).toEqual(expect.objectContaining({ crees: 2, doublons: 1 }));
    const r2 = await importerClients(B, csv);
    expect(r2.crees).toBe(0);
    expect(await prismaPourOrg(prisma, B).client.count({ where: { email: { contains: s } } })).toBe(2);
    expect(await prismaPourOrg(prisma, C).client.count({ where: { email: { contains: s } } })).toBe(0);
    expect(await prismaPourOrg(prisma, A).client.count({ where: { email: { contains: s } } })).toBe(0);
  });
});

describe("R26 — rétroaction", () => {
  let fb = "";
  let fa = "";
  it("signalement rangé dans l'organisation de son auteur, capture dans SON espace (Exemple : racine)", async () => {
    fb = await creerRetroaction(B, { id: proprioB, name: "Propriétaire B" }, { message: "Le bouton ne marche pas", url: "https://ailleurs.invalid/devis/1?x=2", capture: { nom: "c.png", type: "image/png", contenu: Buffer.from("png") } });
    fa = await creerRetroaction(A, { id: proprioB, name: "Employé de Exemple" }, { message: "Petit souci", url: "/dashboard", capture: null });
    const lb = await prismaPourOrg(prisma, B).feedback.findUniqueOrThrow({ where: { id: fb } });
    expect(lb).toEqual(expect.objectContaining({ organizationId: B, url: "/devis/1?x=2", statut: "NOUVEAU", captureType: "image/png" }));
    expect(lb.captureCle!.startsWith(`${B}/retroaction/`)).toBe(true);
    expect(await stockage(B).exists(lb.captureCle!)).toBe(true);
    expect(await prismaPourOrg(prisma, C).feedback.count()).toBe(0);
    await expect(creerRetroaction(B, { id: proprioB }, { message: "x", url: "/" })).rejects.toBeInstanceOf(RetroactionRefusee);
    await expect(creerRetroaction(B, { id: proprioB }, { message: "valide", url: "/", capture: { nom: "a.svg", type: "image/svg+xml", contenu: Buffer.from("<svg/>") } })).rejects.toBeInstanceOf(RetroactionRefusee);
  });

  it("console : liste de toutes les organisations ; statut changé seulement dans la bonne organisation", async () => {
    const l = await listerRetroactions();
    expect(l.find((f) => f.id === fb)?.organisation).toBe(`Démarrage B ${s}`);
    expect(l.find((f) => f.id === fa)?.organizationId).toBe(A);
    await expect(changerStatutRetroaction(C, fb, "RESOLU", { id: proprioB })).rejects.toBeInstanceOf(RetroactionRefusee);
    await expect(changerStatutRetroaction(B, fb, "INVENTE", { id: proprioB })).rejects.toBeInstanceOf(RetroactionRefusee);
    expect(await changerStatutRetroaction(B, fb, "RESOLU", { id: proprioB })).toBe("RESOLU");
    expect((await listerRetroactions({ statut: "RESOLU" })).map((f) => f.id)).toContain(fb);
    expect((await listerRetroactions({ statut: "NOUVEAU" })).map((f) => f.id)).not.toContain(fb);
  });
});
