/**
 * Audit « 2e organisation » — test de FUMÉE du banc d'essai (src/audit-isolation/banc.ts) + CONSTAT de ce qu'une
 * compagnie neuve reçoit à sa création. Base JETABLE seulement :
 *   RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 * Le constat décrit l'état du code au 2026-12-18 (`expect` = ce qui EST, pas ce qui devrait être) : s'il casse, le code
 * de création a changé — mettre le constat à jour, ce n'est pas forcément un défaut.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { AccesOrganisationRefuse } from "@/lib/organisation/active";
import { SEQUENCES_DEPART } from "@/lib/organisation/creation";
import { TYPES_SOUMISSION_DEPART } from "@/lib/organisation/catalogue-depart";
import { integrationDe } from "@/lib/organisation/integrations";
import { droitsDe } from "@/lib/acces/droits";
import { CLES_FONCTIONS } from "@/lib/acces/fonctions";
import { TAX_CODES } from "@/lib/accounting/chart";
import { contratDisponible } from "@/lib/contrat/service";
import { lireBrandKit } from "@/lib/marque/brandkit";
import { lireBoite } from "@/lib/courriel/boite";
import { currentUser } from "@/lib/session";
import { stockage } from "@/lib/storage";
import { CODE_PLAN_MINIMAL, FONCTIONS_PLAN_MINIMAL, LIMITES_PLAN_MINIMAL, creerCompagnieNeuve, preparerBanc, type DonneesOrg, type OrgBanc } from "./banc";
import { appelerRoute, clientMcp, enTantQue, sortants, viderSortants } from "./aides";

const banc = preparerBanc();

/** Modèle Prisma de chaque objet semé (clé de DonneesOrg → délégué). */
const MODELES: Partial<Record<keyof DonneesOrg, string>> = {
  clientId: "client", leadId: "lead", quoteId: "quote", contratModeleId: "contratModele", contratSoumissionId: "contratSoumission",
  projectId: "project", scheduleTaskId: "scheduleTask", todoId: "todo", expenseId: "expense", invoiceId: "invoice",
  journalEntryId: "journalEntry", documentId: "document", fichePieceId: "fichePiece", mesurePriseId: "mesurePrise",
  configurateurId: "configurateur", configurateurPartageId: "configurateurPartage", vehicleId: "vehicle", chatCanalId: "chatCanal",
  chatMessageId: "chatMessage", notificationId: "notification", scheduledJobId: "scheduledJob", recuScanId: "recuScan",
  sousTraitantId: "sousTraitant", attributionSousTraitantId: "attributionSousTraitant", compteBanqueId: "account", compteDepenseId: "account",
};

type Delegue = { findUnique: (a: unknown) => Promise<{ organizationId?: string } | null> };
const delegue = (org: string, modele: string) => (prismaPourOrg(prisma, org) as unknown as Record<string, Delegue>)[modele];
const orgs = (): OrgBanc[] => [banc().A, banc().B, banc().rose];

describe("banc : organisations et plans", () => {
  it("A (BETA), B (TEST_MINIMAL) et Exemple (OPERATEUR, opératrice) existent", async () => {
    const b = banc();
    const lignes = await prismaPlateforme.organization.findMany({ where: { id: { in: [b.A.id, b.B.id, b.rose.id] } }, select: { id: true, nom: true, estOperateur: true } });
    expect(lignes).toHaveLength(3);
    expect(b.A.nom).toMatch(/^ZZ-TEST-Alpha-/);
    expect(b.B.nom).toMatch(/^ZZ-TEST-Bravo-/);
    expect(lignes.find((o) => o.id === b.rose.id)?.estOperateur).toBe(true);
    expect(lignes.filter((o) => o.estOperateur)).toHaveLength(1);
    expect([b.A.planCode, b.B.planCode, b.rose.planCode]).toEqual(["BETA", CODE_PLAN_MINIMAL, "OPERATEUR"]);
  });

  it("TEST_MINIMAL : crm, soumissions et mcp seulement ; limites très basses", async () => {
    const d = await droitsDe(banc().B.id);
    expect(d.planCode).toBe(CODE_PLAN_MINIMAL);
    for (const c of CLES_FONCTIONS) expect(d.features[c], c).toBe(FONCTIONS_PLAN_MINIMAL.includes(c));
    for (const [c, v] of Object.entries(LIMITES_PLAN_MINIMAL)) expect(d.limites[c as keyof typeof d.limites], c).toBe(v);
  });
});

