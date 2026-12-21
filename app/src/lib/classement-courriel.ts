import { journal } from "@/lib/journal";
/**
 * Classement automatique de la boîte Gmail de l'entreprise (GMAIL_FROM) par LIBELLÉS Gmail (2026-11-06).
 *
 * Chaque courriel reçoit 0 à 3 libellés parmi une liste FIXE (LIBELLES) ; l'IA ne peut pas en
 * inventer. On n'ajoute QUE des libellés : rien n'est archivé, supprimé, marqué lu ni envoyé.
 * Les libellés vont sur le FIL (thread) : Gmail les affiche sur toute la conversation.
 *
 *  1. Règles sans IA (base du CRM + expéditeurs connus) : partenaires du référencement, clients,
 *     leads, fournisseurs, SoumissionRénovation, Interac, codes de vérification…
 *  2. L'IA (modèle léger) seulement si les règles ne suffisent pas.
 *
 * En continu : cron hôte (toutes les 5 min) → /api/worker/classement-courriel (messages des 2 derniers jours,
 * AppSetting « classement-courriel:vus »). Historique : prisma/classement-historique.ts.
 */

import { google, type gmail_v1 } from "googleapis";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { domainesInternes } from "@/lib/config/domaines-internes";
import { getAuthedClient } from "@/lib/gmail";
import { appelOpenRouterChat, extractJson } from "@/lib/llm";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { avecConsigneNonFiable, enveloppeNonFiable } from "@/lib/securite/non-fiable";

export const LIBELLES = [
  "Référencement",
  "Facture",
  "Paiement",
  "Client",
  "Lead",
  "Fournisseur",
  "Sécurité & codes",
  "Pub & marketing",
  "Admin & gouvernement",
  "Notifications",
] as const;
export type Libelle = (typeof LIBELLES)[number];

const MODELE = "anthropic/claude-haiku-4.5";
const CLE_VUS = "classement-courriel:vus";
const REQUETE_CONTINUE = "newer_than:2d -in:spam -in:trash -in:drafts";
/** Nos domaines (boîte d'envoi GMAIL_FROM + domaine du CRM) — filtre technique, pas une identité affichée. */
const NOS_DOMAINES = domainesInternes();
/** Domaines de messagerie grand public : jamais utilisés pour reconnaître une entreprise par son domaine. */
const DOMAINES_PUBLICS = new Set([
  "gmail.com", "hotmail.com", "hotmail.ca", "outlook.com", "live.com", "live.ca", "yahoo.com", "yahoo.ca",
  "yahoo.fr", "icloud.com", "me.com", "videotron.ca", "videotron.qc.ca", "sympatico.ca", "bell.net", "msn.com",
  "globetrotter.net", "telus.net", "cgocable.ca", "derytele.com", "outlook.fr", "hotmail.fr", "protonmail.com",
]);
const AUTO = /(no-?reply|ne-?pas-?repondre|donotreply|mailer-daemon|postmaster|notifications?|newsletter|bounce|alerts?|security|info@info\.)/i;

// ───────────────────────── Lecture d'un message ─────────────────────────

export interface Courriel {
  id: string;
  threadId: string;
  de: string; // adresse de l'expéditeur, minuscules
  a: string[]; // destinataires (To + Cc), minuscules
  sujet: string;
  extrait: string;
  envoye: boolean; // écrit par nous
  categorie: string | null; // onglet Gmail (CATEGORY_*)
  enTetes: { listeDiffusion: boolean; auto: boolean };
}

