import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg, ContexteOrganisationManquant } from "@/lib/organisation/contexte";
import {
  ajouterMembres, creerCanal, envoyer, etat, marquerLu, messages, modifier, ouvrirPrive, parcourir, pastille, quitter, reagir, reglerCanal,
  rejoindre, supprimer, unMessage, ErreurChat, type Moi,
} from "./service";
import { courrielsChatNonLus } from "./courriel";
import { compterPastilles, marquerVu, nouveauDepuis } from "@/lib/pastilles";

/**
 * Étape 7, lot 1 — isolation du chat et des pastilles entre deux organisations (base jetable).
 * Exemple (org_principale, créée par la migration) et une organisation de test : les fonctions du service
 * appelées pour B ne voient rien de A.
 */
const A = "org_principale";
const B = "org_test_chat";
let a1: Moi, a2: Moi, b1: Moi, b2: Moi;
let canalA = "", messageA = "";

async function utilisateur(email: string, org: string): Promise<Moi> {
  const u = await prisma.user.create({
    data: { email, name: email.split("@")[0], passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: org, role: "ADMIN" }] } },
  });
  return { id: u.id, role: "ADMIN", orgId: org };
}

beforeAll(async () => {
  await prisma.organization.create({ data: { id: B, nom: "Entreprise de test du chat" } });
  a1 = await utilisateur("a1-chat@test.local", A);
  a2 = await utilisateur("a2-chat@test.local", A);
  b1 = await utilisateur("b1-chat@test.local", B);
  b2 = await utilisateur("b2-chat@test.local", B);
  // Données de A : #général, un canal, un message privé, une mention, des vues de pastilles.
  await etat(a1);
  canalA = await creerCanal(a1, { nom: "chantier-a", membres: [a2.id] });
  messageA = (await envoyer(a1, canalA, { texte: `Bonjour <@${a2.id}>`, fichiers: [] })).id;
  const priveA = await ouvrirPrive(a1, [a2.id]);
  await envoyer(a1, priveA, { texte: "privé A", fichiers: [] });
  await marquerVu(a1.id, "ADMIN", "leads", A);
});

afterAll(() => prisma.$disconnect());