describe("banc : utilisateurs, rôles et appartenances", () => {
  it("chaque organisation : propriétaire ADMIN, terrain FIELD, sous-traitant SOUS_TRAITANT relié à SON sous-traitant", async () => {
    for (const o of orgs()) {
      const { proprietaire, terrain, sousTraitant } = o.utilisateurs;
      const m = await prisma.membership.findMany({ where: { organizationId: o.id, userId: { in: [proprietaire.id, terrain.id, sousTraitant.id] } }, select: { userId: true, role: true, actif: true } });
      const role = (id: string) => m.find((x) => x.userId === id)?.role;
      expect([role(proprietaire.id), role(terrain.id), role(sousTraitant.id)], o.nom).toEqual(["ADMIN", "FIELD", "SOUS_TRAITANT"]);
      expect(m.every((x) => x.actif)).toBe(true);
      const u = await prisma.user.findUniqueOrThrow({ where: { id: sousTraitant.id }, select: { role: true, sousTraitantId: true } });
      expect(u).toEqual({ role: "SOUS_TRAITANT", sousTraitantId: o.donnees.sousTraitantId });
      // Chaque compte n'appartient qu'à son organisation.
      expect(await prisma.membership.count({ where: { userId: { in: [proprietaire.id, terrain.id, sousTraitant.id] }, organizationId: { not: o.id } } })).toBe(0);
    }
  });

  it("membre des deux : ADMIN dans A, OFFICE dans B, absent de Exemple", async () => {
    const b = banc();
    const m = await prisma.membership.findMany({ where: { userId: b.membreDesDeux.id }, select: { organizationId: true, role: true } });
    expect(m.map((x) => `${x.organizationId}:${x.role}`).sort()).toEqual([`${b.A.id}:ADMIN`, `${b.B.id}:OFFICE`].sort());
  });

  it("enTantQue : organisation et rôle de la session ; membre absent → AccesOrganisationRefuse ; portail sans session CRM", async () => {
    const b = banc();
    expect(await enTantQue(b.A.utilisateurs.proprietaire, b.A.id, () => getOrgId())).toBe(b.A.id);
    expect((await enTantQue(b.membreDesDeux, b.A.id, () => currentUser()))?.role).toBe("ADMIN");
    expect((await enTantQue(b.membreDesDeux, b.B.id, () => currentUser()))?.role).toBe("OFFICE");
    await expect(enTantQue(b.B.utilisateurs.proprietaire, b.A.id, () => getOrgId())).rejects.toBeInstanceOf(AccesOrganisationRefuse);
    await expect(enTantQue(b.B.utilisateurs.proprietaire, b.rose.id, () => getOrgId())).rejects.toBeInstanceOf(AccesOrganisationRefuse);
    expect(await enTantQue(b.B.utilisateurs.sousTraitant, b.B.id, () => currentUser())).toBeUndefined();
  });
});

describe("banc : objets semés", () => {
  it("chaque objet existe dans SON organisation et nulle part ailleurs", async () => {
    for (const o of orgs()) {
      for (const [cle, modele] of Object.entries(MODELES) as [keyof DonneesOrg, string][]) {
        const id = o.donnees[cle];
        expect(await delegue(o.id, modele).findUnique({ where: { id } }), `${o.nom} ${cle}`).not.toBeNull();
        for (const autre of orgs().filter((x) => x.id !== o.id)) {
          expect(await delegue(autre.id, modele).findUnique({ where: { id } }), `${cle} de ${o.nom} vu de ${autre.nom}`).toBeNull();
        }
      }
    }
  });

  it("fichier du document sur le stockage de test, lisible par son organisation seulement", async () => {
    const b = banc();
    for (const o of orgs()) expect(await avecOrganisation(o.id, () => stockage().exists(o.donnees.documentCle)), o.nom).toBe(true);
    await expect(stockage(b.B.id).exists(b.A.donnees.documentCle)).rejects.toThrow();
    await expect(stockage(b.B.id).exists(b.rose.donnees.documentCle)).rejects.toThrow();
  });
});

