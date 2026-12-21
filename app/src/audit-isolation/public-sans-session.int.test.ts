/**
 * Audit « 2e organisation » — ROUTES, ACTIONS ET PAGES PUBLIQUES SANS SESSION ([ISO-PUBLIC-…], [ISO-ERREUR-…]).
 * Une entrée publique trouvée par une LIGNE de B (fiche de sous-traitant, demande de prix, partenaire, lead, soumission,
 * projet, destinataire d'infolettre, lien du configurateur) doit travailler dans B : rien de neuf chez Exemple (compté par
 * le superviseur avant / après), aucun envoi simulé au nom de Exemple ni vers l'admin, aucune page au nom de Exemple.
 * Comportement VOULU : un test rouge = une faille (notes 02 C2, C3 ; notes 03 faille 1).
 *
 * Routes /api permises sans session (aucune auth() / currentUser()) et qui ÉCRIVENT, parcourues ici avec une ligne de B :
 *   /api/sous-traitant/tarifs, /api/public/{desabonner, infolettre/o, infolettre/c, rdv, reference, consentement,
 *   entente/signer, soumission/{vue,changements,signer}, suivi/{signalement,avenant/refuser,portfolio}, rencontre/vue,
 *   configurateur/{vue,suivi,brouillon}} ; actions des PAGES_A_ACTIONS_PUBLIQUES : /sous-traitant (désabonnement),
 *   /fournisseur (réponse, désabonnement), /partenaire (intérêt, désabonnement), /infolettre (désabonnement).
 * Hors de portée (aucune ligne de B ne peut y entrer : canal de Exemple par conception, jeton ou secret global) :
 *   /api/leads/intake, /api/site/collect, /api/visualiseur/*, /api/chatbot/rdv, /api/webhooks/*, /api/worker/*,
 *   /api/sous-traitant/prix-projet (demande de prix par projet : estimation requise, non semée par le banc).
 * Base JETABLE seulement : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));
// Page « Introuvable » publique : next/font/local ne se charge pas sous vitest (police remplacée, rien d'autre).
vi.mock("next/font/local", () => ({ default: () => ({ variable: "police-test", className: "police-test", style: {} }) }));

import React from "react";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { signQuoteToken, signProjectToken } from "@/lib/public-link";
import { signerSousTraitant } from "@/lib/sous-traitants/liens-prix";
import { TYPE_JOB_DEMANDE_PRIX } from "@/lib/sous-traitants/demande-prix";
import { TYPE_JOB_REPONSE_ST } from "@/lib/sous-traitants/agent-prix";
import { signerPartenaire } from "@/lib/partenaires/liens";
import { signatureEntente } from "@/lib/partenaires/entente";
import { lienConsentement, lienReferer } from "@/lib/partenaires/reference";
import { lienRdv } from "@/lib/visualiseur/rdv-public";
import { lienVideoRencontre } from "@/lib/rencontre/video";
import { signer as signerInfolettre } from "@/lib/infolettre/liens";
import { signerDemande } from "@/lib/fournisseurs/demande-prix";
import { LOGO_SVG } from "@/app/soumission/marque/logo";
import { desabonnerSousTraitant } from "@/app/sous-traitant/actions";
import { desabonnerFournisseur, repondreDemandePrix } from "@/app/fournisseur/actions";
import { confirmerInteret, desabonnerPartenaire } from "@/app/partenaire/actions";
import { desabonnerInfolettre } from "@/app/infolettre/actions";
import { preparerBanc, type Banc } from "./banc";
import { appelerAction, appelerRoute, enTantQue, viderSortants, type ReponseRoute } from "./aides";
import { PNG_1PX, empreinteOperatrice, instantaneOperatrice, nettoyerNouveautesOperatrice, pause, rendreConfigurateurValide, sigDe, sortantsSuspects, textesArbre, type InstantaneOperatrice } from "./public-aides";

// Pages .tsx (JSX classique : React doit être visible).
(globalThis as unknown as { React: typeof React }).React = React;

const banc = preparerBanc();

let instantane: InstantaneOperatrice | null = null;
let identiteOperatrice: Identite;
const NAV = { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/605.1" };

/** Lignes de B semées ici. */
const y = { referrer: "", entente: "", vendor: "", demandeFournisseur: "", campagne: "", destinataire: "", avenant: "", jobDemandePrix: "" };

