/**
 * L7-09 — Conversations Messenger / Instagram (ChatbotX) pour la boîte Messages : lecture seulement, au plus 4 s (la page
 * ne l'attend jamais plus : ChatbotX lent ou en panne = bandeau « Messenger indisponible », le reste s'affiche).
 * Répondre et régler le bot : cadre ChatbotX du CRM (/publier?vue=chatbot) ou fiche du lead (fil Messenger).
 */
import { cbx, type ConversationApi, type Page } from "@/lib/mcp/outils-chatbot";
import type { CanalAutre } from "../boite-logique";
import { aRepondreAutre, extrait, raisonSansReponse, type FilAutre } from "./commun";

/** Conversations lues (les plus récemment actives). */
export const MAX_CONVERSATIONS = 50;
export const DELAI_SOCIAL_MS = 4_000;
export const LIEN_CHATBOT = "/publier?vue=chatbot";

/** Canal ChatbotX → canal de la boîte (null = autre canal, ignoré). */
export function canalSocial(c: string | undefined | null): CanalAutre | null {
  if (!c) return null;
  if (/insta/i.test(c)) return "instagram";
  if (/messenger|facebook/i.test(c)) return "messenger";
  return null;
}

const nom = (c: ConversationApi["contact"]): string =>
  (c && (c.fullName?.trim() || [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.email || c.phoneNumber)) || "Contact sans nom";

/**
 * Une conversation → une ligne (code pur). À répondre : un humain est attendu (`awaitingHumanReplySince`), ou bien le bot
 * est coupé et le dernier message vient du client. Archivée ou d'un autre canal = aucune ligne.
 */
export function versFilSocial(c: ConversationApi): FilAutre | null {
  if (c.archivedAt) return null;
  const ci = c.contactInboxes?.[0];
  const canal = canalSocial(ci?.channel);
  if (!canal) return null;
  const visibles = (c.messages ?? []).filter((m) => !m.deletedAt && m.messageType !== "activity");
  const d = [...visibles].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const recu = c.contactRepliedAt ? new Date(c.contactRepliedAt) : null;
  const admin = c.adminRepliedAt ? new Date(c.adminRepliedAt) : null;
  // Sans messages dans la vue compacte : sens déduit des dates de réponse du client et de l'équipe.
  const entrant = d ? d.messageType === "incoming" : !!recu && (!admin || recu > admin);
  const le = d ? new Date(d.createdAt) : new Date(c.lastActivityAt ?? c.createdAt);
  const auteur: FilAutre["dernier"]["auteur"] = entrant ? "client" : d?.senderType === "bot" ? "bot" : "nous";
  const attendHumain = !!c.awaitingHumanReplySince;
  // Passe 17 : STOP, réaction ou réponse automatique en dernier = rien à faire (règles existantes du CRM).
  const sansReponse = entrant && d?.text ? raisonSansReponse({ corps: d.text }) : null;
  return {
    canal,
    refId: String(c.id),
    personne: nom(c.contact),
    detail: ci?.inbox?.name ?? null,
    dernier: { entrant, auteur, le, extrait: extrait(d?.text) || (d && (d.attachmentCount || d.attachments?.length) ? "[pièce jointe]" : "") },
    recuLe: recu ?? (entrant ? le : null),
    traiteLe: null,
    aRepondre: !sansReponse && (attendHumain || (!c.botEnabled && aRepondreAutre(entrant, le, null))),
    sansReponse,
    botActif: c.botEnabled,
    lien: LIEN_CHATBOT,
  };
}

/** Conversations récentes de ChatbotX (une seule page), au plus `delaiMs`. Erreur ou délai dépassé = lève. */
export async function filsSociaux(delaiMs = DELAI_SOCIAL_MS): Promise<FilAutre[]> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<never>((_, rejeter) => {
    minuterie = setTimeout(() => rejeter(new Error(`ChatbotX n'a pas répondu en ${Math.round(delaiMs / 1000)} s`)), delaiMs);
  });
  try {
    const r = await Promise.race([cbx<Page<ConversationApi>>("/v1/conversations", { query: { perPage: MAX_CONVERSATIONS, view: "compact" } }), delai]);
    return (r?.data ?? []).map(versFilSocial).filter((f): f is FilAutre => f !== null);
  } finally {
    clearTimeout(minuterie);
  }
}