describe("banc : aides", () => {
  it("appelerRoute trouve la route du chemin (GET /api/mcp → 405)", async () => {
    expect((await appelerRoute("GET", "/api/mcp")).status).toBe(405);
  });

  it("clientMcp : jeton pour un ADMIN de l'organisation, aucun pour FIELD ni pour une autre organisation", async () => {
    const b = banc();
    const mcpB = await clientMcp(b.B.utilisateurs.proprietaire, b.B.id);
    expect(mcpB.jeton).toBeTruthy();
    const liste = await mcpB.lister();
    expect(liste.status).toBe(200);
    expect(liste.noms.length).toBeGreaterThan(0);
    expect((await clientMcp(b.B.utilisateurs.terrain, b.B.id)).jeton).toBeNull();
    expect((await clientMcp(b.B.utilisateurs.proprietaire, b.A.id)).jeton).toBeNull();
    expect((await (await clientMcp(b.B.utilisateurs.terrain, b.B.id)).lister()).status).toBe(401);
  });

  it("filet : un appel vers un tiers est capturé avec l'organisation active, rien ne sort", async () => {
    const b = banc();
    viderSortants();
    const r = await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () =>
      fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", body: JSON.stringify({ marqueur: b.B.marqueur }) }),
    );
    expect(r.status).toBe(200);
    const s = await sortants();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ etape: "http", canal: "openrouter.ai", categorie: "POST", org: b.B.id });
    expect(s[0].texte).toContain(b.B.marqueur);
    viderSortants();
  });
});

describe("constat : ce qu'une compagnie NEUVE reçoit à sa création (état du 2026-12-18, sans jugement)", () => {
  it("créée par creerOrganisation : plan comptable, taxes, séquences, politiques de prix PRÉSENTS ; le reste ABSENT", async () => {
    const c = await creerCompagnieNeuve();
    const db = prismaPourOrg(prisma, c.id);

    // Présents.
    expect(await db.account.count()).toBe(await prismaPlateforme.accountTemplate.count());
    expect(await db.account.count()).toBeGreaterThan(0);
    expect((await db.taxCode.findMany({ select: { code: true } })).map((t) => t.code).sort()).toEqual(TAX_CODES.map((t) => t.code).sort());
    const seq = await db.acctSequence.findMany({ select: { key: true, value: true } });
    expect(seq.map((s) => s.key).sort()).toEqual([...SEQUENCES_DEPART].sort());
    expect(seq.every((s) => s.value === 0)).toBe(true);
    const politiques = await db.pricingPolicy.findMany({ select: { typeSoumission: true, actif: true } });
    expect(politiques.map((p) => String(p.typeSoumission)).sort()).toEqual([...TYPES_SOUMISSION_DEPART].sort());
    expect(politiques.every((p) => p.actif)).toBe(true);
    expect((await droitsDe(c.id)).planCode).toBe("BETA");
    expect(await prisma.membership.findMany({ where: { organizationId: c.id }, select: { userId: true, role: true } })).toEqual([{ userId: c.proprietaire.id, role: "ADMIN" }]);
    expect(await db.auditLog.count({ where: { entityType: "ORGANISATION", action: "CREATE" } })).toBe(1);

    // Paramètres : nom seulement (le reste vide jusqu'à l'assistant /demarrage).
    const p = await db.organizationSettings.findUniqueOrThrow({ where: { organizationId: c.id } });
    expect([p.nomCommercial, p.raisonSociale]).toEqual([c.nom, c.nom]);
    expect({ neq: p.neq, tps: p.numeroTps, tvq: p.numeroTvq, rbq: p.licenceRbq, tel: p.telephone, adresse: p.adresse, courriel: p.courriel, logo: p.logoDocumentId })
      .toEqual({ neq: null, tps: null, tvq: null, rbq: null, tel: null, adresse: null, courriel: null, logo: null });

    // Absents : catalogue d'estimation, contrat, marque, intégrations, données.
    expect(await db.material.count()).toBe(0);
    expect(await db.assembly.count()).toBe(0);
    expect(await db.contratModele.count()).toBe(0);
    expect(contratDisponible(c.id)).toBe(false);
    expect(await lireBrandKit(c.id)).toBeNull();
    expect(await db.organizationEntitlement.count()).toBe(0);
    for (const nom of ["twilio", "postiz", "chatbotx", "meta", "google_ads"] as const) expect(await integrationDe(c.id, nom), nom).toBeNull();
    expect(await lireBoite(c.id)).toBeNull();
    expect(await db.liaisonPub.count()).toBe(0);
    expect([await db.client.count(), await db.lead.count(), await db.quote.count(), await db.project.count(), await db.scheduledJob.count()]).toEqual([0, 0, 0, 0, 0]);
  });
});
