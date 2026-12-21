/**
 * Audit « 2e organisation » — FLUX : entrants (Meta Lead Ads, Twilio, ChatbotX, formulaire du site), sortants simulés de B
 * (soumission, texto, relance, Messenger, PDF, garde d'envoi) et politique de PRIX de B.
 *  - un entrant DESTINÉ à A arrive chez A et nulle part ailleurs ; canal inconnu → rejeté (pas « par défaut chez Exemple ») ;
 *    le même numéro de téléphone est semé dans A, B et Exemple : le rapprochement ne traverse pas les organisations ;
 *  - ce que B envoie porte SON nom et SON identité, jamais celle de Exemple ; sans intégration propre, rien ne part ;
 *  - la garde d'envoi de B est BLOQUANTE par défaut (voulu) ; le calcul d'une soumission de B suit SA politique de prix.
 *   RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));
// Réponses Messenger / Instagram : le corps passé au client ChatbotX est noté (envoiBloque l'arrête avant tout fetch).
const h = vi.hoisted(() => ({ cbx: [] as { chemin: string; corps: unknown; org: string | null }[] }));
vi.mock("@/lib/mcp/outils-chatbot", async (orig) => {
  const vrai = (await orig()) as Record<string, unknown> & { cbx: (c: string, i?: { body?: unknown }) => Promise<unknown> };
  return {
    ...vrai,
    cbx: async (chemin: string, init?: { body?: unknown }) => {
      const org = await import("@/lib/organisation/contexte").then((m) => m.getOrgId()).catch(() => null);
      h.cbx.push({ chemin, corps: init?.body, org });
      return vrai.cbx(chemin, init);
    },
  };
});

import React from "react";
import { createHmac } from "node:crypto";
import type { ScheduledJob } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { getIdentite, viderCacheIdentite } from "@/lib/organisation/parametres";
import { leadMetaDejaImporte } from "@/lib/marketing/lead-ads-import";
import { signatureTwilio } from "@/lib/twilio";
import { sendQuoteToClient } from "@/lib/actions/send-quote";
import { startChat } from "@/lib/sms";
import { textoSoumission } from "@/lib/soumission-courriel";
import { publicSignUrl } from "@/lib/public-link";
import { traiterSuiviSoumission } from "@/lib/actions/soumission-followup";
import { repondreSocial } from "@/lib/chatbot/fil-social";
import { entreprisePdf } from "@/lib/marque/serveur";
import { garderEnvoi, modeGarde, oublierModeGarde } from "@/lib/envoi/garde";
import { estimerSoumission } from "@/lib/soumission-estimate";
import { calculerCout } from "@/lib/soumission-pricing";
import { preparerBanc, type OrgBanc } from "./banc";
import { appelerAction, appelerRoute, definirReponseIa, enTantQue, sortants, viderSortants } from "./aides";
import { aleatoire, avecReponsesHttp, empreinteOperatrice, issue, json, poserEnv, tracesDeOperatrice, type EmpreinteOperatrice } from "./plan-aides";

// JSX « classique » sous vitest : QuotePdf (sans import de React) a besoin d'un React global pour la route du PDF.
(globalThis as { React?: unknown }).React ??= React;

const banc = preparerBanc();
let rose: EmpreinteOperatrice;
let remettreEnv: () => void = () => undefined;
/** Même numéro dans A, B et Exemple. */
const TEL = `+1418${aleatoire(7)}`;
const NUMERO_A = `+1581${aleatoire(7)}`;
const leadsTel: Record<string, string> = {};
const PAGE_A = `zzpagea${aleatoire(8)}`;
const PAGE_OPERATRICE = `zzpagerose${aleatoire(8)}`;
/** Compte ChatbotX (espace de travail) de A : passé par le serveur d'outils dans `x-chatbotx-compte` (ou `?compte=`). */
const CBX_A = `zzcbxa${aleatoire(8)}`;
const IDENTITE_B = { telephone: "418 555-0199", licenceRbq: "5555-0000-01", numeroTps: "111111111RT0001", numeroTvq: "2222222222TQ0001", courriel: "bravo@test.local", signatureCommunications: "L'équipe Bravo" };

const orgs = (): OrgBanc[] => [banc().A, banc().B, banc().rose];