const adresses = (v: string) => (v.match(/[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []).map((x) => x.toLowerCase());
const domaine = (e: string) => e.split("@")[1] ?? "";
const decode = (d?: string | null) => (d ? Buffer.from(d.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8") : "");

function corpsTexte(p?: gmail_v1.Schema$MessagePart): string {
  if (!p) return "";
  const parties: gmail_v1.Schema$MessagePart[] = [];
  const parcourir = (x: gmail_v1.Schema$MessagePart) => {
    parties.push(x);
    for (const e of x.parts ?? []) parcourir(e);
  };
  parcourir(p);
  const brut = parties.find((x) => x.mimeType === "text/plain" && x.body?.data);
  const t = brut
    ? decode(brut.body?.data)
    : decode(parties.find((x) => x.mimeType === "text/html" && x.body?.data)?.body?.data)
        .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&#39;/g, "'");
  return t.replace(/\s+/g, " ").trim();
}

export function lireCourriel(m: gmail_v1.Schema$Message): Courriel {
  const h = (n: string) => m.payload?.headers?.find((x) => x.name?.toLowerCase() === n.toLowerCase())?.value ?? "";
  const de = adresses(h("From"))[0] ?? "";
  const labels = m.labelIds ?? [];
  const corps = m.payload?.parts || m.payload?.body?.data ? corpsTexte(m.payload ?? undefined) : "";
  return {
    id: m.id ?? "",
    threadId: m.threadId ?? "",
    de,
    a: [...adresses(h("To")), ...adresses(h("Cc"))],
    sujet: h("Subject"),
    extrait: (corps || (m.snippet ?? "")).slice(0, 1500),
    envoye: labels.includes("SENT") || NOS_DOMAINES.includes(domaine(de)),
    categorie: labels.find((l) => l.startsWith("CATEGORY_")) ?? null,
    enTetes: {
      listeDiffusion: Boolean(h("List-Unsubscribe") || h("List-Id")),
      auto: AUTO.test(de) || /auto-(generated|replied)/i.test(h("Auto-Submitted")) || /bulk|list|junk/i.test(h("Precedence")),
    },
  };
}

// ───────────────────────── Annuaire du CRM ─────────────────────────

export interface Annuaire {
  /** Comptes de l'équipe (utilisateurs du CRM) : courriels internes, jamais client/lead. */
  equipe: Set<string>;
  partenaires: Set<string>;
  partenairesDomaines: Set<string>;
  clients: Set<string>;
  leads: Set<string>;
  fournisseurs: Set<string>;
  fournisseursDomaines: Set<string>;
}

export async function chargerAnnuaire(): Promise<Annuaire> {
  const { db } = await prismaOrg();
  const bas = (v: (string | null)[]) => v.filter((x): x is string => Boolean(x)).map((x) => x.trim().toLowerCase());
  const [users, refs, clients, contacts, vendors] = await Promise.all([
    prisma.user.findMany({ select: { email: true } }),
    (await prismaOrg()).db.referrer.findMany({ select: { email: true } }),
    (await prismaOrg()).db.client.findMany({ select: { email: true } }),
    (await prismaOrg()).db.contact.findMany({ select: { email: true, leadId: true, clientId: true } }),
    db.vendor.findMany({ select: { courriel: true } }),
  ]);
  const dom = (s: string[]) => new Set(s.map(domaine).filter((d) => d && !DOMAINES_PUBLICS.has(d) && !NOS_DOMAINES.includes(d)));
  const partenaires = bas(refs.map((r) => r.email));
  const fournisseurs = bas(vendors.map((v) => v.courriel));
  const equipe = new Set(bas(users.map((u) => u.email)));
  const sauf = (v: string[]) => new Set(v.filter((x) => !equipe.has(x)));
  return {
    equipe,
    partenaires: new Set(partenaires),
    partenairesDomaines: dom(partenaires),
    clients: sauf([...bas(clients.map((c) => c.email)), ...bas(contacts.filter((c) => c.clientId).map((c) => c.email))]),
    leads: sauf(bas(contacts.filter((c) => c.leadId && !c.clientId).map((c) => c.email))),
    fournisseurs: new Set(fournisseurs),
    fournisseursDomaines: dom(fournisseurs),
  };
}

// ───────────────────────── Règles sans IA ─────────────────────────

const FOURNISSEURS_CONNUS = ["canac.ca", "homedepot.ca", "homedepot.com", "rona.ca", "patrickmorin.com", "bmr.co", "ikea.com", "ikea.ca", "lowes.ca", "soumissionrenovation.ca"];
const GOUV = /(\.gouv\.qc\.ca|\.gc\.ca|canada\.ca|revenuquebec\.ca|cnesst\.gouv\.qc\.ca|rbq\.gouv\.qc\.ca|ccq\.org|registreentreprises|req\.gouv)$/;
const RE_CODE = /\b(code|v[ée]rifi|verify|verification|confirm (your|votre)|security alert|alerte de s[ée]curit[ée]|new login|nouvelle connexion|sign[- ]?in|mot de passe|password|2fa|one[- ]time|unique)\b/i;
const RE_FACTURE = /\b(factures?|invoices?|re[çc]u|receipt|relev[ée]|statement|bill(ing)?)\b/i;
const RE_PAIEMENT = /\b(interac|virement|e-?transfer|paiement (re[çc]u|effectu[ée])|payment (received|sent)|d[ée]p[ôo]t (re[çc]u|direct))\b/i;

export interface Decision {
  libelles: Libelle[];
  /** true = les règles suffisent, pas d'IA. */
  final: boolean;
  indices: string[];
}

export function regles(c: Courriel, an: Annuaire): Decision {
  const L = new Set<Libelle>();
  const indices: string[] = [];
  let final = false;
  // Pour un courriel envoyé, on regarde à qui on écrit ; sinon, qui nous écrit.
  const gens = c.envoye ? c.a.filter((x) => !NOS_DOMAINES.includes(domaine(x)) && !an.equipe.has(x)) : [c.de];
  const d = c.envoye ? "" : domaine(c.de);
  const sujet = c.sujet;

  if (gens.some((g) => an.partenaires.has(g) || an.partenairesDomaines.has(domaine(g)))) {
    L.add("Référencement");
    indices.push("partenaire du programme de référencement (CRM)");
    final = true;
  }
  if (gens.some((g) => an.clients.has(g))) {
    L.add("Client");
    indices.push("client du CRM");
  } else if (gens.some((g) => an.leads.has(g))) {
    L.add("Lead");
    indices.push("lead du CRM");
  }
  if (gens.some((g) => an.fournisseurs.has(g) || an.fournisseursDomaines.has(domaine(g))) || FOURNISSEURS_CONNUS.some((f) => d === f || d.endsWith(`.${f}`))) {
    L.add("Fournisseur");
    indices.push("fournisseur");
  }

  // Lead acheté sur SoumissionRénovation (aussi quand on le transfère à l'équipe).
  if (/nouveau client potentiel|information du client que vous avez achet/i.test(sujet)) {
    L.delete("Fournisseur");
    L.add("Lead");
    final = true;
  }
  if (d.endsWith("soumissionrenovation.ca")) {
    if (/nouveau client potentiel|information du client/i.test(sujet)) {
      L.delete("Fournisseur");
      L.add("Lead");
      final = true;
    } else if (RE_FACTURE.test(sujet)) {
      L.add("Facture");
      final = true;
    }
  }
  if (d.endsWith("interac.ca") || (!c.envoye && RE_PAIEMENT.test(sujet))) {
    L.add("Paiement");
    final = true;
  }
  if (GOUV.test(d)) {
    L.add("Admin & gouvernement");
    indices.push("organisme public");
  }
  if (!c.envoye && (c.enTetes.auto || d.includes("account.") || d.includes("security")) && RE_CODE.test(sujet) && !RE_FACTURE.test(sujet)) {
    L.add("Sécurité & codes");
    final = true;
  }
  if (!c.envoye && /^(mailer-daemon|postmaster)@/.test(c.de)) {
    L.add("Notifications");
    final = true;
  }
  // Alerte interne : envoyé par nous uniquement à l'équipe (résumés, « X a répondu »…).
  if (c.envoye && !gens.length && c.a.some((x) => an.equipe.has(x) || NOS_DOMAINES.includes(domaine(x))) && !L.size) {
    L.add("Notifications");
    if (/🤝|partenaire|entente|r[ée]f[ée]renc/i.test(sujet)) L.add("Référencement");
    final = true;
  }
  // Courriel envoyé par nous : règles si elles ont trouvé ; sinon l'IA (ex. client absent du CRM).
  if (c.envoye && L.size) final = true;
  return { libelles: [...L], final, indices };
}

// ───────────────────────── IA ─────────────────────────

const systeme = (identite: Pick<Identite, "nom" | "courriel">) => `Tu classes les courriels de la boîte ${identite.courriel ?? "courriel"} de ${identite.nom} (entrepreneur en
rénovation et terrassement, région de Québec). Choisis de 0 à 3 libellés UNIQUEMENT dans cette liste :
- "Référencement" : programme de partenaires qui nous réfèrent des clients (courtiers hypothécaires/immobiliers, designers, inspecteurs, notaires…), entente de référencement, réponses à nos courriels de partenariat.
- "Facture" : facture, reçu, relevé de compte (reçue d'un fournisseur/service, ou facture qu'on envoie).
- "Paiement" : virement Interac, paiement reçu ou envoyé, dépôt, confirmation de paiement, carte de crédit débitée.
- "Client" : client existant ou projet en cours (suivi de chantier, rendez-vous, soumission acceptée).
- "Lead" : client potentiel qui demande une soumission, un prix, une visite ; plateformes de leads.
- "Fournisseur" : fournisseur de matériaux, sous-traitant, compte chez un fournisseur, livraison de matériel.
- "Sécurité & codes" : codes de vérification, alertes de connexion, réinitialisation de mot de passe.
- "Pub & marketing" : infolettres, promotions, sollicitations commerciales (SEO, pub, prêts), offres de vente.
- "Admin & gouvernement" : Revenu Québec, ARC, CNESST, RBQ, CCQ, REQ, assurances, banque, comptable, juridique, abonnements de logiciels de l'entreprise.
- "Notifications" : avis automatiques de plateformes (Google, Meta, LinkedIn, TikTok…), rapports, accusés de réception, réponses automatiques.
Un courriel peut avoir plusieurs libellés (ex. facture d'un fournisseur = ["Facture","Fournisseur"]).
Les « indices CRM » fournis sont fiables. Réponds UNIQUEMENT en JSON : {"libelles": ["..."]}`;

export async function classerIa(c: Courriel, indices: string[]): Promise<Libelle[]> {
  const r = await appelOpenRouterChat({
    outil: "classement-courriel",
    model: MODELE,
    maxTokens: 60,
    temperature: 0,
    json: true,
    timeoutMs: 30000,
    messages: [
      { role: "system", content: avecConsigneNonFiable(systeme(await getIdentite())) },
      {
        role: "user",
        content: [
          // En-têtes et texte écrits par l'expéditeur = données externes ; onglet et indices CRM = fiables.
          enveloppeNonFiable("courriel_entrant", [`De : ${c.de}${c.envoye ? " (envoyé par nous)" : ""}`, `À : ${c.a.slice(0, 4).join(", ")}`, `Sujet : ${c.sujet}`, "---", c.extrait].join("\n")),
          `Onglet Gmail : ${c.categorie ?? "?"}${c.enTetes.listeDiffusion ? " · liste de diffusion" : ""}${c.enTetes.auto ? " · envoi automatique" : ""}`,
          indices.length ? `Indices CRM : ${indices.join(" ; ")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ],
  });
  const j = extractJson<{ libelles?: unknown }>(r.contenu);
  if (!j || !Array.isArray(j.libelles)) throw new Error("IA : JSON invalide");
  return j.libelles.filter((x): x is Libelle => (LIBELLES as readonly string[]).includes(String(x))).slice(0, 3);
}

/** Décision complète pour un message (règles, puis IA si besoin). */
export async function classer(c: Courriel, an: Annuaire): Promise<{ libelles: Libelle[]; ia: boolean }> {
  const r = regles(c, an);
  if (r.final) return { libelles: r.libelles, ia: false };
  const ia = await classerIa(c, r.indices);
  return { libelles: [...new Set([...r.libelles, ...ia])], ia: true };
}

// ───────────────────────── Gmail : libellés ─────────────────────────

export async function gmailClient() {
  return google.gmail({ version: "v1", auth: await getAuthedClient() });
}

/** Retourne nom → id des libellés, en créant ceux qui manquent. */
export async function assurerLibelles(gmail: gmail_v1.Gmail): Promise<Map<Libelle, string>> {
  const { data } = await gmail.users.labels.list({ userId: "me" });
  const parNom = new Map((data.labels ?? []).map((l) => [l.name ?? "", l.id ?? ""]));
  const res = new Map<Libelle, string>();
  for (const nom of LIBELLES) {
    let id = parNom.get(nom);
    if (!id) {
      const cree = await gmail.users.labels.create({
        userId: "me",
        requestBody: { name: nom, labelListVisibility: "labelShow", messageListVisibility: "show" },
      });
      id = cree.data.id ?? "";
    }
    res.set(nom, id);
  }
  return res;
}

export async function etiqueterFil(gmail: gmail_v1.Gmail, threadId: string, libelles: Libelle[], ids: Map<Libelle, string>) {
  const addLabelIds = libelles.map((l) => ids.get(l)).filter((x): x is string => Boolean(x));
  if (!addLabelIds.length) return;
  await gmail.users.threads.modify({ userId: "me", id: threadId, requestBody: { addLabelIds } });
}

// ───────────────────────── Passage continu (cron) ─────────────────────────

export async function classerNouveauxCourriels(): Promise<{ examines: number; etiquetes: number; ia: number; erreurs: number }> {
  const gmail = await gmailClient();
  const reglages = await reglagesOrg();
  const reglage = await reglages.lire(CLE_VUS);
  const vus = new Set<string>(reglage !== null ? (JSON.parse(reglage) as string[]) : []);
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const { data } = await gmail.users.messages.list({ userId: "me", q: REQUETE_CONTINUE, maxResults: 100, pageToken });
    ids.push(...(data.messages ?? []).map((m) => m.id).filter((x): x is string => Boolean(x)));
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken && ids.length < 300);

  const res = { examines: 0, etiquetes: 0, ia: 0, erreurs: 0 };
  const sauver = () => {
    const value = JSON.stringify([...vus].slice(-2000));
    return reglages.ecrire(CLE_VUS, value);
  };
  // ≤ 25 par passage, espacés : le quota Gmail est PARTAGÉ avec le reste du CRM (réponses partenaires, leads…).
  const aFaire = ids.filter((id) => !vus.has(id)).slice(0, 25);
  if (!aFaire.length) return res;

  const [an, libIds] = await Promise.all([chargerAnnuaire(), assurerLibelles(gmail)]);
  for (const id of aFaire) {
    res.examines++;
    try {
      const { data } = await gmail.users.messages.get({ userId: "me", id, format: "full" });
      const c = lireCourriel(data);
      const d = await classer(c, an);
      if (d.ia) res.ia++;
      if (d.libelles.length) {
        await etiqueterFil(gmail, c.threadId, d.libelles, libIds);
        res.etiquetes++;
      }
      vus.add(id);
    } catch (e) {
      res.erreurs++; // pas marqué vu : réessai au prochain passage
      const msg = (e as Error).message;
      if (/quota|rate limit/i.test(msg)) {
        journal.warn("[classement-courriel] quota Gmail atteint : arrêt du passage, reprise dans 5 min");
        break;
      }
      journal.error("[classement-courriel]", id, msg);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  await sauver();
  return res;
}

/** Marque comme « vus » les messages récents (après le classement de l'historique). */
export async function marquerRecentsVus(): Promise<number> {
  const gmail = await gmailClient();
  const { data } = await gmail.users.messages.list({ userId: "me", q: REQUETE_CONTINUE, maxResults: 300 });
  const ids = (data.messages ?? []).map((m) => m.id).filter((x): x is string => Boolean(x));
  const value = JSON.stringify(ids);
  await (await reglagesOrg()).ecrire(CLE_VUS, value);
  return ids.length;
}
