/**
 * Adaptateur Twilio (SMS). Seul fournisseur SMS (lib/sms.ts).
 * Variables : TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER (E.164).
 * Aucune dépendance : API REST + signature HMAC-SHA1 vérifiée à la main.
 */

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { envoiBloque } from "@/lib/environnement";
import { getOrgId } from "@/lib/organisation/contexte";
import { exigerIntegration } from "@/lib/organisation/integrations";

/** Identifiants de l'organisation (opératrice : .env, comme avant ; autre : son coffre, lot I0). */
function config(c: { sid?: string; token?: string; from?: string }) {
  const { sid, token, from } = c;
  if (!sid || !token || !from) {
    throw new Error("Twilio : TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER manquant.");
  }
  return { sid, token, from };
}

/** Messages d'erreur Twilio les plus probables, en clair. */
const ERREURS: Record<number, string> = {
  21211: "numéro de destinataire invalide",
  21408: "envoi vers cette région non autorisé dans le compte Twilio",
  21610: "le destinataire a répondu STOP (désabonné chez Twilio)",
  21612: "Twilio ne peut pas joindre ce numéro (fixe ou non pris en charge)",
  21614: "ce numéro ne reçoit pas de textos (ligne fixe ?)",
  20003: "identifiants Twilio refusés",
  20429: "trop de requêtes (limite Twilio)",
};

/**
 * Codes Twilio qu'un nouvel essai ne corrigera pas (L2B-43) : jeton refusé, numéro invalide, désabonné, injoignable,
 * ligne fixe. Le répartiteur des jobs les classe FAILED au 1er essai (lib/jobs/executer.ts).
 */
export const CODES_DEFINITIFS = new Set([20003, 21211, 21610, 21612, 21614]);

/** Refus Twilio définitif. Le message garde le format « Twilio <statut> (code <n>) : … » (lib/sms.ts y lit 21610). */
export class ErreurTwilioDefinitive extends Error {
  readonly code: number;
  readonly statut: number;
  constructor(message: string, code: number, statut: number) {
    super(message);
    this.name = "ErreurTwilioDefinitive";
    this.code = code;
    this.statut = statut;
  }
}

export function estErreurTwilioDefinitive(e: unknown): e is ErreurTwilioDefinitive {
  return e instanceof ErreurTwilioDefinitive || (e as { name?: string } | null)?.name === "ErreurTwilioDefinitive";
}

/** Envoie un SMS. Renvoie le SID du message (SM…). Lève une erreur lisible sinon. */
export async function envoyerSmsTwilio(to: string, body: string): Promise<string> {
  if (envoiBloque("texto", `à ${to}`)) return `STAGING-${Date.now()}-${randomUUID()}`; // unique : LeadMessage.providerId est UNIQUE (L2B-49)
  // Étape 7 (R9) + lot I0 : opératrice = Twilio du .env ; autre organisation = SON Twilio (coffre), jamais celui de Exemple.
  const { sid, token, from } = config(await exigerIntegration(await getOrgId(), "twilio"));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: to, From: from, Body: body }).toString(),
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string };
    if (!res.ok || !json.sid) {
      const clair = json.code ? ERREURS[json.code] : undefined;
      const message = `Twilio ${res.status}${json.code ? ` (code ${json.code})` : ""} : ${clair ?? json.message ?? "erreur inconnue"}`;
      // 401 sans code lisible = identifiants refusés aussi (20003).
      const code = json.code ?? (res.status === 401 ? 20003 : undefined);
      if (code !== undefined && CODES_DEFINITIFS.has(code)) throw new ErreurTwilioDefinitive(message, code, res.status);
      throw new Error(message);
    }
    return json.sid;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Signature X-Twilio-Signature : base64(HMAC-SHA1(jeton, URL + clés triées + valeurs)).
 * `url` doit être l'adresse PUBLIQUE exacte configurée chez Twilio.
 */
export function signatureTwilio(token: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac("sha1", token).update(Buffer.from(data, "utf-8")).digest("base64");
}

export function signatureTwilioValide(
  token: string,
  url: string,
  params: Record<string, string>,
  recue: string | null,
): boolean {
  if (!recue) return false;
  const attendue = Buffer.from(signatureTwilio(token, url, params));
  const donnee = Buffer.from(recue);
  return attendue.length === donnee.length && timingSafeEqual(attendue, donnee);
}