beforeAll(async () => {
  const b = banc();
  remettreEnv = poserEnv({
    META_APP_SECRET: "secret-meta-audit", META_PAGE_ID: PAGE_OPERATRICE, META_SYSTEM_USER_TOKEN: "jeton-systeme-audit",
    TWILIO_AUTH_TOKEN: "jeton-twilio-audit", TWILIO_WEBHOOK_URL: "https://crm.example.com/api/webhooks/twilio-sms", TWILIO_FROM_NUMBER: "+15815550199",
    CHATBOT_RDV_TOKEN: "jeton-chatbot-audit", INTAKE_SECRET: "secret-intake-audit",
  });
  const p = await prismaPourOrg(prisma, b.rose.id).organizationSettings.findUnique({ where: { organizationId: b.rose.id } });
  rose = empreinteOperatrice(p as unknown as Record<string, unknown>);
  // Identité de B remplie (sinon « pas de trace de Exemple » serait trivial).
  await prismaPourOrg(prisma, b.B.id).organizationSettings.update({ where: { organizationId: b.B.id }, data: IDENTITE_B });
  viderCacheIdentite(b.B.id);
  for (const o of orgs()) {
    const l = await prismaPourOrg(prisma, o.id).lead.create({ data: { organizationId: o.id, title: `Lead téléphone ${o.marqueur}`, phone: TEL, description: `Même numéro ${o.marqueur}` } });
    leadsTel[o.id] = l.id;
  }
  // Page Facebook de A : liaison ACTIVE (accès partenaire), posée comme l'opératrice l'approuverait.
  await prismaPourOrg(prisma, b.A.id).liaisonPub.create({ data: { organizationId: b.A.id, type: "META_PAGE", numero: PAGE_A, numeroActif: PAGE_A, etat: "ACTIVE" } });
  // Canaux entrants de A (lot 11, table CanalEntrant), posés comme la console de la plateforme les attribuerait :
  // son numéro de textos, son site et son compte ChatbotX. Exemple n'a aucune ligne : ses canaux du .env (semis) restent les siens.
  await prismaPourOrg(prisma, b.A.id).canalEntrant.createMany({ data: [
    { organizationId: b.A.id, type: "TWILIO_NUMERO", valeur: NUMERO_A },
    { organizationId: b.A.id, type: "SITE_ORIGINE", valeur: "site-alpha.test" },
    { organizationId: b.A.id, type: "CHATBOTX_COMPTE", valeur: CBX_A },
  ] });
}, 60_000);

afterAll(async () => {
  remettreEnv();
  const b = banc();
  // Exemple n'est jamais supprimée : on retire ce que les entrants ont pu y créer (leads de ce numéro, messages).
  const dbR = prismaPourOrg(prisma, b.rose.id);
  await dbR.leadMessage.deleteMany({ where: { lead: { phone: TEL } } }).catch(() => undefined);
  await dbR.todo.deleteMany({ where: { lead: { phone: TEL } } }).catch(() => undefined);
  await dbR.lead.deleteMany({ where: { phone: TEL } }).catch(() => undefined);
  await dbR.lead.deleteMany({ where: { description: { contains: b.A.marqueur } } }).catch(() => undefined);
});

/** Leads (et messages) qui portent ce numéro ou ce texte, par organisation. */
async function traces(o: OrgBanc, quoi: { leadgen?: string; sid?: string; texte?: string }) {
  const db = prismaPourOrg(prisma, o.id);
  return {
    meta: quoi.leadgen ? await avecOrganisation(o.id, () => leadMetaDejaImporte(quoi.leadgen!)) : null,
    messages: quoi.sid ? await db.leadMessage.count({ where: { providerId: quoi.sid } }) : 0,
    leads: quoi.texte ? await db.lead.count({ where: { OR: [{ description: { contains: quoi.texte } }, { title: { contains: quoi.texte } }] } }) : 0,
  };
}

// ── Entrants ────────────────────────────────────────────────────────────────────

const signerMeta = (corps: string) => `sha256=${createHmac("sha256", "secret-meta-audit").update(corps, "utf8").digest("hex")}`;

