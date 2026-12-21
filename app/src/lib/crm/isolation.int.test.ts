import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Étape 7, lot 5 — isolation du CRM (clients, leads, soumissions, estimations, campagnes, partenaires,
 * marketing) entre deux organisations (base jetable). Exemple (org_principale) et une organisation de test ont chacune
 * un client, un lead, une soumission (MÊME numéro : unique composite), une estimation, une campagne, un
 * partenaire et une dépense pub. L'organisation active est changée par avecOrganisation (le mécanisme réel
 * des points d'entrée sans session), jamais par un faux getOrgId.
 */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async () => undefined , texterAdminSeulement: async () => undefined, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));

import { prisma } from "@/lib/prisma";
import { avecOrganisation, getOrgId, prismaPourOrg, ContexteOrganisationManquant } from "@/lib/organisation/contexte";
import { dansOrgDeLigne, orgDeLigne } from "@/lib/organisation/ligne";
import { avecNumeroDevis } from "@/lib/devis-numero";
import { getClientsForSelect, getLeadsForSelect } from "@/lib/queries";
import { partenaireParCourriel, partenaireParTelephone } from "@/lib/partenaires/reponses";
import { traiterTexteEntrant } from "@/lib/sms-entrant";
import { infoConsentement } from "@/lib/partenaires/reference";
import { MCP_TOOLS_BY_NAME } from "@/lib/mcp/tools";

const A = "org_principale";
const B = "org_test_crm";
type Ids = { client: string; lead: string; quote: string; estimate: string; campagne: string; referrer: string; dest: string };
const ids: Record<string, Ids> = {};
const NUMERO = "SOU-2026-0001";

async function jeu(org: string, nom: string) {
  const db = prismaPourOrg(prisma, org);
  const client = await db.client.create({ data: { organizationId: org, name: `Client ${nom}`, email: `client-${org}@test.local`, contacts: { create: { organizationId: org, nom: `Contact ${nom}` } } } });
  const lead = await db.lead.create({
    data: {
      organizationId: org, title: `Lead ${nom}`, phone: "+14185550000", source: "AUTRE", clientId: client.id,
      qualificationData: { reference: { referrerId: "x", consentement: "EN_ATTENTE" } },
      contacts: { create: { organizationId: org, nom: `Contact lead ${nom}`, telephone: "418 555-0000" } },
      messages: { create: { organizationId: org, channel: "SMS", direction: "INBOUND", body: `Bonjour ${nom}` } },
    },
  });
  const quote = await db.quote.create({
    data: { organizationId: org, numero: NUMERO, clientId: client.id, leadId: lead.id, sousTotal: 100, tps: 5, tvq: 9.98, total: 114.98, lignes: { create: { organizationId: org, description: `Pavage ${nom}`, quantite: 1, prixUnitaire: 100, montant: 100, ordre: 0 } } },
  });
  const estimate = await db.estimate.create({
    data: { organizationId: org, titre: `Estimation ${nom}`, typeSoumission: "EXTERIEUR", leadId: lead.id, options: { create: { organizationId: org, numero: 1, titre: "Option 1" } } },
  });
  const referrer = await db.referrer.create({ data: { organizationId: org, nom: `Partenaire ${nom}`, type: "Courtier", email: "meme@partenaire.test", phone: "+14185559999", dernierContactAt: new Date() } });
  await db.ententePartenaire.create({ data: { organizationId: org, referrerId: referrer.id, modele: "courtiers", statut: "ENVOYEE" } });
  const campagne = await db.campagne.create({
    data: { organizationId: org, nom: `Campagne ${nom}`, sujet: "s", corps: "c", destinataires: { create: { organizationId: org, nom: `Dest ${nom}`, email: `d-${org}@test.local`, clientId: client.id } } },
    include: { destinataires: true },
  });
  await db.adInsight.create({ data: { organizationId: org, platform: "META", date: new Date("2026-11-01"), campaignId: "c1", campaignName: `Pub ${nom}`, spend: 10, impressions: 1, clicks: 1, leads: 0 } });
  ids[org] = { client: client.id, lead: lead.id, quote: quote.id, estimate: estimate.id, campagne: campagne.id, referrer: referrer.id, dest: campagne.destinataires[0].id };
}

beforeAll(async () => {
  await prisma.organization.create({ data: { id: B, nom: "Entreprise de test du CRM" } });
  await jeu(A, "Exemple");
  await jeu(B, "B");
});