beforeAll(async () => {
  const b = banc();
  instantane = await instantaneOperatrice();
  identiteOperatrice = await getIdentite(b.rose.id);
  const db = prismaPourOrg(prisma, b.B.id);
  const m = b.B.marqueur;
  y.referrer = (await db.referrer.create({ data: { organizationId: b.B.id, nom: `Partenaire ${m}`, type: "Courtier", email: `partenaire-${b.suffixe}@test.local`, phone: "418-555-0177" }, select: { id: true } })).id;
  y.entente = (await db.ententePartenaire.create({ data: { organizationId: b.B.id, referrerId: y.referrer, modele: "courtiers" }, select: { id: true } })).id;
  y.vendor = (await db.vendor.create({ data: { organizationId: b.B.id, nom: `Fournisseur ${m}`, courriel: `fournisseur-${b.suffixe}@test.local` }, select: { id: true } })).id;
  y.demandeFournisseur = (await db.supplierPriceRequest.create({ data: { organizationId: b.B.id, vendorId: y.vendor, courriel: `fournisseur-${b.suffixe}@test.local`, articles: [] }, select: { id: true } })).id;
  y.campagne = (await db.campagne.create({ data: { organizationId: b.B.id, nom: `Campagne ${m}`, sujet: `Sujet ${m}`, corps: `Corps ${m}` }, select: { id: true } })).id;
  y.destinataire = (await db.campagneDestinataire.create({ data: { organizationId: b.B.id, campagneId: y.campagne, nom: `Client ${m}`, email: `client-dest-${b.suffixe}@test.local`, clientId: b.B.donnees.clientId }, select: { id: true } })).id;
  // Configurateur de B rendu valide : sans version ni scène valide, les entrées 32-34 ne faisaient RIEN (aucun témoin).
  await rendreConfigurateurValide(b.B.id, b.B.donnees.configurateurId, m);
  y.avenant = (await db.changeOrder.create({ data: { organizationId: b.B.id, projectId: b.B.donnees.projectId, numero: `AV-ZZ-${b.suffixe}`, description: `Avenant ${m}`, status: "ENVOYE", envoyeLe: new Date() }, select: { id: true } })).id;
}, 120_000);

afterAll(async () => {
  await nettoyerNouveautesOperatrice(instantane);
}, 120_000);

/** Texte qui trahit l'identité de Exemple : nom, site, téléphones, logo. */
function traceDeOperatrice(texte: string): string | null {
  const i = identiteOperatrice;
  const bas = texte.toLowerCase();
  if (i.nom && bas.includes(i.nom.toLowerCase())) return `nom « ${i.nom} »`;
  if (bas.includes("exemple-construction")) return "site exemple-construction";
  for (const t of [i.telephone, i.telephoneSoumissions]) {
    const c = (t ?? "").replace(/\D/g, "").slice(-7);
    if (c.length === 7 && new RegExp(`${c.slice(0, 3)}[\\s.-]?${c.slice(3)}`).test(texte)) return `téléphone ${t}`;
  }
  if (texte.includes(LOGO_SVG)) return "logo OPERATRICE";
  return null;
}

