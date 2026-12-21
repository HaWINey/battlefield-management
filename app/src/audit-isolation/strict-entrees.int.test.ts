/**
 * Audit « 2e organisation » — MODE STRICT, entrées sans session de l'opératrice (passe 21, constat M3) [ISO-STRICT-ENTREE-…].
 * Avant la passe 21, cinq fonctions comptaient encore sur le repli implicite (getOrgId() sans session → Exemple) quand on les
 * appelait sans organisation : avecNumeroDevis, partenaireParCourriel, traiterTexteEntrant, infoConsentement, getIdentite().
 * Ce fichier les exerce par leur VRAIE entrée, en mode strict (ORG_REPLI_OPERATRICE=strict) :
 *  1. webhook Twilio (signature valide) vers le numéro de Exemple → texto rattaché au lead de Exemple (organisation du CANAL) ;
 *  2. réponse d'un partenaire par courriel (relève de la boîte info@ du worker : tacheOperatrice → scannerReponsesCourriel,
 *     Gmail simulé) → partenaire de Exemple reconnu, identité de Exemple pour les sujets (opératrice DITE EXPLICITEMENT) ;
 *  3. numéro de soumission par le connecteur MCP de Exemple (jeton OAuth réel) → SOU-AAAA-NNNN chez Exemple (organisation du JETON) ;
 *  4. consentement d'un client référé (page publique + route POST) → lead de Exemple lu (organisation de la LIGNE) ;
 *  5. identité : la page de consentement et la relève montrent l'identité de Exemple.
 * Pour chacun : aucune erreur (ContexteOrganisationManquant ne remonte jamais), organisation = opératrice, rien ailleurs.
 * Base JETABLE seulement : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));
// Pages publiques : next/font/local ne se charge pas sous vitest (police remplacée, rien d'autre).
vi.mock("next/font/local", () => ({ default: () => ({ variable: "police-test", className: "police-test", style: {} }) }));
// Boîte info@ simulée : la relève passe chaque courriel prévu au filtre `garder` de l'application (qui appelle
// partenaireParCourriel et l'identité) et note sa réponse ; aucun message n'est retenu (rien n'est enregistré ni envoyé).
const h = vi.hoisted(() => ({ courriels: [] as { de: string; sujet: string }[], gardes: [] as boolean[] }));
vi.mock("@/lib/gmail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/gmail")>()),
  courrielsRecusDepuis: async (depuisMs: number, garder: (de: string, sujet: string) => boolean | Promise<boolean>) => {
    h.gardes = [];
    for (const c of h.courriels) h.gardes.push(await garder(c.de, c.sujet));
    return { messages: [], plusRecentMs: depuisMs, complet: true };
  },
}));

import React from "react";
import { prisma } from "@/lib/prisma";
import { ContexteOrganisationManquant, getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { tacheOperatrice } from "@/lib/organisation/taches";
import { scannerReponsesCourriel } from "@/lib/partenaires/reponses";
import { lienConsentement } from "@/lib/partenaires/reference";
import { reglagesDe } from "@/lib/reglages";
import { signatureTwilio } from "@/lib/twilio";
import { computeTotals } from "@/lib/taxes";
import { preparerBanc } from "./banc";
import { appelerRoute, clientMcp, enTantQue } from "./aides";
import { aleatoire, poserEnv } from "./plan-aides";
import { sigDe, textesArbre } from "./public-aides";
import { contenu } from "./mcp-aides";

// Pages .tsx (JSX classique : React doit être visible).
(globalThis as unknown as { React: typeof React }).React = React;

const banc = preparerBanc();

const NUMERO_OPERATRICE = "+15815550199";
const JETON_TWILIO = "jeton-twilio-strict-entrees";
const URL_TWILIO = "https://crm.example.com/api/webhooks/twilio-sms";
const CURSEUR_GMAIL = "partenaires:gmailCurseurMs";
const TEL = `+1418${aleatoire(7)}`;
const SID = `SMzzE${aleatoire(12)}`;

let identiteOperatrice: Identite;
let modeAvant: string | undefined;
let remettreEnv: () => void = () => undefined;
let curseurAvant: string | null = null;
const y = { leadTexto: "", leadConsentement: "", referrerOperatrice: "", referrerB: "", courrielOperatrice: "", courrielB: "", quote: "" };

beforeAll(async () => {
  modeAvant = process.env.ORG_REPLI_OPERATRICE;
  process.env.ORG_REPLI_OPERATRICE = "strict";
  remettreEnv = poserEnv({ TWILIO_AUTH_TOKEN: JETON_TWILIO, TWILIO_WEBHOOK_URL: URL_TWILIO, TWILIO_FROM_NUMBER: NUMERO_OPERATRICE });
  const b = banc();
  identiteOperatrice = await getIdentite(b.rose.id);
  const dbR = prismaPourOrg(prisma, b.rose.id);
  const dbB = prismaPourOrg(prisma, b.B.id);
  y.courrielOperatrice = `partenaire-rose-${b.suffixe}@test.local`;
  y.courrielB = `partenaire-b-${b.suffixe}@test.local`;
  // Partenaires contactés récemment (fenêtre de 120 jours) : un chez Exemple, un chez B (adresse différente).
  y.referrerOperatrice = (await dbR.referrer.create({ data: { organizationId: b.rose.id, nom: `Partenaire ${b.rose.marqueur}`, type: "Courtier", email: y.courrielOperatrice, dernierContactAt: new Date() }, select: { id: true } })).id;
  y.referrerB = (await dbB.referrer.create({ data: { organizationId: b.B.id, nom: `Partenaire ${b.B.marqueur}`, type: "Courtier", email: y.courrielB, dernierContactAt: new Date() }, select: { id: true } })).id;
  // Lead de Exemple qui texte (humain déjà en charge : aucune réponse automatique, aucun appel d'IA).
  y.leadTexto = (await dbR.lead.create({ data: { organizationId: b.rose.id, title: `Lead texto ${b.rose.marqueur}`, phone: TEL, engagementStatus: "NON_QUALIFIE" }, select: { id: true } })).id;
  // Client référé par le partenaire de Exemple, consentement en attente.
  y.leadConsentement = (await dbR.lead.create({
    data: {
      organizationId: b.rose.id,
      title: `Lead référé ${b.rose.marqueur}`,
      qualificationData: { reference: { referrerId: y.referrerOperatrice, recueAt: new Date().toISOString(), mode: "lien", consentement: "EN_ATTENTE" } },
    },
    select: { id: true },
  })).id;
  curseurAvant = await reglagesDe(b.rose.id).lire(CURSEUR_GMAIL);
}, 60_000);

afterAll(async () => {
  const b = banc();
  const dbR = prismaPourOrg(prisma, b.rose.id);
  await dbR.leadMessage.deleteMany({ where: { providerId: SID } }).catch(() => undefined);
  await dbR.todo.deleteMany({ where: { leadId: { in: [y.leadTexto, y.leadConsentement] } } }).catch(() => undefined);
  await dbR.lead.deleteMany({ where: { id: { in: [y.leadTexto, y.leadConsentement] } } }).catch(() => undefined);
  await dbR.referrer.deleteMany({ where: { id: y.referrerOperatrice } }).catch(() => undefined);
  if (y.quote) await dbR.quote.deleteMany({ where: { id: y.quote } }).catch(() => undefined);
  await prismaPourOrg(prisma, b.B.id).referrer.deleteMany({ where: { id: y.referrerB } }).catch(() => undefined);
  const r = reglagesDe(b.rose.id);
  await (curseurAvant === null ? r.supprimer(CURSEUR_GMAIL) : r.ecrire(CURSEUR_GMAIL, curseurAvant)).catch(() => undefined);
  remettreEnv();
  if (modeAvant === undefined) delete process.env.ORG_REPLI_OPERATRICE;
  else process.env.ORG_REPLI_OPERATRICE = modeAvant;
});

describe("ISO-STRICT-ENTREE : le mode strict est actif", () => {
  it("[ISO-STRICT-ENTREE-00] sans session ni organisation posée, getOrgId() lève (aucun repli sur Exemple)", async () => {
    await expect(enTantQue(null, null, () => getOrgId())).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });
});

describe("ISO-STRICT-ENTREE : les cinq chemins par leur vraie entrée, en strict", () => {
  it("[ISO-STRICT-ENTREE-01] webhook Twilio vers le numéro de Exemple (traiterTexteEntrant) : 200, texto sur le lead de Exemple, rien ailleurs", async () => {
    const b = banc();
    const params = { MessageSid: SID, From: TEL, To: NUMERO_OPERATRICE, Body: "Merci", NumMedia: "0" };
    const r = await appelerRoute("POST", "/api/webhooks/twilio-sms", {
      corps: new URLSearchParams(params).toString(),
      entetes: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signatureTwilio(JETON_TWILIO, URL_TWILIO, params) },
    });
    expect(r.erreur).toBeFalsy();
    expect(r.status, r.texte.slice(0, 200)).toBe(200);
    expect(await prismaPourOrg(prisma, b.rose.id).leadMessage.count({ where: { providerId: SID, leadId: y.leadTexto } })).toBe(1);
    for (const o of [b.A, b.B]) expect(await prismaPourOrg(prisma, o.id).leadMessage.count({ where: { providerId: SID } }), o.nom).toBe(0);
  });

  it("[ISO-STRICT-ENTREE-02] relève des réponses de partenaires (worker : tacheOperatrice → partenaireParCourriel) : partenaire de Exemple reconnu, celui de B non", async () => {
    h.courriels = [
      { de: y.courrielOperatrice, sujet: "Bonjour" },
      { de: y.courrielB, sujet: "Bonjour" },
    ];
    const n = await enTantQue(null, null, () => tacheOperatrice(() => scannerReponsesCourriel()));
    expect(n).toBe(0); // aucun message retenu par la boîte simulée : rien d'enregistré
    expect(h.gardes).toEqual([true, false]);
  });

  it("[ISO-STRICT-ENTREE-03] numéro de soumission (avecNumeroDevis) par le connecteur MCP de Exemple : SOU-AAAA-NNNN chez Exemple", async () => {
    const b = banc();
    const mcp = await clientMcp(b.rose.utilisateurs.proprietaire, b.rose.id);
    expect(mcp.jeton).toBeTruthy();
    const lignes = [{ description: `Essai strict ${b.rose.marqueur}`, quantite: 1, prixUnitaire: 100 }];
    const r = await mcp.appeler("create_quote_draft", { clientId: b.rose.donnees.clientId, lignes, totauxAttendus: computeTotals(lignes) });
    expect(r.status).toBe(200);
    const sortie = contenu(r.texte) as { ok?: boolean; quoteId?: string; numero?: string; error?: string };
    expect(sortie.error, r.texte.slice(0, 300)).toBeUndefined();
    expect(sortie.ok).toBe(true);
    y.quote = sortie.quoteId ?? "";
    expect(sortie.numero).toMatch(/^SOU-\d{4}-\d{4}$/);
    const q = await prismaPourOrg(prisma, b.rose.id).quote.findUnique({ where: { id: y.quote }, select: { organizationId: true, numero: true } });
    expect(q).toEqual({ organizationId: b.rose.id, numero: sortie.numero });
    for (const o of [b.A, b.B]) expect(await prismaPourOrg(prisma, o.id).quote.count({ where: { id: y.quote } }), o.nom).toBe(0);
  });

  it("[ISO-STRICT-ENTREE-04] consentement du client référé (infoConsentement) : page publique et route POST lisent le lead de Exemple", async () => {
    const b = banc();
    const lid = y.leadConsentement;
    const sig = sigDe(lienConsentement(lid));
    // Page publique (pageDeLigne → infoConsentement + getIdentite() dans l'organisation de la ligne).
    const { default: Page } = await import("@/app/partenaire/consentement/[lid]/[sig]/page");
    const texte = await enTantQue(null, null, async () => textesArbre(await Page({ params: { lid, sig } })));
    expect(texte).toContain(`Partenaire ${b.rose.marqueur}`);
    expect(texte).toContain(identiteOperatrice.nom);
    // Route POST incomplète : le lead est trouvé (erreurs de saisie, pas « Lien invalide »), rien n'est signé.
    const r = await appelerRoute("POST", `/api/public/consentement/${lid}/${sig}`, { corps: { nom: "", accepte: false, signature: "" } });
    expect(r.erreur).toBeFalsy();
    expect(r.status, r.texte.slice(0, 200)).toBe(400);
    const erreurs = (r.json as { erreurs?: string[] } | undefined)?.erreurs ?? [];
    expect(erreurs).toContain("Votre nom complet est requis.");
    expect(erreurs).not.toContain("Lien invalide.");
  });

  it("[ISO-STRICT-ENTREE-05] identité (getIdentite() sans argument) dans la relève de l'opératrice : celle de Exemple, jamais une erreur", async () => {
    const b = banc();
    h.courriels = [
      { de: `inconnu-${b.suffixe}@test.local`, sujet: `Re: partenariat avec ${identiteOperatrice.nom}` },
      { de: `inconnu-${b.suffixe}@test.local`, sujet: `Re: partenariat avec ${b.B.nom}` },
    ];
    await enTantQue(null, null, () => tacheOperatrice(() => scannerReponsesCourriel()));
    expect(h.gardes).toEqual([true, false]);
    expect((await enTantQue(null, null, () => tacheOperatrice(() => getIdentite()))).nom).toBe(identiteOperatrice.nom);
  });
});
