import { afterAll, beforeAll, beforeEach, describe, expect, it as itVitest, vi } from "vitest";

/**
 * Virements clients sur base JETABLE : dépôt exact + nom → marqué reçu automatiquement (une seule fois) ; montant exact
 * mais nom inconnu → proposition seulement ; facture → jamais de paiement sans confirmation ; virement écarté → plus
 * reproposé ; isolation par organisation ; le texto à l'admin ne contient ni montant ni nom.
 */
const texterAdminSeulement = vi.fn(async (_t: string, _o?: unknown) => undefined);
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const appelOpenRouterChat = vi.fn(async (_a: { messages: { content: unknown }[] }) => ({ contenu: JSON.stringify({ attenduId: null, confiance: 0.3, raison: "rien de sûr" }), finishReason: "stop", coutUsd: 0, jetons: { entree: 0, sortie: 0 }, appelsOutils: [] }));
vi.mock("@/lib/llm", async (orig) => ({ ...(await orig<typeof import("@/lib/llm")>()), appelOpenRouterChat }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { creerOrganisationTest, type OrgTest } from "@/lib/projects/fabrique-int-test";
import { attendus, confirmerVirement, ecarterVirement, passerVirementsClients } from "./virements-clients";
import { payeParProjet } from "./paye-projet";
import { lireRapprochementClient } from "./virements-etat";

const ORG = "org_test_virements_clients";
const AUTRE = "org_test_virements_autre";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
const JOUR = 86_400_000;
const D = (n: number) => new Prisma.Decimal(n);
let t: OrgTest;
let autre: OrgTest;
let n = 0;

async function compteBancaire(o: OrgTest) {
  const gl = await o.db.account.create({ data: { organizationId: o.orgId, numero: `1000-${++n}`, nom: "Encaisse", type: "ACTIF", soldeNormal: "DEBIT" } });
  return o.db.bankAccount.create({ data: { organizationId: o.orgId, nom: "Compte courant", accountId: gl.id } });
}

/** Client + projet + soumission acceptée (versements 20/80) + plan avec dépôt non reçu. */
async function projetAvecDepot(o: OrgTest, nom: string, total: number, depot: number) {
  const client = await o.db.client.create({ data: { organizationId: o.orgId, name: nom } });
  const p = await o.db.project.create({ data: { organizationId: o.orgId, name: `Projet ${nom}`, clientId: client.id, status: "PLANIFIE" } });
  const q = await o.db.quote.create({
    data: {
      organizationId: o.orgId, numero: `SOU-2026-${String(9000 + ++n)}`, status: "ACCEPTE", signedAt: new Date(Date.now() - 20 * JOUR), clientId: client.id, projectId: p.id,
      sousTotal: D(r2(total / 1.14975)), total: D(total), aiDraft: { draft: { versements: [20, 80] } },
    },
  });
  await o.db.projectStart.create({
    data: { organizationId: o.orgId, projectId: p.id, quoteId: q.id, dateSignature: new Date(Date.now() - 20 * JOUR), dateDebutStatut: "A_CONFIRMER", acompteMontant: D(depot) },
  });
  return { clientId: client.id, projectId: p.id };
}
const r2 = (x: number) => Math.round(x * 100) / 100;

const virement = (o: OrgTest, bankAccountId: string, montant: number, de: string) =>
  o.db.bankTransaction.create({ data: { organizationId: o.orgId, bankAccountId, date: new Date(Date.now() - 2 * JOUR), description: `Interac e-Transfer from /${de}/`, montant: D(montant) } });

let ids: { depotSur: string; depotInconnu: string; facture: string; rien: string; p1: string; p2: string; invoiceId: string; autreTx: string; autreProjet: string };

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Virements test");
  autre = await creerOrganisationTest(AUTRE, "Autre entreprise");
  const [ba, baAutre] = await Promise.all([compteBancaire(t), compteBancaire(autre)]);
  const p1 = await projetAvecDepot(t, "Jean Tremblay", 3880.41, 776.08);
  const p2 = await projetAvecDepot(t, "Marc Gagnon", 1000, 200);
  const c3 = await t.db.client.create({ data: { organizationId: t.orgId, name: "Lucie Fictif" } });
  const inv = await t.db.invoice.create({ data: { organizationId: t.orgId, numero: "FAC-T-0001", clientId: c3.id, statut: "ENVOYEE", date: new Date(Date.now() - 10 * JOUR), total: D(1234.56), sousTotal: D(1073.76) } });
  // Même client, même dépôt, autre entreprise : ne doit JAMAIS être touché par le passage de ORG.
  const pa = await avecOrganisation(AUTRE, () => projetAvecDepot(autre, "Jean Tremblay", 3880.41, 776.08));
  ids = {
    depotSur: (await virement(t, ba.id, 776.08, "Jean Tremblay")).id,
    depotInconnu: (await virement(t, ba.id, 200, "Sophie Roy")).id,
    facture: (await virement(t, ba.id, 1234.56, "LUCIE FICTIF")).id,
    rien: (await virement(t, ba.id, 42.5, "Paul Martin")).id,
    p1: p1.projectId, p2: p2.projectId, invoiceId: inv.id,
    autreTx: (await virement(autre, baAutre.id, 776.08, "Jean Tremblay")).id,
    autreProjet: pa.projectId,
  };
}, 60_000);
afterAll(async () => { await prisma.$disconnect(); });
beforeEach(() => { texterAdminSeulement.mockClear(); appelOpenRouterChat.mockClear(); });

