/**
 * Conversation Messenger / Instagram (ChatbotX) d'un lead, vue par les automatismes du CRM (2026-11-22).
 *
 * Un lead Facebook (Lead Ads) reçoit le message automatique « Hello! I filled out your form… » dans Messenger,
 * et l'agent IA de ChatbotX lui répond tout de suite. Avant : le CRM lui envoyait quand même son courriel, puis le
 * texto de 2 h « quel genre de projet vous avez en tête? », même après un rendez-vous pris dans Messenger, et Alex
 * redemandait tout par texto. Maintenant :
 *   - `clientActifSurMessagerie` : le client a vraiment écrit dans Messenger → la séquence courriel / texto s'arrête ;
 *   - `resumeConversationSociale` : le fil, lu par Alex quand le client lui texte.
 * Toujours « au mieux » : ChatbotX lent ou absent ne bloque jamais un envoi ni une réponse.
 */
import { filSocial, type MessageSocial } from "@/lib/chatbot/fil-social";
import { journal } from "@/lib/journal";

/** Message écrit automatiquement par Facebook pour un formulaire Lead Ads (pas par la personne). */
export function estMessageFormulaire(texte: string): boolean {
  return /^hello!?\s+i filled out your form/i.test(texte.trim());
}

async function messagesDuClient(phone?: string | null, email?: string | null, delaiMs = 6000): Promise<MessageSocial[] | null> {
  try {
    const r = await Promise.race([
      filSocial(phone, email),
      new Promise<null>((ok) => setTimeout(() => ok(null), delaiMs)),
    ]);
    if (!r || r.etat !== "ok") return r === null ? null : [];
    return r.canaux
      .filter((c) => !c.messages.every((m) => m.commentaire))
      .flatMap((c) => c.messages.filter((m) => !m.commentaire))
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  } catch (e) {
    journal.warn("[conversation-sociale] lecture ChatbotX impossible", (e as Error).message);
    return null;
  }
}

/** Le client a écrit lui-même en message privé (autre chose que le message automatique du formulaire). null = inconnu. */
export async function clientActifSurMessagerie(phone?: string | null, email?: string | null): Promise<boolean | null> {
  const msgs = await messagesDuClient(phone, email);
  if (msgs === null) return null;
  return msgs.some((m) => m.de === "client" && !estMessageFormulaire(m.texte) && !/^\[\d+ pièce/.test(m.texte));
}

/** Les derniers échanges privés du client, en texte (« client : … / Exemple : … »), ou null s'il n'y a rien. */
export async function resumeConversationSociale(phone?: string | null, email?: string | null, max = 30): Promise<string | null> {
  const msgs = await messagesDuClient(phone, email);
  if (!msgs || msgs.length === 0) return null;
  const lignes = msgs.slice(-max).map((m) => {
    const quand = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(m.date));
    const qui = m.de === "client" ? "client" : "Exemple";
    const texte = estMessageFormulaire(m.texte) ? "[formulaire Facebook rempli]" : m.texte.replace(/\s+/g, " ").slice(0, 400);
    return `${quand} ${qui} : ${texte}`;
  });
  // Seulement le message du formulaire : rien d'utile pour Alex.
  if (msgs.every((m) => m.de !== "client" || estMessageFormulaire(m.texte)) && msgs.length <= 2) return null;
  return lignes.join("\n");
}
