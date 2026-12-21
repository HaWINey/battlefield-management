/**
 * Outils MCP « ChatbotX » (alternative ManyChat auto-hébergée).
 * Tout passe par l'API publique de ChatbotX (/api/v1/…, jeton d'espace de travail « Exemple ») :
 *  - lecture : statistiques, boîte de réception (conversations + messages), flows, automatisations
 *    (commentaires Facebook/Instagram, mots-clés, déclencheurs), canaux connectés ;
 *  - contrôle : répondre dans une conversation, activer/désactiver un flow ou une automatisation,
 *    couper/remettre le bot dans une conversation (passage à un humain).
 * Calculs purs : lib/chatbot/stats.ts.
 *
 * Variables d'environnement :
 *  - CHATBOTX_API_KEY : jeton « ChatbotX API Access Token » (Réglages → Intégrations), permission « full » pour le contrôle ;
 *  - CHATBOTX_API_URL : URL de l'API de votre instance ChatbotX, ex. https://chat.example.com/api (ou l'adresse
 *    interne du conteneur si le CRM est branché au même réseau Docker). Obligatoire.
 */

import { getOrgId } from "@/lib/organisation/contexte";
import { exigerIntegration } from "@/lib/organisation/integrations";
import type { McpTool } from "@/lib/mcp/tools";
import { envoiBloque } from "@/lib/environnement";
import { contientUnPrix } from "@/lib/marketing/publication";
import { signerPourOrganisation } from "@/lib/chatbot/signature";
import { statsParCanal, type ConversationCbx, type MessageCbx } from "@/lib/chatbot/stats";

const JOUR_MS = 86_400_000;
const FUSEAU = "America/Toronto";

const s = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const n = (v: unknown, def: number, min: number, max: number): number => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : def;
};
const idNum = (v: unknown): string | null => {
  const x = s(v);
  return /^\d{1,19}$/.test(x) ? x : null;
};
const coupe = (t: string | null | undefined, max: number) => {
  const x = (t ?? "").trim();
  return x.length > max ? `${x.slice(0, max)}…` : x;
};

// ── API ChatbotX ────────────────────────────────────────────────────────────

type Requete = { method?: string; body?: unknown; query?: Record<string, unknown> };

