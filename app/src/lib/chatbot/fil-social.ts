/**
 * Fil Messenger / Instagram d'un lead ou d'un client (ChatbotX), affiché sur la fiche comme les textos.
 * Le contact ChatbotX est retrouvé par son téléphone (E.164) puis par son courriel : les formulaires Meta
 * et l'agent IA remplissent ces deux champs. Une conversation ChatbotX regroupe tous les canaux du contact :
 * les messages sont séparés par canal (contactInbox) pour l'affichage et la réponse.
 */
import { cbx, type ConversationApi, type MessageApi, type Page } from "@/lib/mcp/outils-chatbot";
import { signerPourOrganisation } from "@/lib/chatbot/signature";
import { contientUnPrix } from "@/lib/marketing/publication";
import { toE164 } from "@/lib/sms";
import { journal } from "@/lib/journal";

export interface MessageSocial {
  id: string;
  date: string;
  /** client | bot | humain */
  de: "client" | "bot" | "humain";
  auteur: string | null;
  texte: string;
  commentaire: boolean;
  erreur: string | null;
}

export interface CanalSocial {
  conversationId: string;
  contactInboxId: string;
  inboxId: string;
  canal: string;
  compte: string | null;
  botActif: boolean;
  /** Dernier message du client sur ce canal (fenêtre de 24 h de Meta pour répondre). */
  dernierMessageClient: string | null;
  messages: MessageSocial[];
}

export type ResultatFil =
  | { etat: "ok"; canaux: CanalSocial[] }
  | { etat: "aucun" }
  | { etat: "non-configure"; message: string }
  | { etat: "erreur"; message: string };

const MAX_MESSAGES = 300;

export function libelleCanal(c: string | undefined): string {
  if (!c) return "Messagerie";
  if (/insta/i.test(c)) return "Instagram";
  if (/messenger|facebook/i.test(c)) return "Messenger";
  if (/whatsapp/i.test(c)) return "WhatsApp";
  return c;
}

function versMessage(m: MessageApi): MessageSocial | null {
  if (m.deletedAt || m.messageType === "activity") return null;
  const pj = m.attachmentCount || m.attachments?.length;
  const texte = (m.text ?? "").trim() || (pj ? `[${pj} pièce(s) jointe(s)]` : "");
  if (!texte) return null;
  const de = m.messageType === "incoming" ? "client" : m.senderType === "bot" ? "bot" : "humain";
  return {
    id: String(m.id),
    date: m.createdAt,
    de,
    auteur: de === "humain" ? m.user?.name ?? null : null,
    texte,
    commentaire: m.type === "comment",
    erreur: m.sendError ?? null,
  };
}

function estIntrouvable(e: unknown): boolean {
  return /ChatbotX 404/.test((e as Error)?.message ?? "");
}

function estNonConfigure(message: string): boolean {
  return /CHATBOTX_API_KEY|Intégration|integration/i.test(message);
}

/** Identifiants ChatbotX à essayer : téléphone puis courriel (ChatbotX crée un contact distinct par canal). */
export function identifiantsContact(phone?: string | null, email?: string | null): string[] {
  const ids: string[] = [];
  const chiffres = (phone ?? "").replace(/\D/g, "");
  const e164 = chiffres.length >= 10 ? toE164(phone as string) : null;
  if (e164) ids.push(`phone:${e164}`);
  const c = email?.trim().toLowerCase();
  if (c && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) ids.push(`email:${c}`);
  return ids;
}

async function messagesDuContact(identifiant: string, max = MAX_MESSAGES): Promise<MessageApi[] | null> {
  const out: MessageApi[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 6 && out.length < max; i++) {
    let r: Page<MessageApi> | null;
    try {
      r = await cbx<Page<MessageApi>>(`/v1/contacts/${encodeURIComponent(identifiant)}/messages`, { query: { perPage: Math.min(50, max), cursor } });
    } catch (e) {
      if (estIntrouvable(e)) return i === 0 ? null : out;
      throw e;
    }
    out.push(...(r?.data ?? []));
    cursor = r?.nextCursor ?? undefined;
    if (!cursor) break;
  }
  return out;
}

/** Sépare les messages d'une conversation par canal (contactInbox) ; sans canal connu → premier canal. */
export function grouperParCanal(conversationId: string, conv: ConversationApi | null | undefined, bruts: MessageApi[]): CanalSocial[] {
  const inboxes = conv?.contactInboxes ?? [];
  const canaux = new Map<string, CanalSocial>();
  for (const ci of inboxes) {
    canaux.set(String(ci.id), {
      conversationId,
      contactInboxId: String(ci.id),
      inboxId: String(ci.inboxId),
      canal: libelleCanal(ci.channel),
      compte: ci.inbox?.name ?? null,
      botActif: conv?.botEnabled ?? true,
      dernierMessageClient: null,
      messages: [],
    });
  }
  for (const m of bruts) {
    const msg = versMessage(m);
    if (!msg) continue;
    const cle = m.contactInboxId && canaux.has(String(m.contactInboxId)) ? String(m.contactInboxId) : canaux.keys().next().value;
    if (!cle) continue;
    const c = canaux.get(cle)!;
    c.messages.push(msg);
    if (msg.de === "client" && (!c.dernierMessageClient || Date.parse(msg.date) > Date.parse(c.dernierMessageClient))) c.dernierMessageClient = msg.date;
  }
  for (const c of canaux.values()) c.messages.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const liste = [...canaux.values()];
  const avec = liste.filter((c) => c.messages.length > 0);
  return avec.length ? avec : liste.slice(0, 1);
}

