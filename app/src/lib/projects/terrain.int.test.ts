import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/** Lot 6 « sur le chantier » sur base JETABLE : rapport de fin de journée, déficiences, imprévu → avenant, vue du jour. */
const alertes = vi.hoisted(() => ({ textes: [] as { texte: string; cle?: string }[] }));
vi.mock("@/lib/sms", () => ({ startChat: vi.fn(async () => ({ chatGuid: "x", providerId: "x" })), sendText: vi.fn(async () => undefined) }));
vi.mock("@/lib/chat/push", () => ({ notifierPush: vi.fn(async () => undefined) }));
vi.mock("@/lib/notify-admin", () => ({
  texterAdmin: vi.fn(async (texte: string, o: { cle?: string } = {}) => { alertes.textes.push({ texte, cle: o.cle }); }),
  texterAdminSeulement: vi.fn(async () => undefined),
  lienCrm: (c: string) => `https://crm.test${c}`,
  estContactInterne: () => false,
}));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { revenuProjet } from "./revenu";
import { jourQuebec, versJour } from "./calendrier";
import {
  ajouterDeficience, aujourdhuiSurLeChantier, changerStatutAvenant, cocherDeficience, contexteRapport, enregistrerRapport, etatTerrain,
  listerDeficiences, MESSAGE_RETOUCHES_FAITES, repousserFinProjet, signalerImprevu, supprimerDeficience,
} from "./terrain";
import { creerOrganisationTest, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_terrain";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let projectId: string;
let ouvrier: { id: string; name: string; email: string };
const responsable = () => ({ id: t.userId, name: "Responsable", email: "resp@test.local" });
const messages = async () => {
  const p = await t.db.project.findUniqueOrThrow({ where: { id: projectId }, select: { chatCanalId: true } });
  return p.chatCanalId ? t.db.chatMessage.findMany({ where: { canalId: p.chatCanalId }, orderBy: { createdAt: "asc" }, include: { mentions: true } }) : [];
};

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Terrain test");
  await prisma.membership.create({ data: { userId: t.userId, organizationId: ORG, role: "ADMIN" } }).catch(() => undefined);
  const u = await prisma.user.create({ data: { email: `ouvrier-${Date.now().toString(36)}@test.local`, name: "Maxime Ouvrier", passwordHash: "x", role: "FIELD" } });
  await prisma.membership.create({ data: { userId: u.id, organizationId: ORG, role: "FIELD" } });
  ouvrier = { id: u.id, name: u.name, email: u.email };
  const client = await t.db.client.create({ data: { organizationId: ORG, name: "Cliente" } });
  const fin = new Date(Date.UTC(2030, 5, 7)); // vendredi 7 juin 2030
  const p = await t.db.project.create({ data: { organizationId: ORG, numero: "P-T-1", name: "Salle de bain Gagnon", clientId: client.id, status: "EN_COURS", responsableId: t.userId, dateDebut: new Date(Date.UTC(2030, 5, 3)), dateFin: fin } });
  projectId = p.id;
  const res = await t.db.resource.create({ data: { organizationId: ORG, nom: "Maxime Ouvrier", type: "EMPLOYE", userId: u.id } });
  const maintenant = Date.now();
  await t.db.timeClockEntry.create({ data: { organizationId: ORG, resourceId: res.id, projectId, clockIn: new Date(maintenant - 60_000), clockOut: null } });
  await t.db.quote.create({ data: { organizationId: ORG, numero: "SOU-T-9001", status: "ACCEPTE", signedAt: new Date(), projectId, clientId: client.id, sousTotal: new Prisma.Decimal(4000), tps: new Prisma.Decimal(200), tvq: new Prisma.Decimal(399), total: new Prisma.Decimal(4599) } as never });
}, 60_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("rapport de fin de journée", () => {
  it("pré-remplit les heures pointées ; un rapport par jour (rouvrir = modifier) ; photos rattachées ; blocage = message + alerte", async () => {
    const ctx = await contexteRapport(projectId, ouvrier.id);
    expect(ctx.rapport).toBeNull();
    expect(ctx.heuresPointees).toBe(0);
    const photo = await t.db.document.create({ data: { organizationId: ORG, nom: "mur.jpg", cheminFichier: "x/mur.jpg", projectId } });
    const ailleurs = await t.db.document.create({ data: { organizationId: ORG, nom: "autre.jpg", cheminFichier: "x/autre.jpg" } });
    alertes.textes.length = 0;
    const r = await enregistrerRapport(ouvrier, projectId, { fait: "Douche carrelée", bloque: "Robinetterie pas livrée", heures: 7.5, meteo: "Pluie", photoIds: [photo.id, ailleurs.id] });
    expect(r).toMatchObject({ ok: true, cree: true, publie: true, alerte: true });
    if (!r.ok) return;
    const log = await t.db.dailyLog.findUniqueOrThrow({ where: { id: r.id }, include: { documents: true } });
    expect(log).toMatchObject({ travauxRealises: "Douche carrelée", blocage: "Robinetterie pas livrée", meteo: "Pluie", authorId: ouvrier.id });
    expect(versJour(log.date)).toBe(jourQuebec(new Date()));
    expect(log.documents.map((d) => d.id)).toEqual([photo.id]);
    const m = await messages();
    expect(m).toHaveLength(1);
    expect(m[0].texte).toContain("⚠ Bloqué : Robinetterie pas livrée");
    expect(m[0].mentions.map((x) => x.userId)).toEqual([t.userId]);
    expect(alertes.textes).toHaveLength(1);
    expect(alertes.textes[0].cle).toBe(`chantier-bloque:${projectId}:${jourQuebec(new Date())}`);
    expect(alertes.textes[0].texte).not.toMatch(/\$/);

    const r2 = await enregistrerRapport(ouvrier, projectId, { fait: "Douche carrelée et joints faits", bloque: "Robinetterie pas livrée", heures: 8 });
    expect(r2).toMatchObject({ ok: true, cree: false, alerte: false });
    expect(r2.ok && r2.id).toBe(r.id);
    expect(await t.db.dailyLog.count({ where: { projectId } })).toBe(1);
    expect((await messages()).at(-1)!.texte).toContain("(mis à jour)");
    const ctx2 = await contexteRapport(projectId, ouvrier.id);
    expect(ctx2.rapport).toMatchObject({ id: r.id, fait: "Douche carrelée et joints faits", heures: 8, photos: [{ id: photo.id }] });
    expect(await enregistrerRapport(ouvrier, projectId, { fait: "  " })).toMatchObject({ ok: false });
  });
});