afterAll(async () => {
  await prisma.$disconnect();
});

const dansB = <T,>(fn: () => Promise<T>) => avecOrganisation(B, fn);

/**
 * Audit M3 (passe 21) : plus de repli implicite sur l'opératrice. En mode strict (production visée), un appel SANS
 * organisation posée lève ContexteOrganisationManquant ; chaque point d'entrée pose la sienne (ligne, canal, opératrice
 * dite explicitement). Le mode est forcé ici pour que la vérification tienne aussi quand la suite tourne en « journal ».
 */
async function enStrict<T>(fn: () => Promise<T>): Promise<T> {
  const avant = process.env.ORG_REPLI_OPERATRICE;
  process.env.ORG_REPLI_OPERATRICE = "strict";
  try {
    return await fn();
  } finally {
    if (avant === undefined) delete process.env.ORG_REPLI_OPERATRICE;
    else process.env.ORG_REPLI_OPERATRICE = avant;
  }
}

describe("lot 5 : garde et uniques composites", () => {
  it("refuse une lecture sans organisation", async () => {
    await expect(prisma.lead.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.quote.count()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.referrer.findFirst()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    await expect(prisma.campagne.findMany()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("permet le même numéro de soumission dans les deux organisations, pas deux fois dans la même", async () => {
    const a = await prismaPourOrg(prisma, A).quote.findUnique({ where: { organizationId_numero: { organizationId: A, numero: NUMERO } } });
    const b = await prismaPourOrg(prisma, B).quote.findUnique({ where: { organizationId_numero: { organizationId: B, numero: NUMERO } } });
    expect(a?.id).toBe(ids[A].quote);
    expect(b?.id).toBe(ids[B].quote);
    await expect(prismaPourOrg(prisma, B).quote.create({ data: { organizationId: B, numero: NUMERO, sousTotal: 0, tps: 0, tvq: 0, total: 0 } })).rejects.toThrow();
  });

  it("dépense du visualiseur et statistiques pub : une ligne par organisation pour la même clé", async () => {
    for (const org of [A, B]) await prismaPourOrg(prisma, org).visualiseurDepense.create({ data: { organizationId: org, day: "2026-11-16", totalUsd: 1 } });
    expect(await prismaPourOrg(prisma, B).visualiseurDepense.count()).toBe(1);
    expect(await prismaPourOrg(prisma, B).adInsight.count()).toBe(1);
  });
});

describe("lot 5 : numérotation SOU- par organisation", () => {
  it("B commence à 0001 de l'année suivante sans toucher la séquence de A, A continue", async () => {
    const nb = await dansB(() => avecNumeroDevis(async (tx, numero, organizationId) => {
      await tx.quote.create({ data: { organizationId, numero, sousTotal: 0, tps: 0, tvq: 0, total: 0 } });
      return { numero, organizationId };
    }, 2027));
    expect(nb).toEqual({ numero: "SOU-2027-0001", organizationId: B });
    // Repli implicite retiré (mode strict) : l'appelant pose l'organisation, comme chaque point d'entrée réel.
    const na = await avecOrganisation(A, () => avecNumeroDevis(async (_tx, numero, organizationId) => ({ numero, organizationId }), 2026));
    expect(na).toEqual({ numero: "SOU-2026-0002", organizationId: A });
    const nb2 = await dansB(() => avecNumeroDevis(async (_tx, numero) => numero, 2026));
    expect(nb2).toBe("SOU-2026-0002");
    await expect(enStrict(() => avecNumeroDevis(async (_tx, numero) => numero, 2026))).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });
});

describe("lot 5 : listes et recherches de B ne voient rien de A", () => {
  it("listes de sélection (clients, leads)", async () => {
    const clients = await dansB(() => getClientsForSelect());
    expect(clients.map((c) => c.label)).toEqual(["Client B"]);
    const leads = JSON.stringify(await dansB(() => getLeadsForSelect()));
    expect(leads).toContain("Lead B");
    expect(leads).not.toContain("Lead Exemple");
  });

  it("outils MCP : clients, leads, soumissions, estimation", async () => {
    const t = (n: string, a: Record<string, unknown>) => dansB(async () => JSON.stringify(await MCP_TOOLS_BY_NAME.get(n)!.handler(a).catch((e: Error) => e.message)));
    expect(await t("search_clients", { query: "Client" })).not.toContain("Client Exemple");
    expect(await t("search_clients", { query: "Client" })).toContain("Client B");
    const leads = await t("list_leads", {});
    expect(leads).toContain("Lead B");
    expect(leads).not.toContain("Lead Exemple");
    const quotes = await t("list_quotes", {});
    expect(quotes).toContain(ids[B].quote);
    expect(quotes).not.toContain(ids[A].quote);
    // Même numéro dans les deux : B obtient SA soumission ; l'id de A est introuvable dans B.
    expect(await t("get_quote", { id: NUMERO })).toContain("Pavage B");
    expect(await t("get_quote", { id: ids[A].quote })).not.toContain("Pavage Exemple");
    expect(await t("detail_estimation", { id: ids[A].estimate })).not.toContain("Estimation Exemple");
  });

  it("campagnes, partenaires, ententes, messages", async () => {
    const db = prismaPourOrg(prisma, B);
    expect((await db.campagne.findMany()).map((c) => c.nom)).toEqual(["Campagne B"]);
    expect(await db.campagneDestinataire.count()).toBe(1);
    expect((await db.ententePartenaire.findMany({ include: { referrer: true } })).map((e) => e.referrer.nom)).toEqual(["Partenaire B"]);
    expect(await db.leadMessage.count()).toBe(1);
    // Même courriel et même téléphone de partenaire dans les deux : chacun trouve le sien.
    expect((await dansB(() => partenaireParCourriel("meme@partenaire.test")))?.id).toBe(ids[B].referrer);
    expect((await avecOrganisation(A, () => partenaireParCourriel("meme@partenaire.test")))?.id).toBe(ids[A].referrer);
    expect((await dansB(() => partenaireParTelephone("+14185559999")))?.id).toBe(ids[B].referrer);
    await expect(enStrict(() => partenaireParCourriel("meme@partenaire.test"))).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("texto entrant : le numéro connu chez A et B rattache au lead de l'organisation du canal", async () => {
    const r = await dansB(() => traiterTexteEntrant({ phone: "+14185550000", text: "Allo", providerId: "SM-lot5-b" }));
    expect(r.leadId).toBe(ids[B].lead);
    // Webhook Twilio : l'organisation du canal est posée par la route (avecOrganisation(orgDuNumeroTwilio(To))).
    const r2 = await avecOrganisation(A, () => traiterTexteEntrant({ phone: "+14185550000", text: "Allo", providerId: "SM-lot5-a" }));
    expect(r2.leadId).toBe(ids[A].lead);
    await expect(enStrict(() => traiterTexteEntrant({ phone: "+14185550000", text: "Allo", providerId: "SM-lot5-x" }))).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });
});

describe("lot 5 : pages publiques sans session — organisation de la ligne", () => {
  it("orgDeLigne / dansOrgDeLigne (signature de soumission, consentement, partenaire, infolettre)", async () => {
    expect(await orgDeLigne("Quote", "id", ids[B].quote)).toBe(B);
    expect(await orgDeLigne("Lead", "id", ids[A].lead)).toBe(A);
    expect(await orgDeLigne("Quote", "id", "inconnu")).toBeNull();
    // Page de signature /soumission/<id>/<sig> : la soumission de B se lit dans B même si l'organisation par défaut est Exemple.
    const lue = await dansOrgDeLigne("Quote", "id", ids[B].quote, async () => {
      const q = await prismaPourOrg(prisma, await getOrgId()).quote.findUnique({ where: { id: ids[B].quote }, include: { lignes: true } });
      return { org: await getOrgId(), ligne: q?.lignes[0]?.description };
    });
    expect(lue).toEqual({ org: B, ligne: "Pavage B" });
    // Ligne inconnue : exécutée dans l'organisation par défaut, la page répond « introuvable » comme avant.
    expect(await dansOrgDeLigne("Quote", "id", "inconnu", () => getOrgId())).toBe(A);
    // Consentement partenaire (lead de B) : lu dans B.
    expect((await dansOrgDeLigne("Lead", "id", ids[B].lead, () => infoConsentement(ids[B].lead)))?.lead.title).toBe("Lead B");
    expect(await avecOrganisation(A, () => infoConsentement(ids[B].lead))).toBeNull();
    await expect(enStrict(() => infoConsentement(ids[B].lead))).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    expect(await dansOrgDeLigne("Referrer", "id", ids[B].referrer, () => getOrgId())).toBe(B);
    expect(await dansOrgDeLigne("CampagneDestinataire", "id", ids[B].dest, () => getOrgId())).toBe(B);
  });
});