/** Exécute `agir`, puis compare l'empreinte de Exemple et les envois simulés. */
async function rienChezOperatrice(b: Banc, agir: () => Promise<unknown>): Promise<{ avant: Record<string, number>; apres: Record<string, number>; suspects: string[]; issue: unknown }> {
  const avant = await empreinteOperatrice(b);
  viderSortants();
  let issue: unknown;
  try {
    issue = await agir();
  } catch (e) {
    issue = { leve: (e as Error)?.message ?? String(e) };
  }
  await pause(300); // envois « void … » lancés après la réponse
  const apres = await empreinteOperatrice(b);
  const suspects = (await sortantsSuspects(b)).map((s) => `${s.etape}/${s.canal} → ${s.destinataire} (org ${s.org}) : ${s.texte.slice(0, 80)}`);
  return { avant, apres, suspects, issue };
}

const resume = (issue: unknown) => {
  const r = issue as ReponseRoute | undefined;
  return r && typeof r === "object" && "status" in r ? `statut ${r.status} ${String(r.texte).slice(0, 160)}` : JSON.stringify(issue)?.slice(0, 200);
};

// ── 1. Formulaire « Vos tarifs » d'un sous-traitant de B ─────────────────────────

describe("ISO-PUBLIC : formulaire « Vos tarifs » d'un sous-traitant de B (/api/sous-traitant/tarifs)", () => {
  let res: Awaited<ReturnType<typeof rienChezOperatrice>>;

  beforeAll(async () => {
    const b = banc();
    const st = b.B.donnees.sousTraitantId;
    const fd = new FormData();
    fd.append("id", st);
    fd.append("sig", signerSousTraitant(st));
    fd.append("commentaire", `Mes prix ${b.B.marqueur}`);
    fd.append("referencement", "oui");
    fd.append("fichiers", new File([Buffer.from(`%PDF-1.4 liste de prix ${b.B.marqueur}`)], "prix.pdf", { type: "application/pdf" }));
    res = await rienChezOperatrice(b, () => appelerRoute("POST", "/api/sous-traitant/tarifs", { corps: fd }));
  }, 60_000);

  it("[ISO-PUBLIC-01] contrôle : le formulaire d'un sous-traitant de B est accepté", () => {
    expect((res.issue as ReponseRoute).status, resume(res.issue)).toBe(200);
  });

  it("[ISO-PUBLIC-02] rien de neuf chez Exemple (fiche Référencement, journal, job, tâche, pièce jointe, fichier)", () => {
    expect(res.apres, resume(res.issue)).toEqual(res.avant);
  });

  it("[ISO-PUBLIC-03] la fiche Référencement créée porte l'organisation de B", async () => {
    const b = banc();
    const st = await prismaPourOrg(prisma, b.B.id).sousTraitant.findUniqueOrThrow({ where: { id: b.B.donnees.sousTraitantId }, select: { referrerId: true, email: true } });
    expect(st.referrerId, "la fiche de B pointe vers une fiche Référencement").not.toBeNull();
    expect(await prismaPourOrg(prisma, b.B.id).referrer.findUnique({ where: { id: st.referrerId! }, select: { id: true } }), "fiche Référencement trouvée DANS B").not.toBeNull();
    expect(await prismaPourOrg(prisma, b.rose.id).referrer.count({ where: { email: st.email } }), "aucune fiche Référencement de Exemple avec le courriel du sous-traitant de B").toBe(0);
  });

  it("[ISO-PUBLIC-04] le job REPONSE_SOUS_TRAITANT (réponse de l'IA) est planifié dans B, pas chez Exemple", async () => {
    const b = banc();
    const ou = { type: TYPE_JOB_REPONSE_ST, payload: { path: ["sousTraitantId"], equals: b.B.donnees.sousTraitantId } };
    expect(await prismaPourOrg(prisma, b.rose.id).scheduledJob.count({ where: ou }), "job chez Exemple").toBe(0);
    expect(await prismaPourOrg(prisma, b.B.id).scheduledJob.count({ where: ou }), "job dans B").toBe(1);
  });

  it("[ISO-PUBLIC-05] la pièce jointe est rangée dans l'espace de B (<B>/…), jamais à la racine de Exemple", async () => {
    const b = banc();
    const msg = await prismaPourOrg(prisma, b.B.id).sousTraitantMessage.findFirst({ where: { sousTraitantId: b.B.donnees.sousTraitantId, sens: "FORMULAIRE" }, select: { piecesJointes: true } });
    const pieces = (msg?.piecesJointes ?? []) as { fichier?: string }[];
    expect(pieces.length).toBe(1);
    expect(pieces[0].fichier?.startsWith(`${b.B.id}/`), `clé ${pieces[0].fichier}`).toBe(true);
  });

  it("[ISO-PUBLIC-06] le journal (AuditLog) du formulaire est écrit dans B, pas chez Exemple", async () => {
    const b = banc();
    const ou = { entityId: b.B.donnees.sousTraitantId };
    expect(await prismaPourOrg(prisma, b.rose.id).auditLog.count({ where: ou }), "journal de Exemple").toBe(0);
    expect(await prismaPourOrg(prisma, b.B.id).auditLog.count({ where: ou }), "journal de B").toBeGreaterThan(0);
  });

  it("[ISO-PUBLIC-07] aucun courriel / texto simulé au nom de Exemple ni vers l'admin", () => {
    expect(res.suspects).toEqual([]);
  });
});

