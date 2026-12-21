import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, T2.10, T3.7) — tests d'intégration du porte-à-porte sur base JETABLE
 * (scripts/tests-integration.sh ; RLS_APP=1 pour la suite en crm_app) :
 *  - isolation des nouvelles tables entre deux organisations (Porte, Cognage, StatutPorte, Territoire, VendeurPap,
 *    PermisVendeur, QuartPap, PositionVendeur, CommissionPap) ;
 *  - idempotence des cognages (même idClient renvoyé = un seul cognage, lot compris) ;
 *  - gardes (ville « à vérifier » refusée, permis) ; lead PAP sans séquence ; commission calculée puis due.
 */
const orgActive = vi.hoisted(() => ({ id: "org_principale" }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => orgActive.id }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async () => undefined, texterAdminSeulement: async () => undefined, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false, alerterBug: async () => undefined, notifyAdmin: async () => undefined }));

import { Prisma } from "@prisma/client";
import { prisma, sqlOrg } from "@/lib/prisma";
import { prismaPourOrg, ContexteOrganisationManquant } from "@/lib/organisation/contexte";
import { assurerStatuts } from "./statuts";
import { enregistrerCognage, enregistrerCognages } from "./cognage";
import { creerLeadPorte } from "./lead";
import { calculerCommission, verifierCommissionsDues, annulerCommission } from "./commissions";
import { commencerQuart, enregistrerPositions, terminerQuart } from "./quart";
import { creerTerritoire, assignerTerritoire, listerTerritoires } from "./territoires";
import { planifierSuivisLead } from "@/lib/actions/lead-followup";
import { reglagesDe } from "@/lib/reglages";

const A = "org_principale";
const B = "org_test_pap";
let vendeurA = "";
let vendeurB = "";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const carre = { type: "Polygon" as const, coordinates: [[[-71.3, 46.8], [-71.2, 46.8], [-71.2, 46.9], [-71.3, 46.9], [-71.3, 46.8]]] };

beforeAll(async () => {
  await prisma.organization.create({ data: { id: B, nom: "Entreprise de test PAP" } });
  const ua = await prisma.user.create({ data: { name: "Jo Vendeur", email: "jo-pap@test.local", passwordHash: "x", role: "VENDEUR_PAP" } });
  const ub = await prisma.user.create({ data: { name: "Léa Vendeuse", email: "lea-pap@test.local", passwordHash: "x", role: "VENDEUR_PAP" } });
  vendeurA = ua.id;
  vendeurB = ub.id;
  await prisma.membership.createMany({ data: [{ userId: vendeurA, organizationId: A, role: "VENDEUR_PAP" }, { userId: vendeurB, organizationId: B, role: "VENDEUR_PAP" }] });
  // Référentiels de la PLATEFORME (aucune organisation).
  await prisma.reglementMunicipal.createMany({
    data: [
      { codeMunicipalite: "99001", ville: "Ville confirmée", etat: "CONFIRME", permisRequis: true, jours: [0, 1, 2, 3, 4, 5, 6], heureDebut: "00:00", heureFin: "23:59" },
      { codeMunicipalite: "99002", ville: "Ville à vérifier", etat: "A_VERIFIER", permisRequis: false },
    ],
    skipDuplicates: true,
  });
  await prisma.adresseRef.createMany({
    data: [
      { id: "rqa-1", numero: "1234", rue: "rue Saint-Jean", ville: "Ville confirmée", codeMunicipalite: "99001", lat: 46.85, lng: -71.25, idBatiment: "b1", categorie: "RESI" },
      { id: "rqa-2", numero: "55", rue: "rue des Érables", ville: "Ville à vérifier", codeMunicipalite: "99002", lat: 46.86, lng: -71.26, idBatiment: "b2", categorie: "RESI" },
    ],
    skipDuplicates: true,
  });
  for (const [org, v] of [[A, vendeurA], [B, vendeurB]] as const) {
    await assurerStatuts(org);
    await prismaPourOrg(prisma, org).permisVendeur.create({ data: { organizationId: org, vendeurId: v, codeMunicipalite: "99001", fin: new Date("2099-12-31T00:00:00Z") } });
  }
});