export async function cbx<T>(chemin: string, init?: Requete): Promise<T> {
  // Opératrice : ChatbotX du .env (comme avant) ; autre organisation : SON ChatbotX (coffre, lot I0).
  const cfg = await exigerIntegration(await getOrgId(), "chatbotx");
  const cle = cfg.apiKey;
  if (!cle) throw new Error("CHATBOTX_API_KEY manquant (jeton « ChatbotX API Access Token » de l'espace Exemple)");
  if (!cfg.apiUrl) throw new Error("CHATBOTX_API_URL manquant (URL de l'API ChatbotX)");
  const base = cfg.apiUrl.replace(/\/$/, "");
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(init?.query ?? {})) {
    if (v === undefined || v === null || v === "") continue;
    // Les filtres tableau/objet de l'API ChatbotX se passent en JSON encodé (ex. status=["unread"]).
    q.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  const qs = q.toString();
  const methode = init?.method ?? "GET";
  if (methode !== "GET" && envoiBloque("chatbotx", `${methode} ${chemin}`)) return null as T;
  const res = await fetch(`${base}${chemin}${qs ? `?${qs}` : ""}`, {
    method: methode,
    headers: {
      Authorization: `Bearer ${cle}`,
      Accept: "application/json",
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(methode !== "GET" ? { "Idempotency-Key": `crm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` } : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  const texte = await res.text();
  if (!res.ok) {
    let msg = texte.slice(0, 300);
    try {
      const j = JSON.parse(texte) as { code?: string; message?: string; data?: unknown };
      msg = `${j.code ?? ""} ${j.message ?? ""}${j.data ? ` ${JSON.stringify(j.data).slice(0, 200)}` : ""}`.trim();
    } catch {
      /* corps non JSON */
    }
    throw new Error(`ChatbotX ${res.status} ${msg}`);
  }
  return (texte ? JSON.parse(texte) : null) as T;
}

export interface Page<T> {
  data: T[];
  pageCount?: number;
  nextCursor?: string | null;
}

/** Toutes les pages d'une liste paginée par numéro (flows, automatisations, canaux…). */
async function toutesPages<T>(chemin: string, query: Record<string, unknown> = {}, maxPages = 10): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const r = await cbx<Page<T>>(chemin, { query: { ...query, page, perPage: 50 } });
    out.push(...(r?.data ?? []));
    if (!r?.pageCount || page >= r.pageCount) break;
  }
  return out;
}

async function parLots<T, R>(items: T[], taille: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += taille) out.push(...(await Promise.all(items.slice(i, i + taille).map(f))));
  return out;
}

// ── Formes renvoyées par l'API (champs utilisés seulement) ──────────────────

interface ContactCbx {
  id: string;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
}

export interface MessageApi extends MessageCbx {
  id: string;
  conversationId: string;
  contactInboxId?: string;
  text?: string | null;
  type?: "message" | "comment" | string;
  sendError?: string | null;
  attachmentCount?: number;
  attachments?: unknown[];
  user?: { name?: string | null; email?: string | null } | null;
}

export interface ConversationApi {
  id: string;
  createdAt: string;
  lastActivityAt?: string | null;
  botEnabled: boolean;
  archivedAt?: string | null;
  followed?: boolean;
  adminRepliedAt?: string | null;
  contactRepliedAt?: string | null;
  awaitingHumanReplySince?: string | null;
  agentLastReadAt?: string | null;
  contactId: string;
  contact?: ContactCbx | null;
  contactInboxes?: { id: string; inboxId: string; channel: string; sourceUsername?: string | null; inbox?: { name?: string } }[];
  messages?: MessageApi[];
  assignedUser?: { name?: string | null; email?: string | null } | null;
}

const nomContact = (c?: ContactCbx | null) =>
  c ? c.fullName?.trim() || [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.email || c.phoneNumber || `contact ${c.id}` : null;

const canalDe = (c: ConversationApi) => c.contactInboxes?.[0]?.channel ?? "inconnu";

const qui = (m: MessageApi): string =>
  m.messageType === "incoming" ? "client" : m.senderType === "bot" ? "bot" : m.senderType === "user" ? `humain${m.user?.name ? ` (${m.user.name})` : ""}` : m.senderType;

const resumeMessage = (m: MessageApi, max = 400) => ({
  id: m.id,
  date: m.createdAt,
  de: qui(m),
  type: m.type === "comment" ? "commentaire" : m.messageType === "activity" ? "activité" : "message",
  texte: coupe(m.text, max) || (m.attachmentCount || m.attachments?.length ? `[${m.attachmentCount ?? m.attachments?.length} pièce(s) jointe(s)]` : ""),
  ...(m.sendError ? { erreur_envoi: m.sendError } : {}),
});

const resumeConversation = (c: ConversationApi) => {
  const dernier = [...(c.messages ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const ci = c.contactInboxes?.[0];
  return {
    id: c.id,
    contact: nomContact(c.contact),
    contact_id: c.contactId,
    canal: ci?.channel ?? null,
    compte: ci?.inbox?.name ?? null,
    pseudo: ci?.sourceUsername ?? null,
    derniere_activite: c.lastActivityAt ?? null,
    bot_actif: c.botEnabled,
    archivee: !!c.archivedAt,
    attend_reponse_humaine_depuis: c.awaitingHumanReplySince ?? null,
    non_lue: !!(c.lastActivityAt && (!c.agentLastReadAt || Date.parse(c.agentLastReadAt) < Date.parse(c.lastActivityAt))),
    assignee: c.assignedUser?.name ?? c.assignedUser?.email ?? null,
    dernier_message: dernier ? resumeMessage(dernier, 200) : null,
  };
};

const FILTRES: Record<string, string> = {
  non_repondu: "noAdminReply",
  non_lu: "unread",
  a_suivre: "followUp",
  archive: "archived",
  bloque: "blocked",
};

/** Messages d'une conversation jusqu'à `depuis` (ou `max` messages), du plus ancien au plus récent. */
async function messagesConversation(id: string, opts: { depuis?: number; max: number }): Promise<MessageApi[]> {
  const out: MessageApi[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 20 && out.length < opts.max; i++) {
    const r = await cbx<Page<MessageApi>>(`/v1/conversations/${id}/messages`, { query: { perPage: 50, cursor } });
    const lot = r?.data ?? [];
    out.push(...lot);
    const plusVieux = Math.min(...lot.map((m) => Date.parse(m.createdAt)).filter(Number.isFinite));
    if (!r?.nextCursor || !lot.length || (opts.depuis !== undefined && plusVieux < opts.depuis)) break;
    cursor = r.nextCursor;
  }
  const uniques = [...new Map(out.map((m) => [m.id, m])).values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return uniques.slice(-opts.max);
}

/** Conversations actives depuis `depuis` (l'API les liste par activité récente). */
async function conversationsActives(depuis: number, max: number): Promise<ConversationApi[]> {
  const out: ConversationApi[] = [];
  let cursor: string | undefined;
  let pagesVides = 0;
  for (let i = 0; i < 20 && out.length < max; i++) {
    const r = await cbx<Page<ConversationApi>>("/v1/conversations", { query: { perPage: 50, cursor, view: "compact" } });
    const lot = r?.data ?? [];
    const dansPeriode = lot.filter((c) => c.lastActivityAt && Date.parse(c.lastActivityAt) >= depuis);
    out.push(...dansPeriode);
    pagesVides = dansPeriode.length ? 0 : pagesVides + 1;
    if (!r?.nextCursor || !lot.length || pagesVides >= 2) break;
    cursor = r.nextCursor;
  }
  return out.slice(0, max);
}

// ── Automatisations : types reconnus pour l'activation ─────────────────────

const AUTOMATISATIONS = {
  flow: { chemin: (id: string) => `/v1/flows/${id}`, methode: "PATCH", corps: (actif: boolean) => ({ active: actif }) },
  commentaire_facebook: { chemin: (id: string) => `/v1/fb-comments/${id}`, methode: "PATCH", corps: (actif: boolean) => ({ isActive: actif }) },
  commentaire_instagram: { chemin: (id: string) => `/v1/ig-comments/${id}`, methode: "PATCH", corps: (actif: boolean) => ({ isActive: actif }) },
  mot_cle: { chemin: (id: string) => `/v1/keywords/${id}/status`, methode: "PATCH", corps: (actif: boolean, sens?: string) => ({ status: actif, type: sens === "outbound" ? "outbound" : "inbound" }) },
  declencheur: { chemin: (id: string) => `/v1/triggers/${id}/settings`, methode: "PATCH", corps: (actif: boolean) => ({ active: actif }) },
} as const;
type TypeAuto = keyof typeof AUTOMATISATIONS;

interface CommentAuto {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  inboxId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  repliesCount?: number;
  sentCount?: number;
  failedCount?: number;
  missedCount?: number;
  post?: { type?: string } | null;
  updatedAt?: string;
}

interface MotCle {
  id: string;
  keywords: string[];
  status: boolean;
  text?: string | null;
  flowId?: string | null;
  type: string;
}

const resumeCommentAuto = (a: CommentAuto) => ({
  id: a.id,
  nom: a.name,
  reseau: a.type,
  actif: a.isActive,
  publications: a.post?.type ?? null,
  debut: a.startTime ?? null,
  fin: a.endTime ?? null,
  reponses: a.repliesCount ?? 0,
  envoyes: a.sentCount ?? 0,
  echecs: a.failedCount ?? 0,
  manques: a.missedCount ?? 0,
});

// ── Outils ──────────────────────────────────────────────────────────────────

export const OUTILS_CHATBOT: McpTool[] = [
  {
    name: "chatbot_stats",
    description:
      "Statistiques ChatbotX (page Messenger et compte Instagram de l'entreprise) sur N jours : conversations actives, messages entrants/sortants (bot vs humain), messages clients sans réponse, délai MÉDIAN de première réponse (toutes réponses et réponses humaines seulement, en minutes), par canal et au total ; plus les nouveaux contacts et le total de contacts. Calcul à partir des messages (plafonné à `max_conversations`).",
    inputSchema: {
      type: "object",
      properties: {
        jours: { type: "number", description: "Période en jours (défaut 7, max 90)" },
        max_conversations: { type: "number", description: "Plafond de conversations analysées (défaut 200, max 500)" },
      },
    },
    handler: async (a) => {
      const jours = n(a.jours, 7, 1, 90);
      const fin = new Date();
      const debut = new Date(fin.getTime() - jours * JOUR_MS);
      const periode = { from: debut.toISOString(), to: fin.toISOString(), timezone: FUSEAU };
      const [convs, nouveaux, total] = await Promise.all([
        conversationsActives(debut.getTime(), n(a.max_conversations, 200, 1, 500)),
        cbx<{ data: { count: number } }>("/v1/analytics/new-contacts-count", { query: periode }).catch((e: Error) => ({ error: e.message })),
        cbx<{ data: { count: number } }>("/v1/analytics/contacts-count", { query: periode }).catch((e: Error) => ({ error: e.message })),
      ]);
      const avecMessages: ConversationCbx[] = await parLots(convs, 5, async (c) => ({
        canal: canalDe(c),
        messages: await messagesConversation(c.id, { depuis: debut.getTime(), max: 1000 }),
      }));
      return {
        periode: { debut: periode.from, fin: periode.to, jours },
        conversations_analysees: convs.length,
        par_canal: statsParCanal(avecMessages, debut.getTime()),
        nouveaux_contacts: "data" in nouveaux ? nouveaux.data.count : nouveaux,
        contacts_total: "data" in total ? total.data.count : total,
        note: "premiere_reponse_* = minutes entre le premier message client d'un tour et la première réponse ; sans_reponse = tours clients encore sans réponse.",
      };
    },
  },
  {
    name: "chatbot_conversations",
    description:
      "Boîte de réception ChatbotX : conversations récentes (plus récente activité d'abord) avec contact, canal (messenger/instagram), dernier message, bot actif ou non, en attente de réponse humaine. Filtres : non_repondu, non_lu, a_suivre, archive, bloque ; canal ; recherche par nom de contact.",
    inputSchema: {
      type: "object",
      properties: {
        filtre: { type: "string", enum: Object.keys(FILTRES), description: "Statut (facultatif). « non_repondu » = aucun humain n'a répondu" },
        canal: { type: "string", enum: ["messenger", "instagram"], description: "Facultatif" },
        recherche: { type: "string", description: "Texte cherché dans le nom/coordonnées du contact" },
        bot: { type: "string", enum: ["bot", "humain"], description: "« bot » = conversations gérées par le bot, « humain » = passées à un humain" },
        limite: { type: "number", description: "Nombre max (défaut 20, max 100)" },
        curseur: { type: "string", description: "Curseur « suivant » d'un appel précédent" },
      },
    },
    handler: async (a) => {
      const filtre = s(a.filtre);
      if (filtre && !FILTRES[filtre]) return { error: `filtre invalide (${Object.keys(FILTRES).join(", ")})` };
      const bot = s(a.bot);
      const r = await cbx<Page<ConversationApi>>("/v1/conversations", {
        query: {
          perPage: n(a.limite, 20, 1, 100),
          cursor: s(a.curseur) || undefined,
          status: filtre ? [FILTRES[filtre]] : undefined,
          channel: s(a.canal) || undefined,
          keyword: s(a.recherche) || undefined,
          botCategory: bot === "bot" ? "bot" : bot === "humain" ? "human" : undefined,
          view: "compact",
        },
      });
      return { conversations: (r?.data ?? []).map(resumeConversation), suivant: r?.nextCursor ?? null };
    },
  },
  {
    name: "chatbot_conversation",
    description:
      "Détail d'une conversation ChatbotX (id de chatbot_conversations) : contact, canal, état du bot, et ses messages du plus ancien au plus récent (client / bot / humain, commentaires inclus).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Id de la conversation" },
        limite: { type: "number", description: "Nombre de derniers messages (défaut 50, max 300)" },
      },
      required: ["id"],
    },
    handler: async (a) => {
      const id = idNum(a.id);
      if (!id) return { error: "id de conversation invalide (numérique)" };
      const [conv, messages] = await Promise.all([
        cbx<{ data: ConversationApi }>(`/v1/conversations/${id}`),
        messagesConversation(id, { max: n(a.limite, 50, 1, 300) }),
      ]);
      const c = conv?.data;
      if (!c) return { error: "conversation introuvable" };
      const { dernier_message: _ignore, ...entete } = resumeConversation(c);
      return { ...entete, contact_details: c.contact ? { email: c.contact.email ?? null, telephone: c.contact.phoneNumber ?? null } : null, messages: messages.map((m) => resumeMessage(m, 2000)) };
    },
  },
  {
    name: "chatbot_flows",
    description:
      "Flows et automatisations ChatbotX avec leur état (actif/inactif) : flows (ex. « Accueil »), automatisations de commentaires Facebook et Instagram (compteurs de réponses/échecs), mots-clés (réponses automatiques) et déclencheurs. Les ids servent à chatbot_activer.",
    inputSchema: {
      type: "object",
      properties: {
        inclure_inactifs: { type: "boolean", description: "Défaut true" },
      },
    },
    handler: async (a) => {
      const tous = a.inclure_inactifs !== false;
      const securise = <T>(p: Promise<T>) => p.catch((e: Error) => ({ error: e.message }));
      const [flows, fb, ig, motsEntrants, motsSortants, declencheurs] = await Promise.all([
        securise(toutesPages<{ id: string; name: string; active: boolean; enableInInbox: boolean; folderId?: string | null }>("/v1/flows", { active: tous ? false : true })),
        securise(toutesPages<CommentAuto>("/v1/fb-comments", tous ? {} : { isActive: true })),
        securise(toutesPages<CommentAuto>("/v1/ig-comments", tous ? {} : { isActive: true })),
        securise(toutesPages<MotCle>("/v1/keywords", { type: "inbound" })),
        securise(toutesPages<MotCle>("/v1/keywords", { type: "outbound" })),
        securise(toutesPages<{ id: string; name: string; active: boolean; conditions?: { type?: string }[]; actions?: ({ type?: string } | null)[] }>("/v1/triggers")),
      ]);
      const liste = <T, R>(x: T[] | { error: string }, f: (t: T) => R, garder: (t: T) => boolean = () => true) => (Array.isArray(x) ? x.filter((t) => tous || garder(t)).map(f) : x);
      return {
        flows: liste(flows, (f) => ({ id: f.id, nom: f.name, actif: f.active, lancable_depuis_inbox: f.enableInInbox }), (f) => f.active),
        commentaires_facebook: liste(fb, resumeCommentAuto),
        commentaires_instagram: liste(ig, resumeCommentAuto),
        mots_cles: [motsEntrants, motsSortants].every(Array.isArray)
          ? [...(motsEntrants as MotCle[]), ...(motsSortants as MotCle[])]
              .filter((k) => tous || k.status)
              .map((k) => ({ id: k.id, sens: k.type, mots: k.keywords, actif: k.status, reponse: coupe(k.text, 150) || null, flow_id: k.flowId ?? null }))
          : { entrants: motsEntrants, sortants: motsSortants },
        declencheurs: liste(
          declencheurs,
          (t) => ({ id: t.id, nom: t.name, actif: t.active, conditions: (t.conditions ?? []).map((c) => c.type).filter(Boolean), actions: (t.actions ?? []).map((x) => x?.type).filter(Boolean) }),
          (t) => t.active,
        ),
      };
    },
  },
  {
    name: "chatbot_canaux",
    description: "Canaux connectés à ChatbotX (Messenger, Instagram…) avec leur état (connected / degraded / needs_reauth / paused / disconnected), dernière erreur et expiration de l'autorisation ; plus les boîtes de réception (inbox ids utilisés par les autres outils).",
    inputSchema: { type: "object", properties: {} },
    handler: async () => {
      const [connexions, inboxes] = await Promise.all([
        toutesPages<{ id: string; provider: string; channel?: string | null; status: string; statusReason?: string | null; displayName: string; inboxId?: string | null; lastError?: string | null; authExpiresAt?: string | null; connectedAt?: string | null }>("/v1/connections", { kind: "channel" }),
        toutesPages<{ id: string; name: string; channel: string; status: string; sourceId: string }>("/v1/inboxes").catch((e: Error) => ({ error: e.message })),
      ]);
      return {
        canaux: connexions.map((c) => ({
          id: c.id,
          nom: c.displayName,
          canal: c.channel ?? c.provider,
          etat: c.status,
          raison: c.statusReason ?? null,
          derniere_erreur: c.lastError ?? null,
          autorisation_expire: c.authExpiresAt ?? null,
          connecte_le: c.connectedAt ?? null,
          inbox_id: c.inboxId ?? null,
        })),
        inboxes: Array.isArray(inboxes) ? inboxes.map((i) => ({ id: i.id, nom: i.name, canal: i.channel, etat: i.status, id_externe: i.sourceId })) : inboxes,
      };
    },
  },
  {
    name: "chatbot_envoyer_message",
    description:
      "Envoie une réponse écrite à un vrai client dans une conversation ChatbotX (Messenger ou Instagram ; pour un commentaire, répond au commentaire). AVANT d'appeler : montrer le texte exact et le destinataire à l'admin et attendre sa confirmation EXPLICITE, puis passer confirme=true. Jamais de prix (refusé automatiquement). Signé du nom de l'entreprise (« Exemple » pour Exemple ; ajouté si absent). Ton chaleureux, vouvoiement, québécois. Messenger/Instagram n'acceptent les messages libres que dans les 24 h suivant le dernier message du client.",
    inputSchema: {
      type: "object",
      properties: {
        conversation_id: { type: "string", description: "Id de chatbot_conversations" },
        texte: { type: "string", description: "Texte du message (max 1000 caractères). Pas de prix." },
        confirme: { type: "boolean", description: "true seulement après la confirmation explicite de l'admin" },
        reponse_privee: { type: "boolean", description: "Pour une conversation de commentaire : true = réponse en message privé plutôt qu'en commentaire public" },
        repondre_au_message_id: { type: "string", description: "Facultatif : id du message (commentaire) auquel répondre" },
      },
      required: ["conversation_id", "texte", "confirme"],
    },
    handler: async (a) => {
      if (a.confirme !== true) return { error: "Non envoyé : montrer le texte à l'admin, obtenir sa confirmation explicite, puis rappeler avec confirme=true." };
      const id = idNum(a.conversation_id);
      if (!id) return { error: "conversation_id invalide (numérique)" };
      const brut = s(a.texte);
      if (!brut) return { error: "texte requis" };
      if (contientUnPrix(brut)) return { error: "Refusé : le texte contient un prix. Convention Exemple : jamais de prix par message." };
      const texte = await signerPourOrganisation(brut);
      if (texte.length > 1000) return { error: `Texte trop long (${texte.length} / 1000 caractères, signature comprise)` };
      const repondreA = s(a.repondre_au_message_id);
      const m = await cbx<MessageApi | { data?: MessageApi } | null>(`/v1/conversations/${id}/messages`, {
        method: "POST",
        body: {
          text: texte,
          ...(repondreA ? { replyToMessageId: repondreA } : {}),
          ...(a.reponse_privee === true ? { isPrivateReply: true } : {}),
        },
      });
      const msg = (m && "data" in m && m.data ? m.data : m) as MessageApi | null;
      return { envoye: true, conversation_id: id, message_id: msg?.id ?? null, texte, erreur_envoi: msg?.sendError ?? null };
    },
  },
  {
    name: "chatbot_activer",
    description:
      "Active ou désactive un flow ou une automatisation ChatbotX (ids de chatbot_flows) : flow, commentaire_facebook, commentaire_instagram, mot_cle, declencheur. Change le comportement envers les vrais clients : confirmer avec l'admin avant (confirme=true).",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: Object.keys(AUTOMATISATIONS) },
        id: { type: "string" },
        actif: { type: "boolean", description: "true = activer, false = désactiver" },
        sens: { type: "string", enum: ["inbound", "outbound"], description: "Pour mot_cle seulement (sens donné par chatbot_flows ; défaut inbound)" },
        confirme: { type: "boolean", description: "true seulement après la confirmation de l'admin" },
      },
      required: ["type", "id", "actif", "confirme"],
    },
    handler: async (a) => {
      if (a.confirme !== true) return { error: "Non appliqué : confirmer avec l'admin, puis rappeler avec confirme=true." };
      const type = s(a.type) as TypeAuto;
      const def = AUTOMATISATIONS[type];
      if (!def) return { error: `type invalide (${Object.keys(AUTOMATISATIONS).join(", ")})` };
      const id = idNum(a.id);
      if (!id) return { error: "id invalide (numérique)" };
      if (typeof a.actif !== "boolean") return { error: "actif (booléen) requis" };
      const r = await cbx<{ id?: string; name?: string; active?: boolean; isActive?: boolean; status?: boolean; data?: { id?: string; name?: string; active?: boolean } }>(def.chemin(id), {
        method: def.methode,
        body: def.corps(a.actif, s(a.sens)),
      });
      const x = r?.data ?? r;
      return { ok: true, type, id, nom: x?.name ?? null, actif: x?.active ?? r?.isActive ?? r?.status ?? a.actif };
    },
  },
  {
    name: "chatbot_bot_conversation",
    description:
      "Coupe le bot dans une conversation (un humain prend le relais : le bot ne répond plus à ce client) ou le remet en marche. Confirmer avec l'admin avant (confirme=true).",
    inputSchema: {
      type: "object",
      properties: {
        conversation_id: { type: "string" },
        bot_actif: { type: "boolean", description: "false = passer à un humain, true = remettre le bot" },
        confirme: { type: "boolean" },
      },
      required: ["conversation_id", "bot_actif", "confirme"],
    },
    handler: async (a) => {
      if (a.confirme !== true) return { error: "Non appliqué : confirmer avec l'admin, puis rappeler avec confirme=true." };
      const id = idNum(a.conversation_id);
      if (!id) return { error: "conversation_id invalide (numérique)" };
      if (typeof a.bot_actif !== "boolean") return { error: "bot_actif (booléen) requis" };
      await cbx<{ success: true }>(`/v1/conversations/${id}/${a.bot_actif ? "enable-bot" : "disable-bot"}`, { method: "POST" });
      return { ok: true, conversation_id: id, bot_actif: a.bot_actif };
    },
  },
];