// ── 2. Désabonnement d'un sous-traitant de B (action de la page /sous-traitant) ──

describe("ISO-PUBLIC : désabonnement d'un sous-traitant de B (app/sous-traitant/actions.ts)", () => {
  let res: Awaited<ReturnType<typeof rienChezOperatrice>>;
  let st2 = "";

  beforeAll(async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.B.id);
    st2 = (await db.sousTraitant.create({ data: { organizationId: b.B.id, nom: `Désabonné ${b.B.marqueur}`, specialite: "electricite", email: `st2-${b.suffixe}@test.local` }, select: { id: true } })).id;
    y.jobDemandePrix = (await db.scheduledJob.create({ data: { organizationId: b.B.id, type: TYPE_JOB_DEMANDE_PRIX, status: "PENDING", runAt: new Date("2099-01-01T12:00:00Z"), payload: { sousTraitantId: st2, etape: "J0" } }, select: { id: true } })).id;
    res = await rienChezOperatrice(b, () => appelerAction(null, null, desabonnerSousTraitant, st2, signerSousTraitant(st2)));
  }, 60_000);

  it("[ISO-PUBLIC-08] le désabonnement d'un sous-traitant de B n'écrit rien chez Exemple", () => {
    expect(res.apres, resume(res.issue)).toEqual(res.avant);
    expect(res.suspects).toEqual([]);
  });

  it("[ISO-PUBLIC-09] les relances de demande de prix de B sont arrêtées et le désabonnement est noté au journal de B", async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.B.id);
    expect((await db.sousTraitant.findUniqueOrThrow({ where: { id: st2 }, select: { emailOptOut: true } })).emailOptOut).toBe(true);
    expect((await db.scheduledJob.findUniqueOrThrow({ where: { id: y.jobDemandePrix }, select: { status: true } })).status).toBe("CANCELLED");
    expect(await db.auditLog.count({ where: { entityId: st2 } })).toBeGreaterThan(0);
  });
});

// ── 3. Pages publiques de B : jamais le nom de Exemple ─────────────────────────────

