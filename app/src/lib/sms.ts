import { journal } from "@/lib/journal";
/**
 * Point d'entrée UNIQUE des textos sortants — Twilio (lib/twilio.ts) depuis le 2026-11-02.
 * (BlueBubbles / Mac mini retiré le 2026-11-06.)
 *   startChat(phone, message, envoi)   → premier message à un numéro → chatGuid
 *   sendText(chatGuid, message, envoi) → message dans une conversation existante
 *
 * Garde d'envoi (L1-01, lib/envoi/garde.ts) AVANT tout : désabonnement du numéro, jamais de prix, lead archivé.
 * `envoi` (catégorie de l'envoi) : OBLIGATOIRE, chaque appelant se classe (test lib/envoi/inventaire.test.ts).
 * Refus Twilio 21610 = désabonnement inscrit + EnvoiRefuse (définitif).
 *
 * Le « chatGuid » stocké en base (Lead.chatGuid, ex. « SMS;-;+14185551234 ») est conservé tel
 * quel : c'est l'identifiant de conversation historique ; le numéro E.164 en est extrait.
 * Réception : webhook /api/webhooks/twilio-sms.
 */
import { randomUUID } from "node:crypto";
import { envoyerSmsTwilio } from "@/lib/twilio";
import type { ContexteEnvoi } from "@/lib/envoi/garde";

export type { ContexteEnvoi, CategorieEnvoi } from "@/lib/envoi/garde";

export interface SendResult {
  chatGuid?: string;
  providerId?: string;
}

/**
 * Interrupteur global du canal SMS. `SMS_ENABLED=false` coupe le canal : les envois deviennent
 * des no-op au lieu de lever une erreur (évite de faire échouer/boucler les jobs et les alertes).
 */
function smsActif(): boolean {
  return process.env.SMS_ENABLED !== "false";
}

/** Guid de conversation SMS : accepte un guid existant (iMessage;-;+1… → SMS;-;+1…) ou un numéro nu. */
function smsGuid(guidOrAddress: string): string {
  const addr = guidOrAddress.includes(";-;") ? guidOrAddress.split(";-;").pop() ?? guidOrAddress : guidOrAddress;
  return `SMS;-;${addr}`;
}

/** Premier contact : envoie le 1er message. Renvoie le chatGuid SMS. */
export async function startChat(phone: string, message: string, envoi: ContexteEnvoi): Promise<SendResult> {
  return sendText(phone, message, envoi);
}

/** Envoi dans une conversation (guid ou numéro). Une erreur Twilio remonte à l'appelant ; un refus = EnvoiRefuse. */
export async function sendText(chatGuid: string, message: string, envoi: ContexteEnvoi): Promise<SendResult> {
  const guid = smsGuid(chatGuid);
  // Garde AVANT l'interrupteur SMS_ENABLED : le mode observation journalise même quand le canal est coupé.
  const { garderEnvoi } = await import("@/lib/envoi/garde");
  await garderEnvoi("SMS", guid, message, envoi);
  if (!smsActif()) {
    journal.warn(`[sms] désactivé (SMS_ENABLED=false) — message non envoyé : ${message.slice(0, 80)}`);
    // Identifiant unique : LeadMessage.providerId est UNIQUE (L2B-49), deux envois à la même milliseconde ne se heurtent pas.
    return { chatGuid: guid, providerId: `sms-desactive-${Date.now()}-${randomUUID()}` };
  }
  // Intégration d'abord (R9) : une organisation sans Twilio échoue AVANT de consommer son quota de textos.
  const { exigerIntegration } = await import("@/lib/organisation/integrations");
  const { getOrgId } = await import("@/lib/organisation/contexte");
  await exigerIntegration(await getOrgId(), "twilio");
  // Module 13 : fonction `textos` et limite `textosParMois` de l'organisation active, AVANT l'envoi (Exemple : aucune limite).
  const { reserverTexto } = await import("@/lib/acces/quotas");
  await reserverTexto();
  const numero = toE164(guid.split(";-;").pop() ?? guid);
  let sid: string;
  try {
    sid = await envoyerSmsTwilio(numero, message);
  } catch (e) {
    // 21610 : le destinataire a déjà répondu STOP chez Twilio → désabonnement inscrit (toutes ses fiches) + refus définitif.
    if (/code 21610\b/.test((e as Error)?.message ?? "")) {
      const { desabonnerNumero } = await import("@/lib/envoi/desabonnements");
      await desabonnerNumero(numero, { source: "Twilio 21610", leadId: envoi.leadId ?? null }).catch((x) =>
        journal.error("[sms] désabonnement 21610 non inscrit", x),
      );
      const { EnvoiRefuse } = await import("@/lib/envoi/erreurs");
      throw new EnvoiRefuse("DESABONNE", "SMS");
    }
    throw e;
  }
  return { chatGuid: guid, providerId: sid };
}

/** Normalise un numéro nord-américain en E.164 (+1XXXXXXXXXX). */
export function toE164(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (raw.trim().startsWith("+")) return `+${digits}`;
  return `+1${digits}`;
}