describe("déficiences", () => {
  it("ajout (photo du projet seulement), cocher la dernière → message « prêt pour l'inspection finale », rouvrir, supprimer", async () => {
    const etranger = await t.db.document.create({ data: { organizationId: ORG, nom: "x.jpg", cheminFichier: "x/x.jpg" } });
    expect(await ajouterDeficience(ouvrier, projectId, { description: "Joint", photoDocumentId: etranger.id })).toMatchObject({ ok: false });
    const a = await ajouterDeficience(ouvrier, projectId, { description: "Joint de silicone à refaire", assignedToId: ouvrier.id });
    const b = await ajouterDeficience(responsable(), projectId, { description: "Retouche de peinture au plafond" });
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    const avant = (await messages()).length;
    expect(await cocherDeficience(ouvrier, a.id, true)).toMatchObject({ ok: true, aFaire: 1, toutesFaites: false });
    expect(await cocherDeficience(ouvrier, b.id, true)).toMatchObject({ ok: true, aFaire: 0, toutesFaites: true });
    const m = await messages();
    expect(m).toHaveLength(avant + 1);
    expect(m.at(-1)!.texte).toBe(MESSAGE_RETOUCHES_FAITES);
    // Recocher une déjà faite : pas de 2e message.
    expect(await cocherDeficience(ouvrier, b.id, true)).toMatchObject({ toutesFaites: false });
    expect((await listerDeficiences(projectId)).find((d) => d.id === a.id)).toMatchObject({ statut: "FAIT", faitPar: "Maxime Ouvrier", assigne: "Maxime Ouvrier", creeParId: ouvrier.id });
    expect(await cocherDeficience(ouvrier, a.id, false)).toMatchObject({ ok: true, aFaire: 1 });
    expect((await t.db.punchListItem.findUniqueOrThrow({ where: { id: a.id } })).faitLe).toBeNull();
    expect(await supprimerDeficience(b.id)).toMatchObject({ ok: true, projectId });
    expect(await t.db.punchListItem.count({ where: { projectId } })).toBe(1);
  });
});