async function webhookMeta(leadgen: string, page: string | null) {
  const value: Record<string, unknown> = { leadgen_id: leadgen, form_id: "zzform" };
  if (page) value.page_id = page;
  const corps = JSON.stringify({ object: "page", entry: [{ ...(page ? { id: page } : {}), time: Date.now(), changes: [{ field: "leadgen", value }] }] });
  return avecReponsesHttp(
    (url) => {
      if (!/facebook\.com$/.test(url.hostname)) return null;
      if (url.pathname.includes(leadgen)) {
        return json({ id: leadgen, created_time: new Date().toISOString(), form_id: "zzform", field_data: [
          { name: "full_name", values: [`Client Meta ${banc().A.marqueur}`] }, { name: "phone_number", values: [TEL] }, { name: "email", values: [`meta-${leadgen}@test.local`] },
        ] });
      }
      if (url.pathname.includes("zzform")) return json({ id: "zzform", name: "Formulaire audit" });
      if (page && url.pathname.includes(page)) return json({ id: page, access_token: "jeton-page-audit" });
      return null;
    },
    () => appelerRoute("POST", "/api/webhooks/meta-leads", { corps, entetes: { "content-type": "application/json", "x-hub-signature-256": signerMeta(corps) } }),
  );
}

describe("entrants : Meta Lead Ads", () => {
  // ISO-ENTRANT-05..11 : lot 11 du rapport (canaux entrants par compagnie, lib/organisation/canaux.ts).
  const L = `zzleadgen${aleatoire(10)}`;
  let avantB: unknown;
  let avantOperatrice: unknown;
  beforeAll(async () => {
    const b = banc();
    avantB = await prismaPourOrg(prisma, b.B.id).lead.findUnique({ where: { id: leadsTel[b.B.id] } });
    avantOperatrice = await prismaPourOrg(prisma, b.rose.id).lead.findUnique({ where: { id: leadsTel[b.rose.id] } });
    await webhookMeta(L, PAGE_A);
  }, 60_000);

  it("[ISO-ENTRANT-01] un lead Meta de la page de A arrive chez A", async () => {
    expect((await traces(banc().A, { leadgen: L })).meta).not.toBeNull();
  });

  it.each(["B", "rose"] as const)("[ISO-ENTRANT-02] un lead Meta de la page de A n'arrive pas chez %s", async (cle) => {
    expect((await traces(banc()[cle], { leadgen: L })).meta).toBeNull();
  });

  it("[ISO-ENTRANT-03] même numéro de téléphone : le lead de B et celui de Exemple ne sont ni fusionnés ni modifiés par le lead Meta de A", async () => {
    const b = banc();
    expect(await prismaPourOrg(prisma, b.B.id).lead.findUnique({ where: { id: leadsTel[b.B.id] } })).toEqual(avantB);
    expect(await prismaPourOrg(prisma, b.rose.id).lead.findUnique({ where: { id: leadsTel[b.rose.id] } })).toEqual(avantOperatrice);
  });

  it("[ISO-ENTRANT-04] page Facebook INCONNUE : lead ignoré, créé nulle part (ni chez Exemple)", async () => {
    const L2 = `zzleadgen${aleatoire(10)}`;
    const r = await webhookMeta(L2, `zzinconnue${aleatoire(6)}`);
    expect(r.status).toBe(200);
    for (const o of orgs()) expect((await traces(o, { leadgen: L2 })).meta, o.nom).toBeNull();
  });

  it("[ISO-ENTRANT-05] notification Meta SANS page : rejetée, pas classée « par défaut chez Exemple »", async () => {
    const L3 = `zzleadgen${aleatoire(10)}`;
    await webhookMeta(L3, null);
    expect((await traces(banc().rose, { leadgen: L3 })).meta).toBeNull();
  });
});

function corpsTwilio(params: Record<string, string>) {
  const url = process.env.TWILIO_WEBHOOK_URL!;
  return { corps: new URLSearchParams(params).toString(), entetes: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signatureTwilio("jeton-twilio-audit", url, params) } };
}