afterAll(async () => {
  orgActive.id = A;
  await prisma.$disconnect();
});

describe("isolation des tables du porte-à-porte", () => {
  it("garde : aucune lecture sans organisation", async () => {
    await expect(prisma.porte.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.cognage.count()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.commissionPap.findFirst()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("chaque organisation a ses statuts ; les portes et cognages de A sont invisibles pour B", async () => {
    expect(await prismaPourOrg(prisma, A).statutPorte.count()).toBe(11);
    expect(await prismaPourOrg(prisma, B).statutPorte.count()).toBe(11);
    const r = await enregistrerCognage(A, { id: vendeurA }, { idClient: uuid(1), adresseRefId: "rqa-1", statutCode: "PAS_LA", faitLe: new Date().toISOString(), lat: 46.85, lng: -71.25, precisionM: 8 });
    expect(r).toMatchObject({ ok: true, deja: false, aDistance: false, horsPlage: false });
    expect(await prismaPourOrg(prisma, A).porte.count()).toBe(1);
    expect(await prismaPourOrg(prisma, B).porte.count()).toBe(0);
    expect(await prismaPourOrg(prisma, B).cognage.count()).toBe(0);
    if (!r.ok) throw new Error(r.raison);
    expect(await prismaPourOrg(prisma, B).porte.findFirst({ where: { id: r.porteId } })).toBeNull();
    // RLS (RLS_APP=1, rôle crm_app) : SQL brut SANS filtre dans l'organisation B → la politique de la table ne montre rien de A.
    if (process.env.DATABASE_URL_APP) {
      for (const table of ["Cognage", "Porte"]) {
        const n = await sqlOrg(B).$queryRaw<{ n: bigint }[]>(Prisma.sql`SELECT count(*)::bigint AS n FROM ${Prisma.raw(`"${table}"`)}`);
        expect(Number(n[0].n), table).toBe(0);
      }
    }
  });

  it("la même adresse peut être une porte dans chaque organisation (unique composite)", async () => {
    const r = await enregistrerCognage(B, { id: vendeurB }, { idClient: uuid(2), adresseRefId: "rqa-1", statutCode: "PAS_INTERESSE", faitLe: new Date().toISOString(), lat: 46.85, lng: -71.25 });
    expect(r.ok).toBe(true);
    const pa = await prismaPourOrg(prisma, A).porte.findFirst({ where: { adresseRefId: "rqa-1" }, include: { statut: true } });
    const pb = await prismaPourOrg(prisma, B).porte.findFirst({ where: { adresseRefId: "rqa-1" }, include: { statut: true } });
    expect(pa?.statut?.code).toBe("PAS_LA");
    expect(pb?.statut?.code).toBe("PAS_INTERESSE");
    expect(pa?.id).not.toBe(pb?.id);
  });

  it("territoires, assignations, quarts, positions : chacun chez soi", async () => {
    const t = await creerTerritoire(A, { nom: "Secteur A", polygone: carre });
    expect(t.nbPortes).toBeGreaterThanOrEqual(2);
    expect((await assignerTerritoire(A, t.id, [vendeurA])).ok).toBe(true);
    expect((await assignerTerritoire(A, t.id, [vendeurB])).ok).toBe(false); // vendeur d'une autre organisation
    expect((await listerTerritoires(A, { vendeurId: vendeurA })).map((x) => x.id)).toEqual([t.id]);
    expect(await listerTerritoires(B)).toEqual([]);
    expect((await enregistrerPositions(A, vendeurA, [{ lat: 46.85, lng: -71.25 }])).ok).toBe(false); // hors quart
    const q = await commencerQuart(A, { id: vendeurA, name: "Jo" }, { territoireId: t.id });
    expect(q.ok).toBe(true);
    expect(await enregistrerPositions(A, vendeurA, [{ lat: 46.85, lng: -71.25, precisionM: 5 }])).toEqual({ ok: true, enregistrees: 1 });
    expect(await prismaPourOrg(prisma, B).positionVendeur.count()).toBe(0);
    expect(await prismaPourOrg(prisma, B).quartPap.count()).toBe(0);
    const fin = await terminerQuart(A, { id: vendeurA, name: "Jo" });
    expect(fin.ok).toBe(true);
    const e = await prismaPourOrg(prisma, A).timeClockEntry.findFirst({ where: { id: q.ok ? q.timeClockEntryId! : "" } });
    expect(e?.clockOut).not.toBeNull();
  });
});

describe("idempotence des cognages (file hors ligne)", () => {
  it("le même idClient renvoyé = un seul cognage, en simple comme en lot", async () => {
    const e = { idClient: uuid(10), adresseRefId: "rqa-1", statutCode: "PAS_LA_ACCROCHE", faitLe: new Date().toISOString(), lat: 46.85, lng: -71.25 };
    const avant = await prismaPourOrg(prisma, A).cognage.count();
    const r1 = await enregistrerCognage(A, { id: vendeurA }, e);
    const r2 = await enregistrerCognage(A, { id: vendeurA }, e);
    expect(r1).toMatchObject({ ok: true, deja: false });
    expect(r2).toMatchObject({ ok: true, deja: true });
    const lot = await enregistrerCognages(A, { id: vendeurA }, [e, e, { ...e, idClient: uuid(11) }]);
    expect(lot.acceptes).toEqual([uuid(10), uuid(10), uuid(11)]);
    expect(await prismaPourOrg(prisma, A).cognage.count()).toBe(avant + 2);
    const porte = await prismaPourOrg(prisma, A).porte.findFirst({ where: { adresseRefId: "rqa-1" } });
    expect(porte?.tentatives).toBe(3); // Pas là + accroche + accroche
    expect(porte?.prochaineVisite).toBeNull(); // 3 essais : plus proposée 60 jours
    expect(porte?.bloqueeJusqua).not.toBeNull();
  });
  it("un idClient d'un autre vendeur est refusé ; deux envois simultanés n'en créent qu'un", async () => {
    const e = { idClient: uuid(20), adresseRefId: "rqa-1", statutCode: "PAS_LA", faitLe: new Date().toISOString() };
    const [x, y] = await Promise.all([enregistrerCognage(A, { id: vendeurA }, e), enregistrerCognage(A, { id: vendeurA }, e)]);
    expect([x.ok, y.ok]).toEqual([true, true]);
    expect(await prismaPourOrg(prisma, A).cognage.count({ where: { idClient: uuid(20) } })).toBe(1);
    const autre = await prisma.user.create({ data: { name: "Autre", email: "autre-pap@test.local", passwordHash: "x", role: "VENDEUR_PAP" } });
    expect(await enregistrerCognage(A, { id: autre.id }, e)).toMatchObject({ ok: false });
  });
  it("ville « à vérifier » : cognage refusé ; position absente : « à distance »", async () => {
    const r = await enregistrerCognage(A, { id: vendeurA }, { idClient: uuid(30), adresseRefId: "rqa-2", statutCode: "PAS_LA", faitLe: new Date().toISOString() });
    expect(r).toMatchObject({ ok: false, raison: expect.stringMatching(/à vérifier/) });
    const s = await enregistrerCognage(A, { id: vendeurA }, { idClient: uuid(31), adresseRefId: "rqa-1", statutCode: "NON_ADMISSIBLE", faitLe: new Date().toISOString() });
    expect(s).toMatchObject({ ok: true, aDistance: true });
  });
});

describe("lead PAP et commission", () => {
  it("lead créé à la porte : source PORTE_A_PORTE, vendeur, consentement, aucune séquence ; doublon rattaché", async () => {
    orgActive.id = A;
    const porte = await prismaPourOrg(prisma, A).porte.findFirst({ where: { adresseRefId: "rqa-1" } });
    const r = await creerLeadPorte(A, { id: vendeurA, name: "Jo" }, { porteId: porte!.id, prenom: "Julie", nom: "Tremblay", telephone: "418 555-0101", consentementLe: new Date().toISOString(), qualification: { proprietaire: true, projet: "Pavé uni" } });
    expect(r).toMatchObject({ ok: true, nouveau: true });
    if (!r.ok) return;
    const lead = await prismaPourOrg(prisma, A).lead.findFirst({ where: { id: r.leadId } });
    expect(lead).toMatchObject({ source: "PORTE_A_PORTE", vendeurPapId: vendeurA, consentSource: "PORTE_A_PORTE:avis-loi25", engagementStatus: "HANDOFF" });
    await planifierSuivisLead(r.leadId);
    expect(await prismaPourOrg(prisma, A).scheduledJob.count({ where: { type: "SUIVI_LEAD", payload: { path: ["leadId"], equals: r.leadId } } })).toBe(0);
    const d = await creerLeadPorte(A, { id: vendeurA }, { porteId: porte!.id, nom: "Tremblay", telephone: "(418) 555-0101", consentementLe: new Date().toISOString() });
    expect(d).toMatchObject({ ok: true, nouveau: false, leadId: r.leadId });
    // Invisible pour B.
    expect(await prismaPourOrg(prisma, B).lead.findFirst({ where: { id: r.leadId } })).toBeNull();
  });

  it("commission : calculée à la signature au taux du réglage (figé), due quand le contrat est payé, annulée sinon", async () => {
    await reglagesDe(A).ecrire("pap:commission:taux", "0.05");
    const db = prismaPourOrg(prisma, A);
    const lead = await db.lead.findFirst({ where: { vendeurPapId: vendeurA } });
    const client = await db.client.create({ data: { organizationId: A, name: "Julie Tremblay" } });
    const quote = await db.quote.create({ data: { organizationId: A, numero: "SOU-PAP-1", leadId: lead!.id, clientId: client.id, status: "ACCEPTE", sousTotal: 12_345.67, total: 14_194.43, signedAt: new Date() } });
    const c = await calculerCommission(quote.id, A);
    expect(c).toMatchObject({ ok: true, montant: 617.28, deja: false });
    expect(await calculerCommission(quote.id, A)).toMatchObject({ ok: true, deja: true });
    await reglagesDe(A).ecrire("pap:commission:taux", "0.10");
    expect(Number((await db.commissionPap.findFirst({ where: { quoteId: quote.id } }))!.taux)).toBe(0.05);
    expect(await prismaPourOrg(prisma, B).commissionPap.count()).toBe(0);
    expect(await verifierCommissionsDues(A)).toBe(0); // aucune facture
    expect(await annulerCommission(quote.id, A)).toBe(true);
    expect((await db.commissionPap.findFirst({ where: { quoteId: quote.id } }))!.statut).toBe("ANNULEE");
    const recalcul = await calculerCommission(quote.id, A);
    expect(recalcul).toMatchObject({ ok: true, montant: 1234.57 }); // nouveau taux : recalculée après annulation
    // Contrat payé au complet (facture PAYEE ≥ total − 1 $) → DUE.
    await db.invoice.create({ data: { organizationId: A, numero: "FAC-PAP-1", clientId: client.id, quoteId: quote.id, statut: "ENVOYEE", total: 14_194.43 } });
    expect(await verifierCommissionsDues(A)).toBe(0);
    await db.invoice.updateMany({ where: { numero: "FAC-PAP-1" }, data: { statut: "PAYEE" } });
    expect(await verifierCommissionsDues(A)).toBe(1);
    expect((await db.commissionPap.findFirst({ where: { quoteId: quote.id } }))!.statut).toBe("DUE");
  });
});
