import { journal } from "@/lib/journal";
import { google } from "googleapis";
import { envoiBloque } from "@/lib/environnement";
import { getIdentite, ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { getOrgId } from "@/lib/organisation/contexte";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { BoiteCourrielAbsente, CIBLE_PLATEFORME, enregistrerBoite, estOperatrice, lireBoite, type GmailTokens } from "@/lib/courriel/boite";
import type { ContexteEnvoi } from "@/lib/envoi/garde";
import { urlApp } from "@/lib/config/url-app";

export type { GmailTokens } from "@/lib/courriel/boite";
export { BoiteCourrielAbsente, MESSAGE_BOITE_ABSENTE } from "@/lib/courriel/boite";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  pdfBuffer?: Buffer;
  pdfFilename?: string;
  /** Nom affiché de l'expéditeur (ASCII). Défaut : le nom commercial de l'entreprise (Paramètres → Entreprise). */
  fromName?: string;
  /** Réponse dans un fil Gmail existant (threadId Gmail + Message-ID du message auquel on répond). */
  threadId?: string;
  inReplyTo?: string;
  /**
   * Campagnes et infolettre SEULEMENT (jamais un courriel transactionnel) : adresse https du désabonnement en un clic
   * → en-têtes `List-Unsubscribe` et `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058, L1-10).
   */
  listUnsubscribe?: string;
  /**
   * Garde d'envoi (L1-01, lib/envoi/garde.ts) : catégorie de l'envoi (CLIENT_RELATION, CLIENT_TRANSACTION + gabarit,
   * PARTENAIRE, INTERNE…), lead lié, automatique ou non. OBLIGATOIRE : chaque appelant se classe (test d'inventaire
   * lib/envoi/inventaire.test.ts). Ignoré par sendEmailPlateforme (INTERNE implicite).
   */
  envoi: ContexteEnvoi;
}

/** Courriel de la plateforme (sendEmailPlateforme) et chemins internes : hors garde, catégorie facultative. */
type CourrielSansGarde = Omit<SendEmailOptions, "envoi"> & { envoi?: ContexteEnvoi };

// ── OAuth2 client ─────────────────────────────────────────────────────────────

export function getOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${urlApp()}/api/auth/gmail/callback`,
  );
}

// ── Jetons : par organisation (lib/courriel/boite.ts) ─────────────────────────
// Opératrice (Exemple) : AppSetting « gmail:tokens » de la plateforme, en clair, comme avant (aucune reconnexion).
// Autre organisation : AppSetting « gmail:boite » de SON organisation, chiffré. Défaut : organisation ACTIVE.

export async function getTokens(orgId?: string): Promise<GmailTokens | null> {
  return lireBoite(orgId ?? (await getOrgId()));
}

// ── Authenticated client (auto-refresh) ──────────────────────────────────────

/**
 * Client Google de la boîte de l'organisation (défaut : organisation active). Jamais la boîte d'une autre
 * organisation : sans boîte, l'opératrice lève son erreur habituelle, les autres BoiteCourrielAbsente.
 */
export async function getAuthedClient(orgId?: string) {
  const org = orgId ?? (await getOrgId());
  const tokens = await lireBoite(org);
  if (!tokens) {
    if (estOperatrice(org)) throw new Error("Gmail non autorisé — connectez votre compte Gmail dans Réglages → Courriel.");
    throw new BoiteCourrielAbsente(org);
  }

  const auth = getOAuth2Client();
  auth.setCredentials({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expiry_date: tokens.expiry_date,
  });

  // Jetons rafraîchis : enregistrés dans la boîte de CETTE organisation (capturée ici, pas le contexte du moment).
  auth.on("tokens", async (newTokens) => {
    const merged: GmailTokens = {
      ...tokens,
      access_token: newTokens.access_token ?? tokens.access_token,
      expiry_date: newTokens.expiry_date ?? tokens.expiry_date,
    };
    if (newTokens.refresh_token) merged.refresh_token = newTokens.refresh_token;
    await enregistrerBoite(org, merged);
  });

  return auth;
}

// ── Send email ────────────────────────────────────────────────────────────────

/** Encode une chaîne UTF-8 en base64 avec retour à la ligne à 76 caractères (RFC 2045). */
function b64(s: string): string {
  return Buffer.from(s, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
}

/**
 * En-tête RFC 2047 : encode en « mot-codé » UTF-8/base64 dès qu'il y a des
 * caractères non-ASCII (accents, tiret cadratin « — »). Sans ça, le sujet
 * ressort en charabia (« confirmÃƒÂ© Ã¢Â€Â” »). Sur une seule ligne (pas de
 * retour à la ligne, contrairement à b64 pour le corps).
 */
function encodeHeader(s: string): string {
  if (/^[\x00-\x7F]*$/.test(s)) return s;
  return `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
}