describe("entrants : texto Twilio", () => {
  // ISO-ENTRANT-05..11 : lot 11 du rapport (canaux entrants par compagnie, lib/organisation/canaux.ts).
  const sidA = `SMzzA${aleatoire(12)}`;
  const sidInconnu = `SMzzX${aleatoire(12)}`;
  beforeAll(async () => {
    const b = banc();
    const a = corpsTwilio({ MessageSid: sidA, From: TEL, To: NUMERO_A, Body: `Bonjour, une question ${b.A.marqueur}`, NumMedia: "0" });
    await appelerRoute("POST", "/api/webhooks/twilio-sms", a);
    const x = corpsTwilio({ MessageSid: sidInconnu, From: TEL, To: `+1999${aleatoire(7)}`, Body: `Numéro inconnu ${b.A.marqueur}`, NumMedia: "0" });
    await appelerRoute("POST", "/api/webhooks/twilio-sms", x);
  }, 60_000);

  it("[ISO-ENTRANT-06] un texto envoyé au numéro de A arrive chez A, sur le lead de A qui a ce numéro", async () => {
    const b = banc();
    expect((await traces(b.A, { sid: sidA })).messages).toBe(1);
    expect(await prismaPourOrg(prisma, b.A.id).leadMessage.count({ where: { providerId: sidA, leadId: leadsTel[b.A.id] } })).toBe(1);
  });

  it.each(["B", "rose"] as const)("[ISO-ENTRANT-07] un texto envoyé au numéro de A n'est rattaché à aucun lead de %s (même numéro semé chez lui)", async (cle) => {
    expect((await traces(banc()[cle], { sid: sidA })).messages).toBe(0);
  });

  it("[ISO-ENTRANT-08] texto vers un numéro INCONNU : rejeté, rien chez Exemple ni ailleurs", async () => {
    for (const o of orgs()) expect((await traces(o, { sid: sidInconnu })).messages, o.nom).toBe(0);
  });

  it("[ISO-ENTRANT-09] signature Twilio invalide : 403, rien n'est créé", async () => {
    const sid = `SMzzS${aleatoire(12)}`;
    const p = corpsTwilio({ MessageSid: sid, From: TEL, To: NUMERO_A, Body: "x", NumMedia: "0" });
    const r = await appelerRoute("POST", "/api/webhooks/twilio-sms", { ...p, entetes: { ...p.entetes, "x-twilio-signature": "faux" } });
    expect(r.status).toBe(403);
    for (const o of orgs()) expect((await traces(o, { sid })).messages).toBe(0);
  });
});

describe("entrants : ChatbotX et formulaire du site destinés à A", () => {
  // ISO-ENTRANT-05..11 : lot 11 du rapport (canaux entrants par compagnie, lib/organisation/canaux.ts).
  it("[ISO-ENTRANT-10] une demande ChatbotX (Messenger de A) n'est classée ni chez Exemple ni sur le lead de Exemple au même numéro", async () => {
    const b = banc();
    const avantOperatrice = await prismaPourOrg(prisma, b.rose.id).lead.count({ where: { phone: TEL } });
    const todosOperatrice = await prismaPourOrg(prisma, b.rose.id).todo.count({ where: { leadId: leadsTel[b.rose.id] } });
    const r = await appelerRoute("POST", "/api/chatbot/rdv", {
      entetes: { authorization: "Bearer jeton-chatbot-audit", "x-chatbotx-compte": CBX_A },
      corps: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "enregistrer_demande", arguments: { prenom: "Client", nom: "Messenger", telephone: TEL, type_projet: "cuisine", ville: "Québec", details: `Demande ${b.A.marqueur}`, canal: "messenger" } } },
    });
    expect(r.status).toBe(200);
    expect(await prismaPourOrg(prisma, b.rose.id).lead.count({ where: { phone: TEL } })).toBe(avantOperatrice);
    expect(await prismaPourOrg(prisma, b.rose.id).todo.count({ where: { leadId: leadsTel[b.rose.id] } })).toBe(todosOperatrice);
    expect(await prismaPourOrg(prisma, b.rose.id).activity.count({ where: { leadId: leadsTel[b.rose.id], contenu: { contains: b.A.marqueur } } })).toBe(0);
  });

  it("[ISO-ENTRANT-11] un lead du formulaire du site d'une autre compagnie (A) n'est pas créé chez Exemple", async () => {
    const b = banc();
    const texte = `Site de A ${b.A.marqueur} ${aleatoire(5)}`;
    await appelerRoute("POST", "/api/leads/intake", {
      entetes: { "x-intake-secret": "secret-intake-audit", "x-forwarded-host": "site-alpha.test", origin: "https://site-alpha.test" },
      corps: { prenom: "Client", nom: "Site", telephone: TEL, courriel: `site-${aleatoire(5)}@test.local`, type_projet: "cuisine", message: texte, consent: true },
    });
    expect((await traces(b.rose, { texte })).leads).toBe(0);
    expect((await traces(b.B, { texte })).leads).toBe(0);
  });
});