describe("R2 — isolation du chat entre organisations (lot 1)", () => {
  it("R2 — la garde refuse une requête de chat sans organisation (vraie base)", async () => {
    await expect(prisma.chatCanal.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.vueSection.count()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    // Par le client de l'organisation : accepté, et seulement ses lignes.
    expect(await prismaPourOrg(prisma, B).chatCanal.count()).toBe(0);
    expect(await prismaPourOrg(prisma, A).chatCanal.count()).toBe(3);
  });

  it("R2 — #général de B : séparé de celui de A, avec seulement les membres de B", async () => {
    const eb = await etat(b1);
    expect(eb.canaux).toHaveLength(1);
    const general = eb.canaux[0];
    expect(general.general).toBe(true);
    expect(general.membres.sort()).toEqual([b1.id, b2.id].sort());
    expect(eb.utilisateurs.map((u) => u.id).sort()).toEqual([b1.id, b2.id].sort());
    const ea = await etat(a1);
    const generalA = ea.canaux.find((c) => c.general)!;
    expect(generalA.id).not.toBe(general.id);
    expect(generalA.membres).not.toContain(b1.id);
    expect(ea.utilisateurs.map((u) => u.id)).not.toContain(b1.id);
  });

  it("R2 — B ne lit, ne parcourt, ne rejoint aucun canal ni message de A", async () => {
    await expect(messages(b1, canalA, {})).rejects.toBeInstanceOf(ErreurChat);
    await expect(unMessage(b1, messageA)).rejects.toBeInstanceOf(ErreurChat);
    await expect(rejoindre(b1, canalA)).rejects.toBeInstanceOf(ErreurChat);
    expect((await parcourir(b1)).map((c) => c.nom)).toEqual(["général"]);
    expect(await pastille(b1)).toBe(0);
    // Un utilisateur de A ne peut pas être ajouté à un canal de B.
    await expect(creerCanal(b1, { nom: "chantier-b", membres: [a1.id] })).rejects.toBeInstanceOf(ErreurChat);
    await expect(ouvrirPrive(b1, [a2.id])).rejects.toBeInstanceOf(ErreurChat);
  });

  it("R2 — les compteurs (SQL brut) et les courriels de non-lus restent dans leur organisation", async () => {
    expect(await pastille(a2)).toBeGreaterThan(0);
    const canalB = await creerCanal(b1, { nom: "chantier-a", membres: [b2.id] }); // même nom permis dans B
    await envoyer(b1, canalB, { texte: `Salut <@${b2.id}>`, fichiers: [] });
    expect(await pastille(b2)).toBe(1);
    expect((await etat(a1)).canaux.map((c) => c.id)).not.toContain(canalB);
    // Courriels : rien de trop récent dans B ; dans 1 h, seulement les lignes de B pour B.
    const plusTard = new Date(Date.now() + 3600_000);
    const lignesB = await prismaPourOrg(prisma, B).chatMembre.findMany({ where: { courrielLe: { not: null } } });
    expect(lignesB).toHaveLength(0);
    await courrielsChatNonLus(plusTard, B).catch(() => 0); // l'envoi Gmail échoue sans jetons : sans effet ici
    const membresA = await prismaPourOrg(prisma, A).chatMembre.findMany({ where: { courrielLe: { not: null } } });
    expect(membresA).toHaveLength(0);
  });

  it("R2 — pastilles (VueSection) : une vue par organisation pour le même utilisateur", async () => {
    const vueA = await nouveauDepuis(a1.id, "ADMIN", "leads", A);
    expect(vueA).not.toBeNull();
    expect(await prismaPourOrg(prisma, B).vueSection.count({ where: { userId: a1.id } })).toBe(0);
    await compterPastilles(a1.id, "ADMIN", B); // premier passage dans B : crée ses propres vues
    const vB = await prismaPourOrg(prisma, B).vueSection.findMany({ where: { userId: a1.id } });
    expect(vB.length).toBeGreaterThan(0);
    await marquerVu(a1.id, "ADMIN", "leads", B);
    expect((await nouveauDepuis(a1.id, "ADMIN", "leads", A))?.getTime()).toBe(vueA!.getTime());
  });

  it("R2 — toutes les opérations du chat passent la garde (écritures imbriquées comprises), chacune dans son organisation", async () => {
    const c = await creerCanal(a1, { nom: "tout-faire", sujet: "essai" });
    await ajouterMembres(a1, c, [a2.id]);
    const m = await envoyer(a1, c, { texte: "premier", fichiers: [] });
    const r = await envoyer(a2, c, { texte: "réponse", parentId: m.id, fichiers: [] });
    await modifier(a1, m.id, `modifié <@${a2.id}>`);
    await reagir(a2, m.id, "👍");
    await reagir(a2, m.id, "👍"); // 2e fois : retire
    await reagir(a2, m.id, "👍");
    await marquerLu(a2, c);
    await reglerCanal(a1, c, { sujet: "nouveau sujet", sourdine: true });
    await supprimer(a2, r.id);
    const fil = await messages(a1, c, { fil: m.id });
    expect(fil.messages[0].supprime).toBe(true);
    expect((await unMessage(a1, m.id)).reactions).toEqual([{ emoji: "👍", userIds: [a2.id] }]);
    await quitter(a2, c);
    await rejoindre(a2, c);
    const db = prismaPourOrg(prisma, A);
    expect(await db.chatMention.count({ where: { messageId: m.id } })).toBe(1);
    expect(await prismaPourOrg(prisma, B).chatMessage.count({ where: { canalId: c } })).toBe(0);
    await reglerCanal(a1, c, { archiver: true });
  });
});