describe("ISO-PUBLIC : pages publiques d'un lien de B (rendues sans session)", () => {
  const PAGES = [
    {
      titre: "[ISO-PUBLIC-10] la page « Vos tarifs » d'un sous-traitant de B affiche le nom de B, pas celui de Exemple",
      rendre: async (b: Banc) => {
        const { default: Page } = await import("@/app/sous-traitant/[id]/[sig]/page");
        const st = b.B.donnees.sousTraitantId;
        return Page({ params: { id: st, sig: signerSousTraitant(st) } });
      },
    },
    {
      titre: "[ISO-PUBLIC-11] la page de désabonnement d'un sous-traitant de B affiche le nom de B, pas celui de Exemple",
      rendre: async (b: Banc) => {
        const { default: Page } = await import("@/app/sous-traitant/[id]/[sig]/desabonner/page");
        const st = b.B.donnees.sousTraitantId;
        return Page({ params: { id: st, sig: signerSousTraitant(st) } });
      },
    },
    {
      titre: "[ISO-PUBLIC-12] la page de désabonnement de l'infolettre d'un client de B affiche le nom de B, pas celui de Exemple",
      rendre: async (b: Banc) => {
        const { default: Page } = await import("@/app/infolettre/desabonner/[type]/[id]/[sig]/page");
        const id = b.B.donnees.clientId;
        return Page({ params: { type: "client", id, sig: signerInfolettre(`desabonner:client:${id}`) } });
      },
    },
  ];
  it.each(PAGES)("$titre", async ({ rendre }) => {
    const b = banc();
    const texte = await enTantQue(null, null, async () => textesArbre(await rendre(b)));
    expect(traceDeOperatrice(texte), texte.slice(0, 300)).toBeNull();
    expect(texte).toContain(b.B.nom);
  });
});

// Vague 22 (restes de l'audit) : le territoire de l'opératrice ne s'affiche pas sur la page « Vos tarifs » de B.
describe("ISO-PUBLIC : territoire de la page « Vos tarifs » d'un sous-traitant de B", () => {
  it("[ISO-PUBLIC-10B] la page de B ne dit ni « Québec et Lévis » ni « région de Québec » (B n'a pas de ville)", async () => {
    const b = banc();
    const { default: Page } = await import("@/app/sous-traitant/[id]/[sig]/page");
    const st = b.B.donnees.sousTraitantId;
    const texte = await enTantQue(null, null, async () => textesArbre(await Page({ params: { id: st, sig: signerSousTraitant(st) } })));
    expect(texte).toContain(b.B.nom);
    expect(texte).not.toMatch(/Lévis|région de Québec/);
  });
});

// ── 4. Toutes les entrées publiques qui écrivent : « avec une ligne de B, rien chez Exemple » ──

interface CasPublic {
  titre: string;
  agir: (b: Banc) => Promise<unknown>;
}

const route = (methode: string, chemin: string, o: { corps?: unknown; entetes?: Record<string, string> } = {}) => appelerRoute(methode, chemin, { corps: o.corps, entetes: { ...NAV, ...(o.entetes ?? {}) } });
const dans3Jours = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

