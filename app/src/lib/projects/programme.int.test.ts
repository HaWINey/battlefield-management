import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/** Programme de chantier sur base JETABLE : canal du chantier, mentions, texto de repli, sous-traitants jamais joints ici. */
const sms = vi.hoisted(() => ({ envois: [] as { tel: string; texte: string; envoi?: { categorie: string } }[] }));
vi.mock("@/lib/sms", () => ({ startChat: vi.fn(async (tel: string, texte: string, envoi?: { categorie: string }) => { sms.envois.push({ tel, texte, envoi }); return { chatGuid: tel, providerId: "x" }; }) }));
vi.mock("@/lib/chat/push", () => ({ notifierPush: vi.fn(async () => undefined) }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { envoyerProgrammeTextos, moyenDe, programmeDuJour, publierProgramme } from "./programme";
import { creerOrganisationTest, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_programme";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
const JOUR = "2030-06-04";
const jour = (j: string) => new Date(`${j}T00:00:00.000Z`);
let t: OrgTest;
let projectId: string;

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Programme test");
  await prisma.membership.create({ data: { userId: t.userId, organizationId: ORG, role: "ADMIN" } }).catch(() => undefined);
  const client = await t.db.client.create({ data: { organizationId: ORG, name: "Cliente" } });
  const p = await t.db.project.create({ data: { organizationId: ORG, name: "Cuisine Tremblay", clientId: client.id, status: "PLANIFIE", address: "12 rue des Érables", city: "Québec", responsableId: t.userId, dateDebut: jour("2030-06-03"), dateFin: jour("2030-06-05") } });
  projectId = p.id;
  const sansCompte = await t.db.resource.create({ data: { organizationId: ORG, nom: "Julie Sanscompte", type: "EMPLOYE", telephone: "4185550123" } });
  const sansRien = await t.db.resource.create({ data: { organizationId: ORG, nom: "Isaac Sansrien", type: "EMPLOYE" } });
  const st = await t.db.sousTraitant.create({ data: { organizationId: ORG, nom: "Plomberie Secrète", specialite: "plomberie", phone: "4185550199" } as never });
  const t1 = await t.db.scheduleTask.create({ data: { organizationId: ORG, projectId, nom: "Démolition des armoires", dateDebut: jour("2030-06-03"), dateFin: jour("2030-06-04"), dureeJours: 2, assignedToUserId: t.userId } });
  await t.db.taskAssignment.createMany({ data: [{ organizationId: ORG, taskId: t1.id, resourceId: sansCompte.id }, { organizationId: ORG, taskId: t1.id, resourceId: sansRien.id }] });
  await t.db.scheduleTask.create({ data: { organizationId: ORG, projectId, nom: "Plomberie brute", dateDebut: jour(JOUR), dateFin: jour(JOUR), dureeJours: 1, sousTraitantId: st.id } });
  await t.db.scheduleTask.create({ data: { organizationId: ORG, projectId, nom: "Tâche d'un autre jour", dateDebut: jour("2030-06-10"), dateFin: jour("2030-06-10"), dureeJours: 1, assignedToUserId: t.userId } });
}, 60_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("programme de chantier", () => {
  it("regroupe par personne les tâches actives ce jour-là et dit par où joindre chacun", async () => {
    const d = await programmeDuJour(JOUR, { projectId });
    expect(d.map((x) => `${x.nom}:${x.type}:${moyenDe(x)}`).sort()).toEqual(["Isaac Sansrien:EMPLOYE:aucun", "Julie Sanscompte:EMPLOYE:texto", "Plomberie Secrète:SOUS_TRAITANT:texto", "Responsable:EMPLOYE:chat"]);
    expect(d.find((x) => x.nom === "Responsable")!.chantiers[0]).toMatchObject({ projet: "Cuisine Tremblay", adresse: "12 rue des Érables, Québec", taches: ["Démolition des armoires"] });
    expect(JSON.stringify(d)).not.toContain("Tâche d'un autre jour");
    // L1-06 : le sous-traitant voit le nom NEUTRE, jamais le nom du projet (= nom du client).
    const st = d.find((x) => x.type === "SOUS_TRAITANT")!;
    expect(st.chantiers[0].projet).toBe(`Chantier ${projectId.slice(-6).toUpperCase()} · Québec`);
    expect(JSON.stringify(st)).not.toContain("Tremblay");
    expect(await programmeDuJour("2030-07-01", { projectId })).toEqual([]);
  });

  it("publier : canal du chantier créé une seule fois, employé mentionné, texto à l'employé sans compte, rien au sous-traitant", async () => {
    sms.envois.length = 0;
    const r = await publierProgramme(JOUR, { projectId, auteurId: null });
    expect(r.canaux).toHaveLength(1);
    expect(r.canaux[0]).toMatchObject({ projet: "Cuisine Tremblay", canal: "cuisine-tremblay", cree: true });
    expect(r.textos).toEqual(["Julie Sanscompte"]);
    expect(r.sansMoyen).toEqual(["Isaac Sansrien"]);
    expect(sms.envois.map((e) => e.tel)).toEqual(["4185550123"]);
    expect(sms.envois[0].envoi?.categorie).toBe("INTERNE");
    const p = await t.db.project.findUniqueOrThrow({ where: { id: projectId }, select: { chatCanalId: true } });
    const msgs = await t.db.chatMessage.findMany({ where: { canalId: p.chatCanalId! }, include: { mentions: true } });
    expect(msgs).toHaveLength(1);
    expect(msgs[0].texte).toContain(`<@${t.userId}> : Démolition des armoires`);
    expect(msgs[0].texte).toContain("Plomberie Secrète (sous-traitant) : Plomberie brute");
    expect(msgs[0].mentions.map((m) => m.userId)).toEqual([t.userId]);
    expect(await t.db.chatMembre.count({ where: { canalId: p.chatCanalId!, userId: t.userId } })).toBe(1);
    // 2e publication : même canal.
    const r2 = await publierProgramme(JOUR, { projectId, auteurId: t.userId });
    expect(r2.canaux[0]).toMatchObject({ cree: false, canal: "cuisine-tremblay" });
    expect(await t.db.chatCanal.count({ where: { nom: { startsWith: "cuisine-tremblay" } } })).toBe(1);
  });

  it("le texto aux sous-traitants est un envoi à part (celui que l'approbation exécute), sans prix", async () => {
    sms.envois.length = 0;
    const r = await envoyerProgrammeTextos(JOUR, "SOUS_TRAITANT", { projectId });
    expect(r.envoyes).toEqual(["Plomberie Secrète"]);
    expect(sms.envois[0].envoi?.categorie).toBe("PARTENAIRE");
    expect(sms.envois[0].texte).toContain("Plomberie brute");
    expect(sms.envois[0].texte).toMatch(/\/portail$/m);
    expect(sms.envois[0].texte).not.toMatch(/\$/);
    expect(sms.envois[0].texte).toContain(`• Chantier ${projectId.slice(-6).toUpperCase()} · Québec — 12 rue des Érables, Québec`);
    expect(sms.envois[0].texte).not.toContain("Tremblay");
  });
});
