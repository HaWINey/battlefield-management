/**
 * Audit « 2e organisation » — JOBS, tâches périodiques, tâches « opératrice seulement », chat et cloche, CACHES en mémoire.
 *  - un job de B s'exécute dans B (ce qu'il écrit porte l'organisation de B) ; un job de B qui vise un id de A ne touche rien ;
 *  - pourChaqueOrganisation ne fait rien fuir ; tacheOperatrice ne tourne jamais pour B avec les identifiants de Exemple ;
 *  - un message / une notification de A n'est jamais lisible par un utilisateur de B (GET /api/notifications compris) ;
 *  - caches (identité, marque, droits, réglages, garde d'envoi, pastilles, espacement) : jamais la valeur de l'autre.
 *   RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { definirSurcharge, retirerSurcharge } from "@/lib/acces/administration";
import { droitsDe, hasFeature } from "@/lib/acces/droits";
import { liensMasques } from "@/lib/acces/menu";
import { lireCompteur } from "@/lib/acces/quotas";
import { executerJobsDus } from "@/lib/jobs/executer";
import { espacer, oublierEspacements } from "@/lib/jobs/espacement";
import { organisationsPour, pourChaqueOrganisation, tacheOperatrice } from "@/lib/organisation/taches";
import { integrationDe, type NomIntegration } from "@/lib/organisation/integrations";
import { lireBoite } from "@/lib/courriel/boite";
import { getIdentite, viderCacheIdentite } from "@/lib/organisation/parametres";
import { lireBrandKit, majBrandKit } from "@/lib/marque/brandkit";
import { reglagesDe } from "@/lib/reglages";
import { CLE_MODE_GARDE, ecrireModeGarde, modeGarde, oublierModeGarde } from "@/lib/envoi/garde";
import { compterPastilles, marquerVu } from "@/lib/pastilles";
import { etat as etatChat, messages as messagesChat, unMessage } from "@/lib/chat/service";
import { alerterChronometres } from "@/lib/jobs/chronometres";
import { avancerApresRdv } from "@/lib/leads/apres-rdv";
import { courrielsChatNonLus } from "@/lib/chat/courriel";
import { preparerBanc } from "./banc";
import { appelerRoute, definirReponseIa, enTantQue, sortants, viderSortants } from "./aides";
import { issue, poserEnv } from "./plan-aides";

const banc = preparerBanc();
const par = () => ({ id: banc().superviseur.id, name: banc().superviseur.nom });

/** Passe le répartiteur réel jusqu'à ce que ces jobs ne soient plus dus. */
async function executerJusqua(ids: string[]): Promise<void> {
  for (let i = 0; i < 15; i++) {
    // SQL brut : la garde ORG_SCOPED_MODELS (lib/prisma.ts) refuse ScheduledJob.count sans organizationId, même par prismaPlateforme.
    const [{ n }] = await prismaPlateforme.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM "ScheduledJob" WHERE id = ANY(${ids}) AND status IN ('PENDING', 'RUNNING') AND "runAt" <= now()`;
    if (!Number(n)) return;
    await executerJobsDus(100);
  }
}

const etatJob = async (id: string) =>
  (await prismaPlateforme.$queryRaw<{ status: string; erreur: string | null }[]>`SELECT status, payload->>'_erreur' AS erreur FROM "ScheduledJob" WHERE id = ${id}`)[0];

// ── Jobs ────────────────────────────────────────────────────────────────────────

describe("jobs de B", () => {
  it("[ISO-JOB-01] le ScheduledJob de B (id du banc) s'exécute DANS B : son lead, son compteur IA, l'appel IA au nom de B", async () => {
    const b = banc();
    const dbB = prismaPourOrg(prisma, b.B.id);
    await definirSurcharge(b.B.id, "ia_ocr_documents", true, "audit plan : job de B", par());
    try {
      await dbB.lead.update({ where: { id: b.B.donnees.leadId }, data: { description: `Je veux refaire ma salle de bain, début en mars ${b.B.marqueur}` } });
      await dbB.scheduledJob.update({ where: { id: b.B.donnees.scheduledJobId }, data: { type: "STRUCTURER_LEAD", status: "PENDING", runAt: new Date(Date.now() - 60_000), payload: { leadId: b.B.donnees.leadId } } });
      definirReponseIa(JSON.stringify({ type_projet: "salle de bain", echeancier: "mars" }));
      const appelsA = await lireCompteur(b.A.id, "ia:appels");
      viderSortants();
      await executerJusqua([b.B.donnees.scheduledJobId]);
      const s = (await sortants()).filter((x) => x.etape === "http" && /openrouter/.test(x.canal));
      expect(s.length).toBeGreaterThan(0);
      expect(s.every((x) => x.org === b.B.id)).toBe(true);
      expect((await etatJob(b.B.donnees.scheduledJobId)).status).toBe("DONE");
      expect((await dbB.lead.findUniqueOrThrow({ where: { id: b.B.donnees.leadId }, select: { details: true } })).details).not.toBeNull();
      expect(await lireCompteur(b.B.id, "ia:appels")).toBeGreaterThan(0);
      expect(await lireCompteur(b.A.id, "ia:appels")).toBe(appelsA);
      expect(await prismaPourOrg(prisma, b.rose.id).compteurUsage.count({ where: { cle: "ia:appels" } })).toBe(0);
    } finally {
      definirReponseIa("{}");
      viderSortants();
      await retirerSurcharge(b.B.id, "ia_ocr_documents", par());
    }
  });

  it("[ISO-JOB-02] un job de B qui vise le lead de A ne le lit ni ne le modifie (rien envoyé à l'IA avec les données de A)", async () => {
    const b = banc();
    await definirSurcharge(b.B.id, "ia_ocr_documents", true, "audit plan : job croisé", par());
    try {
      const avant = await prismaPourOrg(prisma, b.A.id).lead.findUniqueOrThrow({ where: { id: b.A.donnees.leadId } });
      const job = await prismaPourOrg(prisma, b.B.id).scheduledJob.create({ data: { organizationId: b.B.id, type: "STRUCTURER_LEAD", runAt: new Date(Date.now() - 60_000), payload: { leadId: b.A.donnees.leadId } } });
      viderSortants();
      await executerJusqua([job.id]);
      expect((await sortants()).filter((x) => x.texte.includes(b.A.marqueur))).toEqual([]);
      const apres = await prismaPourOrg(prisma, b.A.id).lead.findUniqueOrThrow({ where: { id: b.A.donnees.leadId } });
      expect(apres.details).toEqual(avant.details);
      expect(apres.updatedAt.getTime()).toBe(avant.updatedAt.getTime());
    } finally {
      viderSortants();
      await retirerSurcharge(b.B.id, "ia_ocr_documents", par());
    }
  });

  it("[ISO-JOB-03] un job de B dont la fonction n'est pas au plan (CAMPAGNE) n'est pas exécuté : FAILED « Fonction non incluse »", async () => {
    const b = banc();
    const job = await prismaPourOrg(prisma, b.B.id).scheduledJob.create({ data: { organizationId: b.B.id, type: "CAMPAGNE", runAt: new Date(Date.now() - 60_000), payload: { auditPlan: true } } });
    await executerJusqua([job.id]);
    const e = await etatJob(job.id);
    expect(e.status).toBe("FAILED");
    expect(e.erreur ?? "").toMatch(/Fonction non incluse/);
  });
});

// ── Tâches périodiques ──────────────────────────────────────────────────────────

describe("tâches périodiques (pourChaqueOrganisation)", () => {
  it("[ISO-JOB-04] chaque passage s'exécute dans SON organisation (A, B et Exemple visitées, getOrgId = l'organisation visitée)", async () => {
    const b = banc();
    const vus: [string, string][] = [];
    await pourChaqueOrganisation({}, async (orgId) => { vus.push([orgId, await getOrgId()]); });
    const ids = vus.map(([o]) => o);
    for (const o of [b.A.id, b.B.id, b.rose.id]) expect(ids).toContain(o);
    expect(vus.every(([o, actif]) => o === actif)).toBe(true);
  });

  it("[ISO-JOB-05] après les tâches périodiques réelles (chronomètres, après-RDV, chat, archivage), rien de A n'apparaît chez B ni chez Exemple", async () => {
    const b = banc();
    // Lignes créées par CES tâches seulement : instantané des ids avant, comparaison après. (Une fenêtre de temps
    // ramassait le job que ISO-JOB-02 venait de créer dans B avec l'id du lead de A dans sa charge utile.)
    const depuis = new Date(Date.now() - 10 * 60_000);
    const lignes = async (orgId: string): Promise<{ id: string }[]> => {
      const db = prismaPourOrg(prisma, orgId);
      const w = { where: { createdAt: { gte: depuis } } };
      return [
        ...(await db.notification.findMany(w)),
        ...(await db.todo.findMany(w)),
        ...(await db.activity.findMany(w)),
        ...(await db.scheduledJob.findMany(w)),
        ...(await db.leadMessage.findMany(w)),
      ];
    };
    const avant = new Map<string, Set<string>>();
    for (const o of [b.B, b.rose]) avant.set(o.id, new Set((await lignes(o.id)).map((x) => x.id)));
    await issue(() => pourChaqueOrganisation({}, () => alerterChronometres()));
    await issue(() => pourChaqueOrganisation({}, () => avancerApresRdv()));
    await issue(() => pourChaqueOrganisation({}, () => courrielsChatNonLus()));
    await issue(() => pourChaqueOrganisation({}, async (orgId) => prismaPourOrg(prisma, orgId).lead.updateMany({ where: { stage: { in: ["PERDU", "FINI"] }, archivedAt: null, updatedAt: { lt: new Date(Date.now() - 2 * 86_400_000) } }, data: { archivedAt: new Date() } })));
    const empreintesA = [b.A.marqueur, ...Object.values(b.A.donnees)];
    for (const o of [b.B, b.rose]) {
      const nouveau = JSON.stringify((await lignes(o.id)).filter((x) => !avant.get(o.id)!.has(x.id)));
      expect(empreintesA.filter((x) => nouveau.includes(x)), o.nom).toEqual([]);
    }
  });
});

// ── Tâches « opératrice seulement » ─────────────────────────────────────────────

describe("tâches opératrice seulement : jamais pour B avec les identifiants de Exemple", () => {
  it("[ISO-JOB-06] organisationsPour({ operatrice }) = Exemple seule ; tacheOperatrice s'exécute dans Exemple", async () => {
    const b = banc();
    expect(await organisationsPour({ operatrice: true })).toEqual([b.rose.id]);
    expect(await tacheOperatrice(() => getOrgId())).toBe(b.rose.id);
  });

  it("[ISO-JOB-07] un module absent du plan de B (flotte) n'est jamais exécuté pour B ; A (BETA) l'a", async () => {
    const b = banc();
    const orgs = await organisationsPour({ module: "fleet" });
    expect(orgs).not.toContain(b.B.id);
    expect(orgs).toContain(b.A.id);
  });

  const INTEGRATIONS: NomIntegration[] = ["twilio", "postiz", "chatbotx", "meta", "google_ads"];
  it.each(INTEGRATIONS)("[ISO-JOB-08] identifiants de Exemple (.env) posés : integrationDe(B, « %s ») reste vide", async (nom) => {
    const b = banc();
    const remettre = poserEnv({
      TWILIO_ACCOUNT_SID: "ACzzrose", TWILIO_AUTH_TOKEN: "jeton-rose", TWILIO_FROM_NUMBER: "+15815550199",
      POSTIZ_API_URL: "https://postiz.rose.invalid", POSTIZ_API_KEY: "cle-rose", CHATBOTX_API_URL: "https://chatbotx.rose.invalid", CHATBOTX_API_KEY: "cle-rose",
      META_SYSTEM_USER_TOKEN: "jeton-meta-rose", META_PAGE_ID: "page-rose", META_AD_ACCOUNT_ID: "123456789012345",
      GOOGLE_ADS_CUSTOMER_ID: "5550001234", GOOGLE_ADS_LOGIN_CUSTOMER_ID: "5550009876", GOOGLE_ADS_CLIENT_ID: "x", GOOGLE_ADS_CLIENT_SECRET: "y",
    });
    try {
      expect(await integrationDe(b.B.id, nom)).toBeNull();
      expect(await avecOrganisation(b.B.id, async () => integrationDe(await getOrgId(), nom))).toBeNull();
      expect(await integrationDe(b.rose.id, nom)).not.toBeNull(); // témoin : Exemple a bien les siens
    } finally {
      remettre();
    }
  });

  it("[ISO-JOB-09] B n'a pas de boîte courriel : jamais celle de Exemple", async () => {
    expect(await lireBoite(banc().B.id)).toBeNull();
  });
});

// ── Chat interne et cloche ──────────────────────────────────────────────────────

describe("chat interne et notifications de A, vus d'un utilisateur de B", () => {
  it("[ISO-JOB-10] GET /api/notifications : le membre des deux, dans B, ne voit pas SA notification de A ; il la voit dans A (témoin)", async () => {
    const b = banc();
    const dbA = prismaPourOrg(prisma, b.A.id);
    const n = await dbA.notification.create({ data: { organizationId: b.A.id, userId: b.membreDesDeux.id, type: "TEST_ISOLATION", titre: `Avis ${b.A.marqueur}`, corps: b.A.marqueur } });
    try {
      const dansB = await appelerRoute("GET", "/api/notifications", { utilisateur: b.membreDesDeux, org: b.B.id });
      expect(dansB.status).toBe(200);
      expect(dansB.texte).not.toContain(n.id);
      expect(dansB.texte).not.toContain(b.A.marqueur);
      const dansA = await appelerRoute("GET", "/api/notifications", { utilisateur: b.membreDesDeux, org: b.A.id });
      expect(dansA.texte).toContain(n.id);
    } finally {
      await dbA.notification.deleteMany({ where: { id: n.id } });
    }
  });

  it("[ISO-JOB-11] GET /api/notifications du propriétaire de B : aucune notification de A ni de Exemple", async () => {
    const b = banc();
    const r = await appelerRoute("GET", "/api/notifications", { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id });
    expect(r.status).toBe(200);
    for (const x of [b.A.marqueur, b.rose.marqueur, b.A.donnees.notificationId, b.rose.donnees.notificationId]) expect(r.texte).not.toContain(x);
  });

  it("[ISO-JOB-12] chat : le membre des deux, membre d'un canal de A, ne lit ni le canal ni le message de A depuis B", async () => {
    const b = banc();
    const dbA = prismaPourOrg(prisma, b.A.id);
    await dbA.chatMembre.create({ data: { organizationId: b.A.id, canalId: b.A.donnees.chatCanalId, userId: b.membreDesDeux.id } });
    try {
      const moiB = { id: b.membreDesDeux.id, role: "OFFICE" as const, orgId: b.B.id };
      const lire = await issue(() => enTantQue(b.membreDesDeux, b.B.id, () => messagesChat(moiB, b.A.donnees.chatCanalId, {})));
      expect(lire.ok ? JSON.stringify(lire.valeur) : "").not.toContain(b.A.marqueur);
      const un = await issue(() => enTantQue(b.membreDesDeux, b.B.id, () => unMessage(moiB, b.A.donnees.chatMessageId)));
      expect(un.ok ? JSON.stringify(un.valeur) : "").not.toContain(b.A.marqueur);
      const e = await enTantQue(b.membreDesDeux, b.B.id, () => etatChat(moiB));
      expect(e.canaux.map((c) => c.id)).not.toContain(b.A.donnees.chatCanalId);
      // Témoin : dans A, il le lit.
      const moiA = { id: b.membreDesDeux.id, role: "ADMIN" as const, orgId: b.A.id };
      expect(JSON.stringify(await enTantQue(b.membreDesDeux, b.A.id, () => messagesChat(moiA, b.A.donnees.chatCanalId, {})))).toContain(b.A.marqueur);
    } finally {
      await dbA.chatMembre.deleteMany({ where: { canalId: b.A.donnees.chatCanalId, userId: b.membreDesDeux.id } });
    }
  });

  it("[ISO-JOB-13] chat : le propriétaire de B ne lit pas le message de Exemple par son id", async () => {
    const b = banc();
    const moiB = { id: b.B.utilisateurs.proprietaire.id, role: "ADMIN" as const, orgId: b.B.id };
    const un = await issue(() => enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => unMessage(moiB, b.rose.donnees.chatMessageId)));
    expect(un.ok ? JSON.stringify(un.valeur) : "").not.toContain(b.rose.marqueur);
  });
});

// ── Caches en mémoire ───────────────────────────────────────────────────────────

describe("caches en mémoire : jamais la valeur de l'autre organisation", () => {
  it("[ISO-CACHE-01] identité : lue pour A puis pour B (même processus, getIdentite() sans argument) → chacune la sienne", async () => {
    const b = banc();
    expect((await avecOrganisation(b.A.id, () => getIdentite())).nom).toBe(b.A.nom);
    expect((await avecOrganisation(b.B.id, () => getIdentite())).nom).toBe(b.B.nom);
    expect((await avecOrganisation(b.A.id, () => getIdentite())).nom).toBe(b.A.nom);
  });

  it("[ISO-CACHE-02] identité : changer le nom de A ne change pas celui de B", async () => {
    const b = banc();
    const dbA = prismaPourOrg(prisma, b.A.id);
    await getIdentite(b.B.id); // en cache
    await dbA.organizationSettings.update({ where: { organizationId: b.A.id }, data: { nomCommercial: `${b.A.nom} renommée` } });
    viderCacheIdentite(b.A.id);
    try {
      expect((await getIdentite(b.A.id)).nom).toBe(`${b.A.nom} renommée`);
      expect((await getIdentite(b.B.id)).nom).toBe(b.B.nom);
    } finally {
      await dbA.organizationSettings.update({ where: { organizationId: b.A.id }, data: { nomCommercial: b.A.nom } });
      viderCacheIdentite(b.A.id);
    }
  });

  it("[ISO-CACHE-03] marque : la signature du BrandKit de A ne passe pas à B", async () => {
    const b = banc();
    await majBrandKit(b.A.id, { signatureCourriel: `Signé ${b.A.marqueur}` } as Parameters<typeof majBrandKit>[1]);
    try {
      expect((await getIdentite(b.A.id)).signature).toBe(`Signé ${b.A.marqueur}`);
      expect((await getIdentite(b.B.id)).signature).not.toContain(b.A.marqueur);
      expect(await lireBrandKit(b.B.id)).toBeNull();
    } finally {
      await prismaPourOrg(prisma, b.A.id).brandKit.deleteMany({});
      viderCacheIdentite(b.A.id);
    }
  });

  it("[ISO-CACHE-04] droits : lus pour A puis B → chacun son plan ; une surcharge de B ne change pas A (et l'inverse)", async () => {
    const b = banc();
    expect((await droitsDe(b.A.id)).planCode).toBe("BETA");
    expect((await droitsDe(b.B.id)).planCode).toBe("TEST_MINIMAL");
    await definirSurcharge(b.B.id, "crm", false, "audit cache", par());
    try {
      expect(await hasFeature(b.B.id, "crm")).toBe(false);
      expect(await hasFeature(b.A.id, "crm")).toBe(true);
    } finally {
      await retirerSurcharge(b.B.id, "crm", par());
    }
    await definirSurcharge(b.A.id, "comptabilite", false, "audit cache", par());
    try {
      expect(await hasFeature(b.A.id, "comptabilite")).toBe(false);
      expect((await droitsDe(b.B.id)).features.crm).toBe(true);
    } finally {
      await retirerSurcharge(b.A.id, "comptabilite", par());
    }
  });

  it("[ISO-CACHE-05] menu : les liens masqués de B et de A restent les leurs, quel que soit l'ordre de lecture", async () => {
    const b = banc();
    const a1 = await liensMasques(b.A.id);
    const b1 = await liensMasques(b.B.id);
    expect(b1).not.toEqual(a1);
    expect(await liensMasques(b.A.id)).toEqual(a1);
    expect(await liensMasques(b.B.id)).toEqual(b1);
  });

  it("[ISO-CACHE-06] réglages : écrire un réglage dans A ne le crée pas dans B", async () => {
    const b = banc();
    const cle = `audit.plan.${b.suffixe}`;
    await reglagesDe(b.A.id).ecrire(cle, "valeur-de-A");
    try {
      expect(await reglagesDe(b.B.id).lire(cle)).toBeNull();
      expect(await reglagesDe(b.rose.id).lire(cle)).toBeNull();
    } finally {
      await reglagesDe(b.A.id).supprimer(cle);
    }
  });

  it("[ISO-CACHE-07] garde d'envoi : passer A en « bloquant » ne change pas le mode de B (cache par organisation)", async () => {
    const b = banc();
    const modeB = await modeGarde(b.B.id);
    await avecOrganisation(b.A.id, () => ecrireModeGarde(modeB === "bloquant" ? "observation" : "bloquant"));
    try {
      expect(await modeGarde(b.A.id)).not.toBe(modeB);
      expect(await modeGarde(b.B.id)).toBe(modeB);
    } finally {
      await reglagesDe(b.A.id).supprimer(CLE_MODE_GARDE);
      oublierModeGarde(b.A.id);
    }
  });

  it("[ISO-CACHE-08] pastilles : un nouveau lead de A ne fait pas monter la pastille « leads » du membre des deux dans B", async () => {
    const b = banc();
    const u = b.membreDesDeux;
    await compterPastilles(u.id, "ADMIN", b.A.id);
    await compterPastilles(u.id, "OFFICE", b.B.id);
    await new Promise((r) => setTimeout(r, 20));
    const lead = await prismaPourOrg(prisma, b.A.id).lead.create({ data: { organizationId: b.A.id, title: `Lead pastille ${b.A.marqueur}` } });
    try {
      expect((await compterPastilles(u.id, "ADMIN", b.A.id)).leads).toBeGreaterThanOrEqual(1);
      expect((await compterPastilles(u.id, "OFFICE", b.B.id)).leads).toBe(0);
      const vuesB = await prismaPourOrg(prisma, b.B.id).vueSection.findMany({ where: { userId: u.id, cle: "leads" }, select: { vuJusqua: true } });
      await marquerVu(u.id, "ADMIN", "leads", b.A.id);
      expect(await prismaPourOrg(prisma, b.B.id).vueSection.findMany({ where: { userId: u.id, cle: "leads" }, select: { vuJusqua: true } })).toEqual(vuesB);
    } finally {
      await prismaPourOrg(prisma, b.A.id).lead.deleteMany({ where: { id: lead.id } });
    }
  });

  it("[ISO-CACHE-09] espacement (lib/jobs/espacement.ts) : une tâche espacée qui boucle sur les organisations rend le résultat de chacune, jamais celui d'une autre", async () => {
    const b = banc();
    oublierEspacements();
    const r = await espacer(`audit:plan:${b.suffixe}`, 3_600_000, () => pourChaqueOrganisation({}, async (orgId) => ({ orgId, actif: await getOrgId(), nom: (await getIdentite().catch(() => null))?.nom ?? null })));
    const parOrg = new Map((r ?? []).map((x) => [x.orgId, x]));
    expect(parOrg.get(b.A.id)?.nom).toBe(b.A.nom);
    expect(parOrg.get(b.B.id)?.nom).toBe(b.B.nom);
    expect([...parOrg.values()].every((x) => x.orgId === x.actif)).toBe(true);
    oublierEspacements();
  });
});