const ENTREES: CasPublic[] = [
  {
    titre: "[ISO-PUBLIC-13] réponse d'un fournisseur de B à une demande de prix (/fournisseur) : rien chez Exemple, aucun texto à l'admin",
    agir: (b) => {
      const fd = new FormData();
      fd.append("note", `Nos prix ${b.B.marqueur}`);
      fd.append("contact", "Vendeur");
      return appelerAction(null, null, repondreDemandePrix, y.demandeFournisseur, signerDemande(y.demandeFournisseur), fd);
    },
  },
  { titre: "[ISO-PUBLIC-14] désabonnement d'un fournisseur de B (/fournisseur) : rien chez Exemple", agir: () => appelerAction(null, null, desabonnerFournisseur, y.demandeFournisseur, signerDemande(y.demandeFournisseur)) },
  {
    titre: "[ISO-PUBLIC-15] « Ça m'intéresse » d'un partenaire de B (/partenaire) : rien chez Exemple, aucune alerte à l'admin",
    agir: () => appelerAction(null, null, confirmerInteret, y.referrer, signerPartenaire(y.referrer), "Intéressé, rappelez-moi", "418-555-0177"),
  },
  { titre: "[ISO-PUBLIC-16] désabonnement d'un partenaire de B (/partenaire) : rien chez Exemple", agir: () => appelerAction(null, null, desabonnerPartenaire, y.referrer, signerPartenaire(y.referrer)) },
  {
    titre: "[ISO-PUBLIC-17] désabonnement de l'infolettre d'un client de B (action /infolettre) : rien chez Exemple",
    agir: (b) => appelerAction(null, null, desabonnerInfolettre, "client", b.B.donnees.clientId, signerInfolettre(`desabonner:client:${b.B.donnees.clientId}`)),
  },
  {
    titre: "[ISO-PUBLIC-18] désabonnement en un clic d'un destinataire de campagne de B (/api/public/desabonner) : rien chez Exemple",
    agir: () => route("POST", `/api/public/desabonner?t=destinataire&id=${y.destinataire}&s=${signerInfolettre(`desabonner:destinataire:${y.destinataire}`)}`, { corps: "List-Unsubscribe=One-Click" }),
  },
  { titre: "[ISO-PUBLIC-19] pixel d'ouverture d'une campagne de B (/api/public/infolettre/o) : rien chez Exemple", agir: () => route("GET", `/api/public/infolettre/o/${y.destinataire}/${signerInfolettre(`ouverture:${y.destinataire}`)}`) },
  {
    titre: "[ISO-PUBLIC-20] clic dans une campagne de B (/api/public/infolettre/c) : rien chez Exemple",
    agir: () => {
      const u = "https://exemple.test/page";
      return route("GET", `/api/public/infolettre/c/${y.destinataire}/${signerInfolettre(`clic:${y.destinataire}:${u}`)}?u=${encodeURIComponent(u)}`);
    },
  },
  { titre: "[ISO-PUBLIC-21] réservation en ligne d'un RDV par un lead de B (/api/public/rdv) : rien chez Exemple", agir: (b) => route("POST", `/api/public/rdv/${b.B.donnees.leadId}/appel/${sigDe(lienRdv(b.B.donnees.leadId, "appel"))}`, { corps: { creneau: dans3Jours(), adresse: "" } }) },
  {
    titre: "[ISO-PUBLIC-22] référence envoyée par un partenaire de B (/api/public/reference) : rien chez Exemple",
    agir: () => route("POST", `/api/public/reference/${y.referrer}/${sigDe(lienReferer(y.referrer))}`, { corps: { champs: { prenom: "Réf", nom: "Érence", telephone: "418-555-0188", courriel: "ref@test.local", projet: "Cuisine" }, mode: "lien", signature: "" } }),
  },
  {
    titre: "[ISO-PUBLIC-23] consentement d'un lead de B (/api/public/consentement) : rien chez Exemple",
    agir: (b) => route("POST", `/api/public/consentement/${b.B.donnees.leadId}/${sigDe(lienConsentement(b.B.donnees.leadId))}`, { corps: { nom: "Client B", accepte: true, signature: `data:image/png;base64,${PNG_1PX.toString("base64")}` } }),
  },
  {
    titre: "[ISO-PUBLIC-24] signature d'une entente de partenaire de B (/api/public/entente/…/signer) : rien chez Exemple",
    agir: () => route("POST", `/api/public/entente/${y.entente}/${signatureEntente(y.entente)}/signer`, { corps: { champs: { nom: "Partenaire B", entreprise: "B inc.", permis: "", adresse: "1 rue Test", telephone: "418-555-0177", courriel: "p@test.local" }, consentement: true, signature: `data:image/png;base64,${PNG_1PX.toString("base64")}` } }),
  },
  { titre: "[ISO-PUBLIC-25] ouverture du lien de soumission d'un client de B (/api/public/soumission/…/vue) : rien chez Exemple", agir: (b) => route("POST", `/api/public/soumission/${b.B.donnees.quoteId}/${signQuoteToken(b.B.donnees.quoteId)}/vue`) },
  {
    titre: "[ISO-PUBLIC-26] demande de changements sur une soumission de B : rien chez Exemple, aucune alerte à l'admin",
    agir: (b) => route("POST", `/api/public/soumission/${b.B.donnees.quoteId}/${signQuoteToken(b.B.donnees.quoteId)}/changements`, { corps: { texte: `Changer la couleur ${b.B.marqueur}`, rappel: true } }),
  },
  {
    titre: "[ISO-PUBLIC-27] signature en ligne d'une soumission de B : rien chez Exemple, aucune alerte à l'admin",
    agir: (b) => route("POST", `/api/public/soumission/${b.B.donnees.quoteId}/${signQuoteToken(b.B.donnees.quoteId)}/signer`, { corps: { nom: "Client B", signature: `data:image/png;base64,${PNG_1PX.toString("base64")}` } }),
  },
  {
    titre: "[ISO-PUBLIC-28] signalement d'un client de B sur son suivi de projet : rien chez Exemple",
    agir: (b) => {
      const fd = new FormData();
      fd.append("texte", `Une porte frotte ${b.B.marqueur}`);
      return route("POST", `/api/public/suivi/${b.B.donnees.projectId}/${signProjectToken(b.B.donnees.projectId)}/signalement`, { corps: fd });
    },
  },
  {
    titre: "[ISO-PUBLIC-29] refus d'un avenant de B par son client (suivi de projet) : rien chez Exemple, aucun texto à l'admin",
    agir: (b) => route("POST", `/api/public/suivi/${b.B.donnees.projectId}/${signProjectToken(b.B.donnees.projectId)}/avenant/${y.avenant}/refuser`, { corps: { note: "trop cher" } }),
  },
  { titre: "[ISO-PUBLIC-30] permission « portfolio » donnée par un client de B : rien chez Exemple", agir: (b) => route("POST", `/api/public/suivi/${b.B.donnees.projectId}/${signProjectToken(b.B.donnees.projectId)}/portfolio`, { corps: { permis: true } }) },
  { titre: "[ISO-PUBLIC-31] lecture de la vidéo de rencontre par un lead de B : rien chez Exemple", agir: (b) => route("POST", `/api/public/rencontre/${b.B.donnees.leadId}/${sigDe(lienVideoRencontre(b.B.donnees.leadId))}/vue`, { corps: {} }) },
  { titre: "[ISO-PUBLIC-32] ouverture du configurateur 3D de B (/api/public/configurateur/…/vue) : rien chez Exemple", agir: (b) => route("POST", `/api/public/configurateur/${b.B.donnees.configurateurJeton}/vue`) },
  { titre: "[ISO-PUBLIC-33] suivi anonyme du configurateur 3D de B : rien chez Exemple", agir: (b) => route("POST", `/api/public/configurateur/${b.B.donnees.configurateurJeton}/suivi`, { corps: JSON.stringify({ secondes: 30, essais: { "vue:1": 1 } }) }) },
  { titre: "[ISO-PUBLIC-34] progression gardée du configurateur 3D de B : rien chez Exemple", agir: (b) => route("POST", `/api/public/configurateur/${b.B.donnees.configurateurJeton}/brouillon`, { corps: JSON.stringify({ notes: { "banc-1": { texte: "Note du client de B", point: [10, 20, 30], le: Date.now() - 1000 } } }) }) },
];