describe("imprévu → avenant", () => {
  it("le terrain crée un BROUILLON sans montant + tâche haute au responsable + message sans prix ; le bureau l'accepte, il compte dans le revenu ; fin repoussée une seule fois", async () => {
    const r = await signalerImprevu(ouvrier, projectId, { description: "Solive pourrie sous la douche", impactJours: 2, montant: 900 }, { peutChiffrer: false });
    expect(r).toMatchObject({ ok: true, numero: "AV-P-T-1-1" });
    if (!r.ok) return;
    const av = await t.db.changeOrder.findUniqueOrThrow({ where: { id: r.id } });
    expect(av).toMatchObject({ status: "BROUILLON", impactEcheancierJours: 2, creeParId: ouvrier.id });
    expect(Number(av.montant)).toBe(0);
    const todo = await t.db.todo.findUniqueOrThrow({ where: { id: r.todoId }, include: { assignations: true } });
    expect(todo).toMatchObject({ priorite: "HAUTE", assignedToId: t.userId, projectId });
    expect(todo.titre).toContain("Chiffrer et faire approuver l'avenant AV-P-T-1-1");
    expect(todo.assignations.map((x) => x.userId)).toEqual([t.userId]);
    const msg = (await messages()).at(-1)!;
    expect(msg.texte).toContain("AV-P-T-1-1");
    expect(msg.texte).not.toMatch(/\$|900/);

    // Bureau : un 2e imprévu chiffré tout de suite.
    const r2 = await signalerImprevu(responsable(), projectId, { description: "Prise GFCI de plus", montant: 150 }, { peutChiffrer: true });
    expect(r2).toMatchObject({ ok: true, numero: "AV-P-T-1-2" });
    expect(Number((await t.db.changeOrder.findUniqueOrThrow({ where: { id: r2.ok ? r2.id : "" } })).montant)).toBe(150);

    expect((await revenuProjet(projectId))!.vendu).toBe(4000);
    expect(await changerStatutAvenant(r.id, "ACCEPTE")).toMatchObject({ ok: false });
    expect(await changerStatutAvenant(r.id, "ENVOYE")).toMatchObject({ ok: true, proposerRepousser: 0 });
    expect(await changerStatutAvenant(r.id, "ACCEPTE", { montant: 1000 })).toMatchObject({ ok: true, proposerRepousser: 2 });
    const rev = await revenuProjet(projectId);
    expect(rev!.vendu).toBe(5000);
    expect(rev!.libelle).toContain("1 avenant");

    const etat = await etatTerrain(projectId, { avecMontant: false });
    expect(etat.avenants.every((a) => a.montant === null)).toBe(true);
    expect((await etatTerrain(projectId, { avecMontant: true })).avenants.find((a) => a.id === r.id)!.montant).toBe(1000);

    const f = await repousserFinProjet(r.id);
    expect(f).toMatchObject({ ok: true, ancienneFin: "2030-06-07", nouvelleFin: "2030-06-11" }); // ven. + 2 jours ouvrables
    expect(versJour((await t.db.project.findUniqueOrThrow({ where: { id: projectId } })).dateFin!)).toBe("2030-06-11");
    expect(await repousserFinProjet(r.id)).toMatchObject({ ok: false });
    expect(await changerStatutAvenant(r.id, "ENVOYE")).toMatchObject({ ok: true, proposerRepousser: 0 });
  });
});

describe("aujourd'hui sur le chantier", () => {
  it("pointés en ce moment, dernier rapport, déficiences ouvertes, avenants en attente", async () => {
    const a = await aujourdhuiSurLeChantier(projectId);
    expect(a.pointes.map((p) => p.nom)).toEqual(["Maxime Ouvrier"]);
    expect(a.dernierRapport).toMatchObject({ fait: "Douche carrelée et joints faits", bloque: "Robinetterie pas livrée" });
    expect(a.dernierRapport!.photos).toHaveLength(1);
    expect(a.deficiences.map((d) => d.description)).toEqual(["Joint de silicone à refaire"]);
    expect(a.avenants.map((x) => x.numero).sort()).toEqual(["AV-P-T-1-1", "AV-P-T-1-2"]);
    expect(JSON.stringify(a)).not.toMatch(/montant/);
  });
});