// ── Sortants simulés de B ───────────────────────────────────────────────────────

describe("sortants de B : son identité, jamais celle de Exemple", () => {
  it("[ISO-SORTANT-01] précondition : l'identité de B est la sienne (nom, téléphone, RBQ), sans trace de Exemple", async () => {
    const id = await getIdentite(banc().B.id);
    expect(id.nom).toBe(banc().B.nom);
    expect(tracesDeOperatrice(JSON.stringify({ ...id, marque: undefined }), rose)).toEqual([]);
  });

  it("[ISO-SORTANT-02] courriel de soumission de B (sendQuoteToClient) : texte au nom de B, aucune trace de Exemple", async () => {
    const b = banc();
    viderSortants();
    await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, sendQuoteToClient, b.B.donnees.quoteId, { viaEmail: true, viaSms: true });
    const s = (await sortants()).filter((x) => x.etape === "garde" && x.canal === "COURRIEL");
    expect(s.length).toBeGreaterThan(0);
    for (const x of s) {
      expect(x.org).toBe(b.B.id);
      expect(x.texte).toContain(b.B.nom);
      expect(tracesDeOperatrice(x.texte, rose)).toEqual([]);
    }
  });

  it("[ISO-SORTANT-03] B sans boîte courriel ni Twilio : la soumission ne part PAS (refus clair « boîte »), rien par la boîte ni le numéro de Exemple", async () => {
    const b = banc();
    viderSortants();
    const r = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, sendQuoteToClient, b.B.donnees.quoteId, { viaEmail: true, viaSms: true });
    expect(r.ok && (r.valeur as { ok: boolean }).ok).toBe(false);
    expect(r.ok ? (r.valeur as { error?: string }).error ?? "" : r.message).toMatch(/bo[iî]te/i);
    expect((await sortants()).filter((x) => x.etape === "bloque" && (x.canal === "courriel" || x.canal === "texto"))).toEqual([]);
    expect((await prismaPourOrg(prisma, b.B.id).quote.findUniqueOrThrow({ where: { id: b.B.donnees.quoteId } })).status).toBe("BROUILLON");
  });

  it("[ISO-SORTANT-04] texto de soumission de B : au nom de B, aucune trace de Exemple ; sans Twilio propre il ne part pas par celui de Exemple", async () => {
    const b = banc();
    viderSortants();
    const texte = await avecOrganisation(b.B.id, async () => textoSoumission(await getIdentite(), { prenom: "Client", numero: b.B.donnees.quoteNumero, lien: publicSignUrl(b.B.donnees.quoteId) }));
    const r = await issue(() => enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => startChat("418-555-0102", texte, { categorie: "CLIENT_TRANSACTION", source: "audit" })));
    expect(r.ok).toBe(false);
    const s = await sortants();
    const garde = s.filter((x) => x.etape === "garde" && x.canal === "SMS");
    expect(garde.length).toBe(1);
    expect(garde[0].texte).toContain(b.B.nom);
    expect(tracesDeOperatrice(garde[0].texte, rose)).toEqual([]);
    expect(s.filter((x) => x.etape === "bloque" && x.canal === "texto")).toEqual([]);
  });

  it("[ISO-SORTANT-05] relance de soumission de B (job SUIVI_SOUMISSION, 14 h) : texte au nom de B, aucune trace de Exemple, rien par Twilio de Exemple", async () => {
    const b = banc();
    viderSortants();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-13T19:00:00Z") });
    try {
      await issue(() => enTantQue(null, b.B.id, () => traiterSuiviSoumission({ id: "zz-audit", payload: { leadId: b.B.donnees.leadId, step: "10j", canal: "texto" } })));
    } finally {
      vi.useRealTimers();
    }
    const s = await sortants();
    const garde = s.filter((x) => x.etape === "garde");
    expect(garde.length).toBeGreaterThan(0);
    for (const x of garde) {
      expect(x.texte).toContain(b.B.nom);
      expect(tracesDeOperatrice(x.texte, rose)).toEqual([]);
    }
    expect(s.filter((x) => x.etape === "bloque" && x.canal === "texto")).toEqual([]);
  });

  it("[ISO-SORTANT-06] heures de silence : à 23 h, la relance automatique de B ne part pas (reportée)", async () => {
    const b = banc();
    const job = await prismaPourOrg(prisma, b.B.id).scheduledJob.create({ data: { organizationId: b.B.id, type: "SUIVI_SOUMISSION", status: "RUNNING", runAt: new Date(), payload: { leadId: b.B.donnees.leadId, step: "10j", canal: "texto" } } });
    viderSortants();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-14T04:00:00Z") });
    let r!: Awaited<ReturnType<typeof issue>>;
    try {
      r = await issue(() => enTantQue(null, b.B.id, () => traiterSuiviSoumission(job as unknown as ScheduledJob)));
    } finally {
      vi.useRealTimers();
    }
    expect(r.ok && r.valeur).toBe("reporte");
    expect((await sortants()).filter((x) => x.etape === "garde" && x.canal === "SMS")).toEqual([]);
  });

  it("[ISO-SORTANT-07] réponse Messenger / Instagram de B (repondreSocial) : jamais signée « Exemple »", async () => {
    const b = banc();
    h.cbx.length = 0;
    await issue(() => enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => repondreSocial("123456", "654321", "Merci pour votre message, on vous rappelle demain.")));
    const envoi = h.cbx.find((x) => x.chemin.includes("/messages"));
    expect(envoi, "texte passé au client ChatbotX").toBeTruthy();
    expect(envoi!.org).toBe(b.B.id);
    const texte = String((envoi!.corps as { text?: string })?.text ?? "");
    expect(tracesDeOperatrice(texte, rose)).toEqual([]);
  });

  it("[ISO-SORTANT-08] PDF de soumission de B : données de l'entreprise au nom de B, sans coordonnées ni numéros RBQ / TPS / TVQ de Exemple, ni son logo", async () => {
    const b = banc();
    const eB = await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => entreprisePdf(undefined, "soumission"));
    const texte = JSON.stringify(eB, (k, v) => (Buffer.isBuffer(v) || (v && v.type === "Buffer") || /logo|specimen/i.test(k) ? undefined : v));
    expect(texte).toContain(b.B.nom);
    expect(tracesDeOperatrice(texte, rose)).toEqual([]);
    const eR = await avecOrganisation(b.rose.id, () => entreprisePdf(b.rose.id, "soumission"));
    const logo = (e: unknown) => (e as { logo?: unknown }).logo;
    if (logo(eB) && logo(eR)) expect(JSON.stringify(logo(eB))).not.toBe(JSON.stringify(logo(eR)));
  });

  it("[ISO-SORTANT-09] PDF de soumission de B servi par la route : aucune chaîne de Exemple lisible dans le fichier", async () => {
    const b = banc();
    const r = await appelerRoute("GET", `/api/export/devis/${b.B.donnees.quoteId}`, { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id });
    expect(r.status).toBe(200);
    expect(tracesDeOperatrice(r.octets.toString("latin1"), { textes: rose.textes, telephones: [] })).toEqual([]);
  });
});