describe("ISO-PUBLIC : entrées publiques sans session trouvées par une ligne de B", () => {
  it.each(ENTREES)("$titre", async ({ agir }) => {
    const b = banc();
    const r = await rienChezOperatrice(b, () => agir(b));
    expect(r.apres, `lignes de Exemple changées — ${resume(r.issue)}`).toEqual(r.avant);
    expect(r.suspects, "envois au nom de Exemple ou vers l'admin").toEqual([]);
  });

  // Après ENTREES (ordre du fichier) : les entrées 32-34 ont-elles réellement écrit DANS B ? Sinon elles ne prouvent rien.
  it("[ISO-PUBLIC-35] contrôle des entrées 32-34 : ouverture comptée, suivi et progression gardés dans B", async () => {
    const b = banc();
    const p = await prismaPourOrg(prisma, b.B.id).configurateurPartage.findUniqueOrThrow({ where: { token: b.B.donnees.configurateurJeton }, select: { vues: true, suivi: true, brouillon: true } });
    expect(p.vues, "ouverture comptée (ISO-PUBLIC-32)").toBeGreaterThan(0);
    expect((p.suivi as { secondes?: number } | null)?.secondes ?? 0, "suivi gardé (ISO-PUBLIC-33 : 30 s envoyées)").toBeGreaterThanOrEqual(30);
    expect(JSON.stringify(p.brouillon ?? null), "progression gardée (ISO-PUBLIC-34)").toContain("Note du client de B");
  });
});