/** Toutes les conversations Messenger / Instagram du client (par téléphone ET par courriel), une entrée par canal. */
export async function filSocial(phone?: string | null, email?: string | null): Promise<ResultatFil> {
  const ids = identifiantsContact(phone, email);
  if (ids.length === 0) return { etat: "aucun" };
  try {
    const vues = new Set<string>();
    const canaux: CanalSocial[] = [];
    for (const id of ids) {
      const bruts = await messagesDuContact(id);
      if (!bruts || bruts.length === 0) continue;
      const conversationId = String(bruts[0].conversationId);
      if (vues.has(conversationId)) continue;
      vues.add(conversationId);
      const conv = (await cbx<{ data: ConversationApi }>(`/v1/conversations/${conversationId}`))?.data;
      canaux.push(...grouperParCanal(conversationId, conv, bruts));
    }
    if (canaux.length === 0) return { etat: "aucun" };
    canaux.sort((a, b) => (Date.parse(b.messages.at(-1)?.date ?? "") || 0) - (Date.parse(a.messages.at(-1)?.date ?? "") || 0));
    return { etat: "ok", canaux };
  } catch (e) {
    const message = (e as Error).message ?? "Erreur";
    if (estNonConfigure(message)) return { etat: "non-configure", message };
    journal.error("[fil-social] lecture ChatbotX:", message);
    return { etat: "erreur", message };
  }
}

export interface EtatBotSocial {
  conversationId: string;
  canal: string;
  botActif: boolean;
}

/** État du bot de chaque conversation Messenger/Instagram du client (léger : 1 message lu par contact). [] si rien ou ChatbotX muet. */
export async function etatBotSocial(phone?: string | null, email?: string | null, delaiMs = 4000): Promise<EtatBotSocial[]> {
  const travail = (async () => {
    const out: EtatBotSocial[] = [];
    for (const id of identifiantsContact(phone, email)) {
      const bruts = await messagesDuContact(id, 1);
      if (!bruts || bruts.length === 0) continue;
      const conversationId = String(bruts[0].conversationId);
      if (out.some((e) => e.conversationId === conversationId)) continue;
      const conv = (await cbx<{ data: ConversationApi }>(`/v1/conversations/${conversationId}`))?.data;
      const canaux = [...new Set((conv?.contactInboxes ?? []).map((ci) => libelleCanal(ci.channel)))];
      out.push({ conversationId, canal: canaux.join(" / ") || "Messagerie", botActif: conv?.botEnabled ?? true });
    }
    return out;
  })();
  try {
    return await Promise.race([travail, new Promise<EtatBotSocial[]>((r) => setTimeout(() => r([]), delaiMs))]);
  } catch (e) {
    const message = (e as Error).message ?? "";
    if (!estNonConfigure(message)) journal.warn("[fil-social] état du bot:", message);
    return [];
  }
}

/** Coupe (false) ou remet (true) le bot dans la conversation. */
export async function basculerBot(conversationId: string, actif: boolean): Promise<void> {
  if (!/^\d{1,19}$/.test(conversationId)) throw new Error("Conversation invalide");
  await cbx(`/v1/conversations/${conversationId}/${actif ? "enable-bot" : "disable-bot"}`, { method: "POST" });
}

/** Coupe le bot de toutes les conversations Messenger/Instagram du client ; retourne les canaux coupés. Au mieux. */
export async function couperBotDuContact(phone?: string | null, email?: string | null): Promise<string[]> {
  const etats = await etatBotSocial(phone, email, 10_000);
  const coupes: string[] = [];
  for (const e of etats.filter((x) => x.botActif)) {
    await basculerBot(e.conversationId, false);
    coupes.push(e.canal);
  }
  return coupes;
}

/**
 * Réponse écrite par l'équipe dans le canal choisi : jamais de prix, signée du nom de l'entreprise (« Exemple » pour Exemple).
 * Meta n'accepte un message libre que dans les 24 h suivant le dernier message du client : l'erreur
 * d'envoi de ChatbotX est renvoyée telle quelle.
 */
export async function repondreSocial(conversationId: string, inboxId: string, brut: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^\d{1,19}$/.test(conversationId) || !/^\d{1,19}$/.test(inboxId)) return { ok: false, error: "Conversation invalide" };
  const t = brut.trim();
  if (!t) return { ok: false, error: "Message vide" };
  if (contientUnPrix(t)) return { ok: false, error: "Refusé : jamais de prix par message (convention Exemple)." };
  const texte = await signerPourOrganisation(t);
  if (texte.length > 1000) return { ok: false, error: `Trop long (${texte.length} / 1000 caractères, signature comprise)` };
  const r = await cbx<MessageApi | { data?: MessageApi } | null>(`/v1/conversations/${conversationId}/messages`, {
    method: "POST",
    body: { text: texte, inboxId },
  });
  const msg = (r && "data" in r && r.data ? r.data : r) as MessageApi | null;
  if (msg?.sendError) return { ok: false, error: `Non envoyé par Meta : ${msg.sendError}` };
  return { ok: true };
}