/** Exportée pour les tests (en-têtes). */
export function buildMimeMessage(opts: CourrielSansGarde & { from: string; fromName: string }): string {
  const boundary = `boundary_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const lines: string[] = [];

  const hasAttachment = !!opts.pdfBuffer;
  const contentType = hasAttachment
    ? `multipart/mixed; boundary="${boundary}"`
    : `multipart/alternative; boundary="${boundary}"`;

  // Parties texte/HTML encodées en base64 : évite la corruption du HTML brandé
  // (les « = » et lignes longues cassaient l'encodage quoted-printable déclaré).
  const partieTexte = (b: string) => {
    lines.push("Content-Type: text/plain; charset=utf-8");
    lines.push("Content-Transfer-Encoding: base64");
    lines.push("");
    lines.push(b64(b));
  };
  const partieHtml = (b: string) => {
    lines.push("Content-Type: text/html; charset=utf-8");
    lines.push("Content-Transfer-Encoding: base64");
    lines.push("");
    lines.push(b64(b));
  };

  lines.push(`From: ${opts.fromName.replace(/[^\x20-\x7e]|[<>"]/g, "")} <${opts.from}>`);
  lines.push(`To: ${opts.to}`);
  lines.push(`Subject: ${encodeHeader(opts.subject)}`);
  if (opts.inReplyTo && /^<[^<>\s]+>$/.test(opts.inReplyTo)) {
    lines.push(`In-Reply-To: ${opts.inReplyTo}`);
    lines.push(`References: ${opts.inReplyTo}`);
  }
  // Désabonnement en un clic (RFC 8058) : https seulement, sans espace ni chevron ni saut de ligne (en-tête intact).
  if (opts.listUnsubscribe && /^https:\/\/[^\s<>]+$/.test(opts.listUnsubscribe)) {
    lines.push(`List-Unsubscribe: <${opts.listUnsubscribe}>`);
    lines.push("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
  }
  lines.push("MIME-Version: 1.0");
  lines.push(`Content-Type: ${contentType}`);
  lines.push("");

  if (hasAttachment) {
    // Outer: mixed — first part is alternative (text/html), second is attachment
    lines.push(`--${boundary}`);
    lines.push(`Content-Type: multipart/alternative; boundary="${boundary}_alt"`);
    lines.push("");
    if (opts.text) {
      lines.push(`--${boundary}_alt`);
      partieTexte(opts.text);
    }
    lines.push(`--${boundary}_alt`);
    partieHtml(opts.html);
    lines.push(`--${boundary}_alt--`);
    lines.push("");
    // PDF attachment
    lines.push(`--${boundary}`);
    lines.push(`Content-Type: application/pdf; name="${opts.pdfFilename ?? "document.pdf"}"`);
    lines.push("Content-Transfer-Encoding: base64");
    lines.push(`Content-Disposition: attachment; filename="${opts.pdfFilename ?? "document.pdf"}"`);
    lines.push("");
    lines.push(opts.pdfBuffer!.toString("base64").replace(/(.{76})/g, "$1\r\n"));
    lines.push(`--${boundary}--`);
  } else {
    // Alternative only
    if (opts.text) {
      lines.push(`--${boundary}`);
      partieTexte(opts.text);
    }
    lines.push(`--${boundary}`);
    partieHtml(opts.html);
    lines.push(`--${boundary}--`);
  }

  return lines.join("\r\n");
}

/**
 * Envoi depuis la boîte de l'organisation ACTIVE (getOrgId : session, job, avecOrganisation).
 * Opératrice : exactement comme avant (GMAIL_FROM ou courriel de l'entreprise). Autre organisation : SA boîte
 * connectée ; sans boîte → BoiteCourrielAbsente, rien n'est envoyé (jamais par la boîte de Exemple).
 */
export async function sendEmail(opts: SendEmailOptions): Promise<void> {
  const orgId = await getOrgId();
  // Garde d'envoi (L1-01) : désabonnement de l'adresse, prix (sujet + texte + HTML visible), lead archivé.
  const { garderEnvoi } = await import("@/lib/envoi/garde");
  const { texteDuCourriel } = await import("@/lib/envoi/prix");
  await garderEnvoi("COURRIEL", opts.to, texteDuCourriel(opts), opts.envoi, orgId);
  await envoyerDepuis(orgId, opts);
}

/**
 * Courriels de la PLATEFORME (invitation d'un propriétaire, alertes aux entreprises, alertes à l'admin) : boîte de la
 * plateforme (info@ de Battlefield), quel que soit le contexte de l'appelant. Inventaire : docs/plan/DECISIONS.md,
 * « Boîte courriel par organisation ». Boîte non connectée : ERREUR (décision de l'admin, 2026-11-17 : jamais la boîte de
 * Exemple vers une autre entreprise), sauf `secoursOperatrice` (alertes à l'admin lui-même : la boîte de Exemple, comme avant).
 */
export const ERREUR_BOITE_PLATEFORME = "Boîte courriel de la plateforme non connectée (console → Courriel de la plateforme) : rien n'a été envoyé.";
export async function sendEmailPlateforme(opts: CourrielSansGarde, o: { secoursOperatrice?: boolean } = {}): Promise<void> {
  const tokens = await lireBoite(CIBLE_PLATEFORME);
  if (!tokens) {
    if (o.secoursOperatrice) return envoyerDepuis(ORG_OPERATEUR_ID, opts);
    if (envoiBloque("courriel", `plateforme (boîte non connectée) à ${opts.to} — ${opts.subject}`)) return; // hors production
    throw new Error(ERREUR_BOITE_PLATEFORME);
  }
  if (envoiBloque("courriel", `plateforme à ${opts.to} — ${opts.subject}`)) return;
  if (!tokens.email) throw new Error("Adresse de la boîte de la plateforme inconnue : reconnectez-la dans la console (Courriel de la plateforme).");
  const auth = await getAuthedClient(CIBLE_PLATEFORME);
  const gmail = google.gmail({ version: "v1", auth });
  const raw = buildMimeMessage({ ...opts, from: tokens.email, fromName: opts.fromName ?? "Battlefield" });
  try {
    await gmail.users.messages.send({ userId: "me", requestBody: { raw: Buffer.from(raw).toString("base64url"), ...(opts.threadId ? { threadId: opts.threadId } : {}) } });
  } catch (e) {
    if (/invalid_grant/i.test((e as Error).message ?? "")) {
      throw new Error("La connexion à la boîte de la plateforme a expiré ou a été révoquée : reconnectez-la dans la console. Rien n'a été envoyé.");
    }
    throw e;
  }
}

async function envoyerDepuis(orgId: string, opts: CourrielSansGarde): Promise<void> {
  if (!estOperatrice(orgId)) return envoyerDepuisBoiteOrg(orgId, opts);
  if (envoiBloque("courriel", `à ${opts.to} — ${opts.subject}`)) return;
  await reserverCourrielDe(orgId);
  const auth = await getAuthedClient(orgId);
  const gmail = google.gmail({ version: "v1", auth });
  const identite = await getIdentite(orgId);
  const from = process.env.GMAIL_FROM || identite.courriel;
  if (!from) throw new Error("Aucune adresse d'expéditeur : GMAIL_FROM ou le courriel de l'entreprise (Paramètres → Entreprise).");

  const raw = buildMimeMessage({ ...opts, from, fromName: opts.fromName ?? identite.nom });
  const encoded = Buffer.from(raw).toString("base64url");

  await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw: encoded, ...(opts.threadId ? { threadId: opts.threadId } : {}) },
  });
}

/**
 * Module 13 : limite `courrielsParJour` de l'organisation expéditrice, réservée AVANT l'envoi (QuotaDepasse = rien
 * n'est envoyé). Sans limite (Exemple) : aucune requête de plus que la lecture des droits en cache.
 */
async function reserverCourrielDe(orgId: string): Promise<void> {
  const { reserverCourriel } = await import("@/lib/acces/quotas");
  await reserverCourriel(orgId);
}

/** Autre organisation : refus AVANT tout (même hors production) si aucune boîte n'est connectée. */
async function envoyerDepuisBoiteOrg(orgId: string, opts: CourrielSansGarde): Promise<void> {
  const tokens = await lireBoite(orgId);
  if (!tokens) throw new BoiteCourrielAbsente(orgId);
  if (envoiBloque("courriel", `à ${opts.to} — ${opts.subject}`)) return;
  await reserverCourrielDe(orgId);
  const identite = await getIdentite(orgId);
  const from = tokens.email || identite.courriel;
  if (!from) throw new Error("Adresse de la boîte connectée inconnue : reconnectez votre boîte courriel dans Réglages → Courriel.");
  const auth = await getAuthedClient(orgId);
  const gmail = google.gmail({ version: "v1", auth });
  const raw = buildMimeMessage({ ...opts, from, fromName: opts.fromName ?? identite.nom });
  try {
    await gmail.users.messages.send({
      userId: "me",
      requestBody: { raw: Buffer.from(raw).toString("base64url"), ...(opts.threadId ? { threadId: opts.threadId } : {}) },
    });
  } catch (e) {
    // Jeton révoqué ou expiré (application Google en mode test : 7 jours) → message actionnable.
    if (/invalid_grant/i.test((e as Error).message ?? "")) {
      throw new Error("La connexion à votre boîte Gmail a expiré ou a été révoquée : reconnectez-la dans Réglages → Courriel. Rien n'a été envoyé.");
    }
    throw e;
  }
}

/** Fil d'un courriel reçu (pour y répondre dans le même fil) : threadId, Message-ID, sujet. */
export async function filCourriel(gmailId: string): Promise<{ threadId: string | null; messageId: string | null; sujet: string }> {
  const auth = await getAuthedClient();
  const gmail = google.gmail({ version: "v1", auth });
  const m = await gmail.users.messages.get({ userId: "me", id: gmailId, format: "metadata", metadataHeaders: ["Message-ID", "Message-Id", "Subject"] });
  const h = m.data.payload?.headers ?? [];
  const val = (n: string) => h.find((x) => x.name?.toLowerCase() === n)?.value ?? null;
  return { threadId: m.data.threadId ?? null, messageId: val("message-id"), sujet: val("subject") ?? "" };
}

// ── Courriels reçus ──────────────────────────────────────────────────────────

function decodeBase64Url(s: string): string {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf-8");
}

export interface CourrielRecu {
  gmailId: string;
  recuMs: number;
  de: string; // adresse seule, minuscules
  sujet: string;
  corps: string;
  /** En-têtes de réponse automatique (Auto-Submitted, X-Autoreply, Precedence: auto_reply…). */
  automatique?: boolean;
}

type PartieMime = { mimeType?: string | null; body?: { data?: string | null } | null; parts?: PartieMime[] | null };

/** Texte d'un message, en descendant dans les parties imbriquées (plain d'abord, sinon html). */
function texteMime(p: PartieMime, type: "text/plain" | "text/html"): string {
  if (p.mimeType === type && p.body?.data) return decodeBase64Url(p.body.data);
  for (const sous of p.parts ?? []) {
    const t = texteMime(sous, type);
    if (t) return t;
  }
  return "";
}

/** Plafond de messages examinés par passage d'un scanneur (L2B-41) : la suite vient au passage suivant. */
export const PLAFOND_COURRIELS_PAR_PASSAGE = 500;
/** Garde sur la liste : au plus ce nombre de pages de 500 identifiants (10 000 messages) dans la fenêtre. */
const PAGES_LISTE_MAX = 20;

/** Sous-ensemble du client Gmail utilisé par la lecture (un faux client suffit dans les tests). */
export interface LecteurGmail {
  users: {
    messages: {
      list(p: { userId: string; q: string; maxResults: number; pageToken?: string }): Promise<{ data: { messages?: { id?: string | null }[] | null; nextPageToken?: string | null } }>;
      get(p: { userId: string; id: string; format: string; metadataHeaders?: string[] }): Promise<{ data: { internalDate?: string | null; payload?: unknown } }>;
    };
  };
}

export interface CourrielsRecus {
  /** Messages retenus par `garder`, du plus ancien au plus récent. */
  messages: CourrielRecu[];
  /** Curseur : date du dernier message EXAMINÉ (retenu ou non) ; `depuisMs` si aucun. Jamais au-delà d'un message non lu. */
  plusRecentMs: number;
  /** Faux si le plafond a été atteint ou si la lecture s'est interrompue : il reste des messages pour le passage suivant. */
  complet: boolean;
}

/**
 * Courriels reçus (lus ou non) depuis `depuisMs`, sauf les nôtres. Ne marque rien
 * comme lu. `garder` filtre sur l'en-tête (adresse, sujet) AVANT de télécharger le
 * corps : seuls les messages retenus coûtent un 2e appel.
 *
 * L2B-41 (panne de ~19 h le 2026-12-03 : seuls les 50 plus récents étaient lus, le curseur sautait le reste) : la liste
 * est paginée jusqu'au bout, les messages sont examinés du plus ANCIEN au plus récent, au plus `plafond` par passage
 * (quota Gmail partagé), et le curseur s'arrête au dernier message examiné. Une erreur Gmail en cours de route (quota)
 * rend ce qui a été examiné avant elle ; une erreur dès le premier message est levée comme avant.
 */
export async function courrielsRecusDepuis(
  depuisMs: number,
  garder: (de: string, sujet: string) => boolean | Promise<boolean>,
  plafond: number = PLAFOND_COURRIELS_PAR_PASSAGE,
): Promise<CourrielsRecus> {
  const auth = await getAuthedClient();
  const gmail = google.gmail({ version: "v1", auth });
  return lireCourrielsRecus(gmail as unknown as LecteurGmail, depuisMs, garder, plafond);
}

/** Cœur de courrielsRecusDepuis, sur un client Gmail donné (testable). */
export async function lireCourrielsRecus(
  gmail: LecteurGmail,
  depuisMs: number,
  garder: (de: string, sujet: string) => boolean | Promise<boolean>,
  plafond: number = PLAFOND_COURRIELS_PAR_PASSAGE,
): Promise<CourrielsRecus> {
  const q = `in:inbox -from:me after:${Math.floor(depuisMs / 1000)}`;
  // 1. Tous les identifiants de la fenêtre (Gmail les rend du plus récent au plus ancien).
  const ids: string[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const liste = await gmail.users.messages.list({ userId: "me", q, maxResults: 500, ...(pageToken ? { pageToken } : {}) });
    for (const m of liste.data.messages ?? []) if (m.id) ids.push(m.id);
    pageToken = liste.data.nextPageToken ?? undefined;
    pages++;
  } while (pageToken && pages < PAGES_LISTE_MAX);
  if (pageToken) journal.error(`[gmail] plus de ${ids.length} courriels depuis le curseur : les plus anciens au-delà ne sont pas listés.`);
  // 2. Du plus ancien au plus récent, au plus `plafond`.
  ids.reverse();
  const aExaminer = ids.slice(0, Math.max(0, plafond));
  let complet = aExaminer.length === ids.length && !pageToken;

  const messages: CourrielRecu[] = [];
  let plusRecentMs = depuisMs;
  let examines = 0;
  for (const id of aExaminer) {
    let recu: { recuMs: number; message: CourrielRecu | null };
    try {
      recu = await examinerCourriel(gmail, id, depuisMs, garder);
    } catch (e) {
      if (examines === 0) throw e;
      journal.warn(`[gmail] lecture interrompue après ${examines} courriel(s), reprise au passage suivant :`, (e as Error).message);
      complet = false;
      break;
    }
    examines++;
    if (recu.recuMs <= depuisMs) continue; // after: est au jour près chez Gmail
    plusRecentMs = Math.max(plusRecentMs, recu.recuMs);
    if (recu.message) messages.push(recu.message);
  }
  if (!complet) journal.info(`[gmail] ${examines} courriel(s) examinés sur ${ids.length} : la suite au passage suivant.`);
  messages.sort((x, y) => x.recuMs - y.recuMs);
  return { messages, plusRecentMs, complet };
}

/** Un message : en-têtes, `garder`, puis le corps s'il est retenu. */
async function examinerCourriel(
  gmail: LecteurGmail,
  id: string,
  depuisMs: number,
  garder: (de: string, sujet: string) => boolean | Promise<boolean>,
): Promise<{ recuMs: number; message: CourrielRecu | null }> {
  const meta = await gmail.users.messages.get({ userId: "me", id, format: "metadata", metadataHeaders: ["From", "Subject", "Auto-Submitted", "X-Autoreply", "X-Autorespond", "Precedence", "X-Auto-Response-Suppress"] });
  const recuMs = Number(meta.data.internalDate ?? 0);
  if (recuMs <= depuisMs) return { recuMs, message: null };
  const h = ((meta.data.payload as { headers?: { name?: string | null; value?: string | null }[] | null } | undefined)?.headers ?? []);
  const fromHeader = h.find((x) => x.name === "From")?.value ?? "";
  const de = ((fromHeader.match(/<([^>]+)>/) ?? fromHeader.match(/([\w.+-]+@[\w.-]+\.\w+)/))?.[1] ?? "").toLowerCase();
  const sujet = h.find((x) => x.name === "Subject")?.value ?? "";
  if (!(await garder(de, sujet))) return { recuMs, message: null };
  const full = await gmail.users.messages.get({ userId: "me", id, format: "full" });
  const payload = (full.data.payload ?? {}) as PartieMime;
  const corps =
    texteMime(payload, "text/plain") ||
    texteMime(payload, "text/html").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n").replace(/<[^>]+>/g, " ");
  const val = (n: string) => (h.find((x) => x.name?.toLowerCase() === n.toLowerCase())?.value ?? "").toLowerCase();
  const automatique =
    (val("Auto-Submitted") !== "" && val("Auto-Submitted") !== "no") ||
    val("X-Autoreply") !== "" ||
    val("X-Autorespond") !== "" ||
    /auto_reply|auto-reply/.test(val("Precedence"));
  return { recuMs, message: { gmailId: id, recuMs, de, sujet, corps, automatique } };
}

/**
 * Vrai si `adresse` nous a écrit (boîte de l'organisation active) depuis `depuisMs` — réponses automatiques
 * (absence du bureau) exclues. Un seul appel de liste, plus un en-tête par message trouvé (au plus 5).
 * Sert à la séquence de premier contact d'un lead : ses réponses par courriel ne sont pas journalisées
 * dans LeadMessage, alors on regarde Gmail avant de passer au texto.
 */
export async function aEcritDepuis(adresse: string, depuisMs: number): Promise<boolean> {
  const a = adresse.trim().toLowerCase();
  if (!/^[^\s@"]+@[^\s@"]+\.[^\s@"]+$/.test(a)) return false;
  const auth = await getAuthedClient();
  const gmail = google.gmail({ version: "v1", auth });
  const q = `from:${a} -from:me after:${Math.floor(depuisMs / 1000)}`;
  const liste = await gmail.users.messages.list({ userId: "me", q, maxResults: 5, includeSpamTrash: false });
  for (const { id } of liste.data.messages ?? []) {
    if (!id) continue;
    const meta = await gmail.users.messages.get({ userId: "me", id, format: "metadata", metadataHeaders: ["Auto-Submitted", "X-Autoreply", "X-Autorespond", "Precedence"] });
    if (Number(meta.data.internalDate ?? 0) <= depuisMs) continue; // after: est au jour près chez Gmail
    const h = meta.data.payload?.headers ?? [];
    const val = (n: string) => (h.find((x) => x.name?.toLowerCase() === n.toLowerCase())?.value ?? "").toLowerCase();
    const automatique =
      (val("Auto-Submitted") !== "" && val("Auto-Submitted") !== "no") ||
      val("X-Autoreply") !== "" ||
      val("X-Autorespond") !== "" ||
      /auto_reply|auto-reply/.test(val("Precedence"));
    if (!automatique) return true;
  }
  return false;
}

export interface PieceJointeRecue {
  nom: string;
  mime: string;
  data: Buffer;
}

type PartieAvecFichier = { mimeType?: string | null; filename?: string | null; body?: { attachmentId?: string | null; data?: string | null; size?: number | null } | null; parts?: PartieAvecFichier[] | null };

/**
 * Pièces jointes d'un courriel reçu (PDF, images, tableurs) — demande de prix aux sous-traitants.
 * Bornées : 6 fichiers, 15 Mo chacun ; les petites images de signature (< 15 Ko) sont ignorées.
 */
export async function piecesJointesCourriel(gmailId: string): Promise<PieceJointeRecue[]> {
  const auth = await getAuthedClient();
  const gmail = google.gmail({ version: "v1", auth });
  const full = await gmail.users.messages.get({ userId: "me", id: gmailId, format: "full" });
  const parties: PartieAvecFichier[] = [];
  const parcourir = (p: PartieAvecFichier) => {
    if (p.filename && p.body?.attachmentId) parties.push(p);
    for (const s of p.parts ?? []) parcourir(s);
  };
  parcourir((full.data.payload ?? {}) as PartieAvecFichier);
  const utiles = parties.filter((p) => {
    const mime = (p.mimeType ?? "").toLowerCase();
    const taille = p.body?.size ?? 0;
    if (taille > 15 * 1024 * 1024) return false;
    if (mime.startsWith("image/")) return taille >= 15 * 1024;
    return /pdf|spreadsheet|excel|csv|msword|wordprocessing/.test(mime) || /\.(pdf|xlsx?|csv|docx?)$/i.test(p.filename ?? "");
  });
  const sortie: PieceJointeRecue[] = [];
  for (const p of utiles.slice(0, 6)) {
    const r = await gmail.users.messages.attachments.get({ userId: "me", messageId: gmailId, id: p.body!.attachmentId! });
    if (!r.data.data) continue;
    sortie.push({ nom: p.filename!, mime: (p.mimeType ?? "application/octet-stream").toLowerCase(), data: Buffer.from(r.data.data, "base64url") });
  }
  return sortie;
}

// ── Google Calendar ──────────────────────────────────────────────────────────

export interface CalendarEventOptions {
  summary: string;
  description?: string;
  location?: string;
  start: Date;
  durationMin: number;
  /** Événement d'un rendez-vous du CRM : marqué (propriété privée crm = « 1 ») pour le distinguer des autres (L2A-12). */
  crm?: boolean;
}

/** Changements d'un événement : SEULS les champs fournis sont envoyés (start et durationMin vont ensemble). */
export type MajEvenementOptions = Partial<Omit<CalendarEventOptions, "start" | "durationMin" | "crm">> & { start?: Date; durationMin?: number };

/**
 * Corps du « patch » Google : seulement les champs fournis (L2A-12). Avant, chaque déplacement renvoyait description et
 * lieu vides (ils étaient effacés dans Google) et le titre « Visite soumission » même pour un appel. Fonction pure (testée).
 */
export interface CorpsMajEvenement {
  summary?: string;
  description?: string;
  location?: string;
  start?: { dateTime: string; timeZone: string };
  end?: { dateTime: string; timeZone: string };
}
export function corpsMajEvenement(opts: MajEvenementOptions): CorpsMajEvenement {
  const corps: CorpsMajEvenement = {};
  if (opts.summary !== undefined) corps.summary = opts.summary;
  if (opts.description !== undefined) corps.description = opts.description;
  if (opts.location !== undefined) corps.location = opts.location;
  if (opts.start) {
    const end = new Date(opts.start.getTime() + (opts.durationMin ?? 30) * 60000);
    corps.start = { dateTime: opts.start.toISOString(), timeZone: "America/Toronto" };
    corps.end = { dateTime: end.toISOString(), timeZone: "America/Toronto" };
  }
  return corps;
}

export async function createCalendarEvent(opts: CalendarEventOptions): Promise<string | null> {
  try {
    const auth = await getAuthedClient();
    const calendar = google.calendar({ version: "v3", auth });
    const end = new Date(opts.start.getTime() + opts.durationMin * 60000);

    const event = await calendar.events.insert({
      calendarId: "primary",
      requestBody: {
        summary: opts.summary,
        description: opts.description ?? "",
        location: opts.location ?? "",
        start: { dateTime: opts.start.toISOString(), timeZone: "America/Toronto" },
        end: { dateTime: end.toISOString(), timeZone: "America/Toronto" },
        ...(opts.crm ? { extendedProperties: { private: { crm: "1" } } } : {}),
        reminders: {
          useDefault: false,
          overrides: [
            { method: "popup", minutes: 60 },
            { method: "popup", minutes: 15 },
          ],
        },
      },
    });
    return event.data.id ?? null;
  } catch (e) {
    journal.error("[gmail] Erreur création événement Calendar:", (e as Error).message);
    return null;
  }
}

/** Plage occupée du calendrier Google. `eventId` / `crm` : pour reconnaître les événements des RDV du CRM (L2A-17). */
export interface PlageGoogle {
  start: Date;
  end: Date;
  eventId?: string;
  /** Événement marqué « rendez-vous du CRM » à sa création (extendedProperties.private.crm = « 1 »). */
  crm?: boolean;
}

/** Événement Google tel que le renvoie events.list (champs lus seulement). */
export interface EvenementGoogleBrut {
  id?: string | null;
  status?: string | null;
  transparency?: string | null;
  start?: { dateTime?: string | null; date?: string | null } | null;
  end?: { dateTime?: string | null; date?: string | null } | null;
  attendees?: { self?: boolean | null; responseStatus?: string | null }[] | null;
  extendedProperties?: { private?: Record<string, string> | null } | null;
}

/** « AAAA-MM-JJ » (journée entière Google) → minuit de Québec ce jour-là. */
function minuitQuebecDe(date: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m ? instantQuebec(Number(m[1]), Number(m[2]), Number(m[3]), 0, 0) : null;
}

/**
 * Événement Google → plage occupée, comme le faisait free/busy (fonction pure, testée) : annulé, « disponible »
 * (transparent) ou refusé par la boîte = pas occupé ; journée entière = de minuit à minuit (heure de Québec).
 */
export function plageOccupee(e: EvenementGoogleBrut): PlageGoogle | null {
  if (e.status === "cancelled" || e.transparency === "transparent") return null;
  if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) return null;
  const start = e.start?.dateTime ? new Date(e.start.dateTime) : e.start?.date ? minuitQuebecDe(e.start.date) : null;
  const end = e.end?.dateTime ? new Date(e.end.dateTime) : e.end?.date ? minuitQuebecDe(e.end.date) : null;
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  return { start, end, ...(e.id ? { eventId: e.id } : {}), ...(e.extendedProperties?.private?.crm === "1" ? { crm: true } : {}) };
}

/** Petit cache (2 min) par organisation et calendrier : events.list est plus lourd que free/busy (L2A-17). */
const CACHE_OCCUPE_MS = 2 * 60_000;
const cacheOccupe = new Map<string, { a: number; de: number; jusqua: number; plages: PlageGoogle[] }>();

/**
 * Plages occupées du calendrier Google entre deux dates, avec l'identifiant de chaque événement (L2A-17 : events.list
 * au lieu de free/busy, pour que lib/availability.ts reconnaisse les événements de ses propres RDV).
 * Dégradation gracieuse : toute erreur retourne [] (le booking continue avec les seules données locales) ; Google en
 * panne ou jetons expirés : alerte à l'admin au plus une fois par 6 h (avant : rien, 01-B27). Boîte jamais connectée
 * (autre organisation) : rien à signaler.
 */
export async function getBusySlots(from: Date, to: Date): Promise<PlageGoogle[]> {
  try {
    const orgId = await getOrgId();
    // GOOGLE_CALENDAR_ID est le calendrier de l'opératrice ; une autre organisation lit le calendrier principal de SA boîte.
    const calendarId = estOperatrice(orgId) ? (process.env.GOOGLE_CALENDAR_ID || "primary") : "primary";
    const cle = `${orgId}|${calendarId}`;
    const enCache = cacheOccupe.get(cle);
    if (enCache && Date.now() - enCache.a < CACHE_OCCUPE_MS && enCache.de <= from.getTime() && enCache.jusqua >= to.getTime())
      return enCache.plages.filter((p) => p.end > from && p.start < to);
    const auth = await getAuthedClient(orgId);
    const calendar = google.calendar({ version: "v3", auth });
    // Un peu au-delà de `to` : la demande suivante (même horizon, quelques secondes plus tard) reste couverte par le cache.
    const jusqua = new Date(to.getTime() + CACHE_OCCUPE_MS);
    const plages: PlageGoogle[] = [];
    let pageToken: string | undefined;
    let pages = 0;
    do {
      const res = await calendar.events.list({
        calendarId,
        timeMin: from.toISOString(),
        timeMax: jusqua.toISOString(),
        singleEvents: true,
        showDeleted: false,
        maxResults: 2500,
        fields: "nextPageToken,items(id,status,transparency,start,end,attendees(self,responseStatus),extendedProperties)",
        ...(pageToken ? { pageToken } : {}),
      });
      for (const e of (res.data.items ?? []) as EvenementGoogleBrut[]) {
        const p = plageOccupee(e);
        if (p) plages.push(p);
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken && ++pages < 20);
    cacheOccupe.set(cle, { a: Date.now(), de: from.getTime(), jusqua: jusqua.getTime(), plages });
    return plages.filter((p) => p.end > from && p.start < to);
  } catch (e) {
    const message = (e as Error).message;
    if (e instanceof BoiteCourrielAbsente) {
      journal.info("[gmail] Agenda Google non lu (boîte non connectée)");
      return [];
    }
    journal.warn("[gmail] Agenda Google illisible (créneaux proposés sans lui) :", message);
    const { texterAdmin } = await import("@/lib/notify-admin");
    await texterAdmin(`⚠️ Agenda Google illisible : les créneaux de RDV sont proposés sans tenir compte de lui (${message.slice(0, 120)}). Vérifier la connexion Gmail dans Réglages → Courriel.`, {
      cle: "google-free-busy",
      equipe: false,
    }).catch(() => undefined);
    return [];
  }
}

export async function updateCalendarEvent(
  eventId: string,
  opts: MajEvenementOptions,
): Promise<void> {
  try {
    const corps = corpsMajEvenement(opts);
    if (Object.keys(corps).length === 0) return;
    const auth = await getAuthedClient();
    const calendar = google.calendar({ version: "v3", auth });

    await calendar.events.patch({
      calendarId: "primary",
      eventId,
      requestBody: corps,
    });
  } catch (e) {
    journal.error("[gmail] Erreur mise à jour événement Calendar:", (e as Error).message);
  }
}

export async function deleteCalendarEvent(eventId: string): Promise<void> {
  try {
    const auth = await getAuthedClient();
    const calendar = google.calendar({ version: "v3", auth });
    await calendar.events.delete({ calendarId: "primary", eventId });
  } catch (e) {
    journal.error("[gmail] Erreur suppression événement Calendar:", (e as Error).message);
  }
}