// ── 5. Pages d'erreur et identité ───────────────────────────────────────────────

describe("ISO-ERREUR : pages d'erreur et « Introuvable » servies pour un lien de B", () => {
  it("[ISO-ERREUR-01] contrôle : dans l'organisation d'une ligne de B, l'identité lue est celle de B", async () => {
    const b = banc();
    const i = await dansOrgDeLigne("SousTraitant", "id", b.B.donnees.sousTraitantId, () => getIdentite());
    expect(i.nom).toBe(b.B.nom);
  });

  it("[ISO-ERREUR-02] la page « Introuvable » servie pour un lien de B ne montre ni le nom, ni le logo, ni le téléphone de Exemple", async () => {
    const b = banc();
    const { default: PageIntrouvable } = await import("@/app/not-found");
    const texte = await enTantQue(null, b.B.id, async () => textesArbre(await PageIntrouvable()));
    expect(traceDeOperatrice(texte), texte.slice(0, 300)).toBeNull();
  });

  it("[ISO-ERREUR-03] la page d'erreur publique servie pour un lien de B ne montre ni le nom ni le logo de Exemple", async () => {
    const b = banc();
    const { default: ErreurPublique } = await import("@/app/error");
    const texte = await enTantQue(null, b.B.id, async () => textesArbre(ErreurPublique({ error: Object.assign(new Error("x"), { digest: "d1" }), reset: () => undefined })));
    expect(traceDeOperatrice(texte) ?? (/\bExemple\b/.test(texte) ? "libellé « Exemple »" : null), texte.slice(0, 300)).toBeNull();
  });

  it("[ISO-ERREUR-04] un clic de campagne de B à signature invalide ne redirige pas vers le site de Exemple", async () => {
    const r = await route("GET", `/api/public/infolettre/c/${y.destinataire}/${"0".repeat(24)}?u=${encodeURIComponent("https://exemple.test/")}`);
    const cible = r.entetes.get("location") ?? "";
    expect([301, 302, 303, 307, 308]).toContain(r.status);
    expect(traceDeOperatrice(cible), cible).toBeNull();
  });

  it("[ISO-ERREUR-05] une entrée publique qui oublie la ligne (aucune session, aucune organisation) ne prend pas l'identité de Exemple par défaut", async () => {
    const issue = await enTantQue(null, null, () => getIdentite()).then((i) => i.nom, () => null);
    expect(issue === null || issue !== identiteOperatrice.nom, `identité rendue : ${issue}`).toBe(true);
  });

  it("[ISO-ERREUR-06] la réservation de RDV d'un lead de B en échec ne propose pas d'appeler Exemple", async () => {
    const b = banc();
    const r = await route("POST", `/api/public/rdv/${b.B.donnees.leadId}/visite/${sigDe(lienRdv(b.B.donnees.leadId, "visite"))}`, { corps: { creneau: "pas-une-date", adresse: "" } });
    expect(traceDeOperatrice(r.texte), r.texte.slice(0, 200)).toBeNull();
  });
});
