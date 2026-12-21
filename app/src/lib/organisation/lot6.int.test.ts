/**
 * Étape 7, lot 6 + T7.10 — base JETABLE (scripts/tests-integration.sh) : Exemple (org_principale) + une organisation B.
 * Réglages même clé dans deux organisations, réglages de plateforme, jobs des deux organisations réservés
 * par le répartiteur (chaque handler voit getOrgId() = organisation du job), tâches périodiques bornées aux
 * organisations qui ont le module, modules de Exemple jamais pour B, flux iCal et fichiers par organisation.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const vus = vi.hoisted(() => ({ orgs: [] as string[] }));
vi.mock("@/lib/jobs/rappels", async (orig) => {
  const vrai = (await orig()) as Record<string, unknown>;
  const { getOrgId } = await import("@/lib/organisation/contexte");
  return {
    ...vrai,
    handleSendSms: async (job: { payload: { lot6?: boolean } }) => {
      if (job.payload?.lot6) vus.orgs.push(await getOrgId());
    },
  };
});

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, getOrgId, prismaPourOrg, ContexteOrganisationManquant } from "./contexte";
import { reglagesDe, reglagesOrg, reglagesPlateforme } from "@/lib/reglages";
import { executerJobsDus } from "@/lib/jobs/executer";
import { organisationsActives, organisationsPour, pourChaqueOrganisation, tacheOperatrice } from "./taches";
import { definirSurcharge, retirerSurcharge } from "@/lib/acces/administration";

const PAR = { id: "" };
/** Auteur des surcharges (AuditLog.userId : un vrai compte). */
async function auteur() {
  if (!PAR.id) PAR.id = (await prisma.user.upsert({ where: { email: "test-lot6@test.local" }, update: {}, create: { email: "test-lot6@test.local", name: "test-lot6", passwordHash: "x", role: "SUPERADMIN" } })).id;
  return PAR;
}
import { exigerIntegration, integrationDe, IntegrationAbsente } from "./integrations";
import { getCalendarToken, orgDuJetonCalendrier } from "@/lib/ics";
import { accesFichierPermis, organisationsDuFichier } from "@/lib/fichiers/appartenance";
import { coutIaDuMois, enregistrerCoutIa } from "@/lib/llm";

const A = "org_principale";
const B = "org_test_lot6";
const C = "org_test_lot6_inactive";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prisma.organization.upsert({ where: { id: B }, update: {}, create: { id: B, nom: "Toitures Test lot 6" } });
  await prisma.organization.upsert({ where: { id: C }, update: {}, create: { id: C, nom: "Sans membre lot 6" } });
  const u = await prisma.user.upsert({
    where: { email: "lot6@test.local" },
    update: {},
    create: { email: "lot6@test.local", name: "Membre B", passwordHash: "x", role: "ADMIN" },
  });
  await prisma.membership.upsert({
    where: { userId_organizationId: { userId: u.id, organizationId: B } },
    update: { actif: true },
    create: { userId: u.id, organizationId: B, role: "ADMIN" },
  });
});

afterAll(async () => {
  await prismaPlateforme.$executeRaw`DELETE FROM "ScheduledJob" WHERE payload->>'lot6' = 'true'`;
  await prismaPlateforme.$executeRaw`DELETE FROM "AppSetting" WHERE "organizationId" = ${A} AND key IN ('infolettre:pause', 'calendar_token')`;
  await prisma.organization.deleteMany({ where: { id: { in: [B, C] } } });
  await prisma.user.deleteMany({ where: { email: "lot6@test.local" } });
  await prisma.$disconnect();
});