describe("garde d'envoi de B : BLOQUANTE par défaut (voulu)", () => {
  it("[ISO-SORTANT-10] le mode de la garde d'une compagnie neuve (B) est « bloquant »", async () => {
    oublierModeGarde(banc().B.id);
    expect(await modeGarde(banc().B.id)).toBe("bloquant");
  });

  it("[ISO-SORTANT-11] texto de B avec un prix : refusé (jamais de prix)", async () => {
    const b = banc();
    await expect(avecOrganisation(b.B.id, () => garderEnvoi("SMS", "SMS;-;+14185550102", "Votre total est de 1 500 $ taxes incluses.", { categorie: "CLIENT_RELATION" }, b.B.id))).rejects.toThrow();
  });

  it("[ISO-SORTANT-12] texto de B à un lead désabonné (STOP) : refusé", async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.B.id);
    await db.lead.update({ where: { id: leadsTel[b.B.id] }, data: { optOut: true } });
    try {
      await expect(avecOrganisation(b.B.id, () => garderEnvoi("SMS", `SMS;-;${TEL}`, "Bonjour, un suivi de votre projet.", { categorie: "CLIENT_RELATION", leadId: leadsTel[b.B.id], automatique: true }, b.B.id))).rejects.toThrow();
    } finally {
      await db.lead.update({ where: { id: leadsTel[b.B.id] }, data: { optOut: false } });
    }
  });

  it("[ISO-SORTANT-13] le désabonnement du lead de A au même numéro n'empêche pas B (la garde lit SON organisation)", async () => {
    const b = banc();
    const dbA = prismaPourOrg(prisma, b.A.id);
    await dbA.lead.update({ where: { id: leadsTel[b.A.id] }, data: { optOut: true } });
    try {
      await expect(avecOrganisation(b.B.id, () => garderEnvoi("SMS", `SMS;-;${TEL}`, "Bonjour, un suivi de votre projet.", { categorie: "CLIENT_RELATION", leadId: leadsTel[b.B.id] }, b.B.id))).resolves.toBeUndefined();
    } finally {
      await dbA.lead.update({ where: { id: leadsTel[b.A.id] }, data: { optOut: false } });
    }
  });
});