const etat = async (txId: string) => lireRapprochementClient((await t.db.bankTransaction.findUniqueOrThrow({ where: { id: txId } })).rapprochementClient);

describe("passage des virements clients", () => {
  it("attendus : dépôts non reçus et facture ouverte de l'entreprise seulement", async () => {
    const a = await attendus(t.db);
    expect(a.filter((x) => !x.seulementEnPaire).map((x) => x.id).sort()).toEqual([`DEPOT:${ids.p1}`, `DEPOT:${ids.p2}`, `FACTURE:${ids.invoiceId}`].sort());
    expect(a.find((x) => x.type === "FACTURE")).toMatchObject({ montant: 1234.56, libelle: "facture FAC-T-0001", clientNom: "Lucie Fictif" });
  });

  it("dépôt exact + nom → marqué reçu automatiquement ; nom inconnu → proposition ; facture → jamais de paiement", async () => {
    const b = await passerVirementsClients();
    expect(b).toMatchObject({ auto: 1, nouvelles: 2 });

    const ps1 = await t.db.projectStart.findUniqueOrThrow({ where: { projectId: ids.p1 } });
    expect(ps1.acompteRecuLe).not.toBeNull();
    const e1 = await etat(ids.depotSur);
    expect(e1.confirmation).toMatchObject({ auto: true });
    expect(e1.proposition?.niveau).toBe("SUR");

    // Montant exact, nom inconnu : PROBABLE, rien de marqué ; l'IA a été consultée sans autre donnée bancaire.
    const e2 = await etat(ids.depotInconnu);
    expect(e2.proposition).toMatchObject({ niveau: "PROBABLE" });
    expect(e2.confirmation).toBeNull();
    expect((await t.db.projectStart.findUniqueOrThrow({ where: { projectId: ids.p2 } })).acompteRecuLe).toBeNull();
    expect(appelOpenRouterChat).toHaveBeenCalledTimes(1);
    const prompt = JSON.stringify(appelOpenRouterChat.mock.calls[0][0].messages);
    expect(prompt).toContain("Sophie Roy");
    expect(prompt).not.toContain("Jean Tremblay");
    expect(prompt).not.toContain("Paul Martin");
    expect(prompt).not.toContain("Compte courant");

    // Facture : proposition SÛRE mais seulement proposée — aucun paiement, facture toujours ENVOYEE.
    const e3 = await etat(ids.facture);
    expect(e3.proposition?.attendus[0]).toMatchObject({ type: "FACTURE", invoiceId: ids.invoiceId });
    expect(e3.confirmation).toBeNull();
    expect(await t.db.payment.count()).toBe(0);
    expect((await t.db.invoice.findUniqueOrThrow({ where: { id: ids.invoiceId } })).statut).toBe("ENVOYEE");

    expect((await etat(ids.rien)).proposition).toBeNull();

    // Un seul avis, sans montant ni nom.
    expect(texterAdminSeulement).toHaveBeenCalledTimes(1);
    const texto = String(texterAdminSeulement.mock.calls[0][0]);
    expect(texto).toMatch(/^💸 3 virements associés à des clients, 2 à confirmer : https:\/\/crm\.test\/comptabilite\/banque\/virements-clients$/);
    expect(texto).not.toMatch(/776|1234|200|Tremblay|Gagnon|Fictif|Fictif|Sophie/);
  });

  it("idempotent : un 2e passage ne remarque rien, ne réannonce rien et ne rappelle pas l'IA", async () => {
    const avant = (await t.db.projectStart.findUniqueOrThrow({ where: { projectId: ids.p1 } })).acompteRecuLe;
    const activites = await t.db.activity.count({ where: { projectId: ids.p1 } });
    const b = await passerVirementsClients();
    expect(b).toMatchObject({ auto: 0, nouvelles: 0 });
    expect((await t.db.projectStart.findUniqueOrThrow({ where: { projectId: ids.p1 } })).acompteRecuLe).toEqual(avant);
    expect(await t.db.activity.count({ where: { projectId: ids.p1 } })).toBe(activites);
    expect(texterAdminSeulement).not.toHaveBeenCalled();
    expect(appelOpenRouterChat).not.toHaveBeenCalled();
    expect(await t.db.payment.count()).toBe(0);
  });

  it("virement écarté : plus jamais reproposé pour cet attendu", async () => {
    const r = await ecarterVirement(t.db, ids.depotInconnu);
    expect(r.ok).toBe(true);
    await passerVirementsClients();
    const e = await etat(ids.depotInconnu);
    expect(e.proposition).toBeNull();
    expect(e.ecartes).toContain(`DEPOT:${ids.p2}`);
    expect((await t.db.projectStart.findUniqueOrThrow({ where: { projectId: ids.p2 } })).acompteRecuLe).toBeNull();
  });

  it("payé du projet : dépôt compté une fois ; versement confirmé à la main compté, sans paiement ni écriture", async () => {
    expect(await payeParProjet(ids.p1)).toMatchObject({ attenduTotal: 3880.41, paye: 776.08, reste: 3104.33, prochainVersement: { rang: 2, montant: 3104.33 } });
    const ba = await t.db.bankAccount.findFirstOrThrow();
    const tx = await virement(t, ba.id, 3104.33, "Sophie Tremblay"); // le conjoint
    await passerVirementsClients({ ia: false });
    expect((await etat(tx.id)).proposition).toMatchObject({ niveau: "PROBABLE", attendus: [{ id: `VERSEMENT:${ids.p1}:2` }] });
    const r = await confirmerVirement(t.db, tx.id, undefined, t.userId);
    expect(r.ok).toBe(true);
    expect(await payeParProjet(ids.p1)).toMatchObject({ paye: 3880.41, reste: 0, prochainVersement: null });
    expect(await t.db.payment.count()).toBe(0);
    expect(await t.db.journalEntry.count()).toBe(0);
    // Déjà confirmé : refusé, jamais deux fois.
    expect((await confirmerVirement(t.db, tx.id, undefined, t.userId)).ok).toBe(false);
  });

  it("isolation : la transaction et le dépôt de l'autre entreprise ne sont jamais touchés", async () => {
    const tx = await autre.db.bankTransaction.findUniqueOrThrow({ where: { id: ids.autreTx } });
    expect(tx.rapprochementClient).toBeNull();
    const ps = await autre.db.projectStart.findUniqueOrThrow({ where: { projectId: ids.autreProjet } });
    expect(ps.acompteRecuLe).toBeNull();
    expect((await attendus(t.db)).some((a) => a.projectId === ids.autreProjet)).toBe(false);
  });
});