describe("Lot 6 — garde et réglages", () => {
  it("garde : AppSetting / ScheduledJob / AuditLog sans organisation → ContexteOrganisationManquant", async () => {
    await expect(prisma.appSetting.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.scheduledJob.count()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.auditLog.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("même clé dans deux organisations : valeurs indépendantes", async () => {
    await reglagesDe(A).ecrire("infolettre:pause", "rose");
    await reglagesDe(B).ecrire("infolettre:pause", "b");
    expect(await reglagesDe(A).lire("infolettre:pause")).toBe("rose");
    expect(await reglagesDe(B).lire("infolettre:pause")).toBe("b");
    await reglagesDe(B).supprimer("infolettre:pause");
    expect(await reglagesDe(A).lire("infolettre:pause")).toBe("rose");
    expect(await avecOrganisation(B, async () => (await reglagesOrg()).lire("infolettre:pause"))).toBeNull();
    expect(await reglagesDe(B).creerSiAbsent("x:1", "1")).toBe(true);
    expect(await reglagesDe(B).creerSiAbsent("x:1", "2")).toBe(false);
    expect(await reglagesDe(B).lire("x:1")).toBe("1");
  });

  it("réglages de plateforme : toujours dans l'opératrice, refusés dans une autre organisation", async () => {
    await avecOrganisation(B, () => reglagesPlateforme().ecrire("sante:essai-lot6", "2"));
    expect(await reglagesDe(A).lire("sante:essai-lot6")).toBe("2");
    await expect(reglagesDe(B).lire("sante:essai-lot6")).rejects.toThrow(/plateforme/);
    await reglagesPlateforme().supprimer("sante:essai-lot6");
  });

  it("coût IA par organisation ; total de plateforme = somme", async () => {
    const m = new Date("2031-03-15T12:00:00Z");
    await avecOrganisation(A, () => enregistrerCoutIa("essai", 1.5, m));
    await avecOrganisation(B, () => enregistrerCoutIa("essai", 0.25, m));
    expect((await avecOrganisation(A, () => coutIaDuMois(m))).totalUsd).toBe(1.5);
    expect((await avecOrganisation(B, () => coutIaDuMois(m))).totalUsd).toBe(0.25);
    expect((await coutIaDuMois(m, { plateforme: true })).totalUsd).toBe(1.75);
  });
});

describe("T7.10 R8 — répartiteur", () => {
  it("réserve les jobs des DEUX organisations ; chaque handler voit getOrgId() = organisation du job", async () => {
    vus.orgs = [];
    // Plan BETA sans « textos » (59fc596) : B doit l'avoir pour que son SEND_SMS soit exécuté.
    await definirSurcharge(B, "textos", true, "test", await auteur());
    const passe = new Date(Date.now() - 60_000);
    await prismaPourOrg(prisma, A).scheduledJob.create({ data: { organizationId: A, type: "SEND_SMS", runAt: passe, payload: { lot6: true, qui: "A" } } });
    await prismaPourOrg(prisma, B).scheduledJob.create({ data: { organizationId: B, type: "SEND_SMS", runAt: new Date(passe.getTime() + 1000), payload: { lot6: true, qui: "B" } } });
    await executerJobsDus(50);
    expect([...vus.orgs].sort()).toEqual([A, B].sort()); // ordre de réservation non garanti
    const restants = await prismaPlateforme.$queryRaw<{ organizationId: string; status: string }[]>`
      SELECT "organizationId", status FROM "ScheduledJob" WHERE payload->>'lot6' = 'true' ORDER BY "runAt"`;
    expect(restants).toEqual([{ organizationId: A, status: "DONE" }, { organizationId: B, status: "DONE" }]);
  });
});

describe("T7.10 — tâches périodiques et modules de Exemple", () => {
  it("organisations actives : opératrice d'abord, B (membre actif), jamais C (aucun membre)", async () => {
    const actives = await organisationsActives();
    expect(actives[0]).toBe(A);
    expect(actives).toContain(B);
    expect(actives).not.toContain(C);
  });

  it("une tâche à module ne touche que les organisations qui ont le module", async () => {
    // Module 13 : les modules de l'étape 0 sont des alias de fonctions (fleet → flotte), réglées par surcharge.
    await definirSurcharge(B, "flotte", true, "test", await auteur());
    await definirSurcharge(A, "flotte", false, "test", await auteur());
    try {
      // D'autres organisations actives (plan BETA par défaut : flotte incluse) peuvent exister dans la base de test.
      const visees = await organisationsPour({ module: "fleet" });
      expect(visees).toContain(B);
      expect(visees).not.toContain(A);
      const vusTache: string[] = [];
      await pourChaqueOrganisation({ module: "fleet" }, async () => void vusTache.push(await getOrgId()));
      expect(vusTache).toContain(B);
      expect(vusTache).not.toContain(A);
    } finally {
      await retirerSurcharge(B, "flotte", await auteur());
      await retirerSurcharge(A, "flotte", await auteur());
    }
  });

  it("une tâche du CRM passe par chaque organisation active, dans son contexte ; une erreur n'arrête pas les autres", async () => {
    const vusTache: string[] = [];
    await expect(
      pourChaqueOrganisation({}, async (o) => {
        vusTache.push(await getOrgId());
        if (o === A) throw new Error("échec A");
      }),
    ).rejects.toThrow("échec A");
    expect(vusTache[0]).toBe(A);
    expect(vusTache).toContain(B);
  });

  it("un module de Exemple ne tourne JAMAIS pour B", async () => {
    expect(await organisationsPour({ operatrice: true })).toEqual([A]);
    const vusTache: string[] = [];
    await pourChaqueOrganisation({ operatrice: true }, async () => void vusTache.push(await getOrgId()));
    expect(vusTache).toEqual([A]);
    // Même appelée depuis B, une tâche de l'opératrice s'exécute dans l'opératrice.
    expect(await avecOrganisation(B, () => tacheOperatrice(() => getOrgId()))).toBe(A);
  });

  it("intégrations (.env) : celles de l'opératrice, null pour B ; envoi refusé pour B", async () => {
    expect(await integrationDe(A, "twilio")).not.toBeNull();
    for (const n of ["twilio", "meta", "google_ads", "postiz", "chatbotx"] as const) expect(await integrationDe(B, n)).toBeNull();
    await expect(exigerIntegration(B, "twilio")).rejects.toBeInstanceOf(IntegrationAbsente);
  });
});

describe("T7.10 R7 — fichiers et flux iCal par organisation", () => {
  it("jeton iCal par organisation : le jeton donne l'organisation", async () => {
    const tA = await avecOrganisation(A, () => getCalendarToken());
    const tB = await avecOrganisation(B, () => getCalendarToken());
    expect(tA).not.toBe(tB);
    expect(await orgDuJetonCalendrier(tA)).toBe(A);
    expect(await orgDuJetonCalendrier(tB)).toBe(B);
    expect(await orgDuJetonCalendrier("faux")).toBeNull();
  });

  it("fichier servi par nom : seulement à l'organisation dont une ligne le référence", async () => {
    const dB = prismaPourOrg(prisma, B);
    const doc = await dB.document.create({ data: { organizationId: B, nom: "plan.pdf", cheminFichier: "lot6-b.pdf", type: "application/pdf", taille: 1 } });
    const orgs = await organisationsDuFichier("lot6-b.pdf");
    expect(orgs).toEqual([B]);
    expect(accesFichierPermis(orgs, B)).toBe(true);
    expect(accesFichierPermis(orgs, A)).toBe(false);
    // Nom inconnu : comportement d'avant pour l'opératrice, refusé ailleurs.
    expect(accesFichierPermis(await organisationsDuFichier("inconnu-lot6.png"), A)).toBe(true);
    expect(accesFichierPermis(await organisationsDuFichier("inconnu-lot6.png"), B)).toBe(false);
    await dB.document.delete({ where: { id: doc.id } });
  });
});