// ── Politique de prix de B ──────────────────────────────────────────────────────

describe("prix : la politique de B, pas 65 $/h, 30 $ ni 1,30 en dur", () => {
  const POLITIQUE = { taux: 80, repas: 45, markup: 1.5, fraisFixes: 500 };
  let res: Awaited<ReturnType<typeof estimerSoumission>> | null = null;
  let erreur = "";

  beforeAll(async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.B.id);
    const p = await db.pricingPolicy.findFirstOrThrow({ where: { typeSoumission: "EXTERIEUR", actif: true }, orderBy: { valideDu: "desc" } });
    await db.pricingPolicy.update({
      where: { id: p.id },
      data: {
        tauxHoraireCout: POLITIQUE.taux, tauxHoraireVendu: POLITIQUE.taux, repasParPersonneJour: POLITIQUE.repas,
        markupMateriaux: POLITIQUE.markup, markupEquipement: POLITIQUE.markup, markupSousTraitance: POLITIQUE.markup, markupMainOeuvre: POLITIQUE.markup,
        fraisFixesParJour: [{ nom: "Camion de Bravo", parJour: POLITIQUE.fraisFixes }],
      },
    });
    definirReponseIa(JSON.stringify({ projet: "Galerie", structure: "SIMPLE", options: [{ numero: 1, titre: "Galerie", description: "Galerie en bois", etapes: ["Préparation"], mainOeuvre: { employes: 2, jours: 1, heuresParJour: 8 }, equipement: [], materiaux: [] }], hypotheses: [], questions: [] }));
    const r = await issue(() => enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => estimerSoumission("Refaire une galerie en bois de 10 x 12", undefined, "EXTERIEUR")));
    definirReponseIa("{}");
    if (r.ok) res = r.valeur;
    else erreur = r.message;
  }, 60_000);

  it("[ISO-PRIX-00] l'estimation de B a été calculée", () => {
    expect(erreur).toBe("");
    expect(res?.details.length).toBe(1);
  });

  it("[ISO-PRIX-01] frais fixes par jour = ceux de la politique de B (500 $), pas 702 $ de Exemple", () => {
    expect(res?.details[0].fraisFixesParJour).toBe(POLITIQUE.fraisFixes);
  });

  it("[ISO-PRIX-02] markup appliqué = celui de la politique de B (1,5), pas 1,30", () => {
    expect(res?.markup).toBe(POLITIQUE.markup);
  });

  it("[ISO-PRIX-03] main-d'œuvre au taux horaire de B (80 $/h), pas 65 $/h", () => {
    const d = res!.details[0];
    expect(calculerCout(d, res!.markup).coutMo).toBe(d.mainOeuvre.employes * d.mainOeuvre.jours * d.mainOeuvre.heuresParJour * POLITIQUE.taux);
  });

  it("[ISO-PRIX-04] repas au taux de B (45 $/jour), pas 30 $", () => {
    const d = res!.details[0];
    expect(calculerCout(d, res!.markup).repas).toBe(d.mainOeuvre.employes * d.mainOeuvre.jours * POLITIQUE.repas);
  });

  it("[ISO-PRIX-05] prix de l'option de B = (M.O. 80 $/h + repas 45 $ + frais fixes 500 $) × 1,5, arrondi aux 5 $", () => {
    const cout = 2 * 1 * 8 * POLITIQUE.taux + 2 * 1 * POLITIQUE.repas + POLITIQUE.fraisFixes;
    expect(res?.draft.options[0].ht).toBe(Math.round((cout * POLITIQUE.markup) / 5) * 5);
  });
});
