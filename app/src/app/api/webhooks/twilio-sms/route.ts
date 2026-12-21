import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { signatureTwilioValide } from "@/lib/twilio";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { journaliserCanalInconnu, orgDuNumeroTwilio } from "@/lib/organisation/canaux";
import { estNumeroInterne, traiterTexteEntrant } from "@/lib/sms-entrant";
import { partenaireParTelephone } from "@/lib/partenaires/reponses";
import { handleInboundMessage } from "@/lib/orchestrator";
import { toE164 } from "@/lib/sms";
import { contientVocal, texteAvecVocaux } from "@/lib/mms-vocal";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { texterAdmin } from "@/lib/notify-admin";
import { reparerAccentsCasses } from "@/lib/texte/accents-casses";

export const dynamic = "force-dynamic";

/**
 * Webhook Twilio « A message comes in » (POST form-urlencoded) du numéro du CRM.
 * Configuré sur le numéro : <AUTH_URL>/api/webhooks/twilio-sms
 * - signature X-Twilio-Signature vérifiée (jeton du compte) → 403 sinon ;
 * - message journalisé / lead créé (lib/sms-entrant.ts), idempotent par MessageSid ;
 * - réponse TwiML vide IMMÉDIATE ; Jean répond ensuite en arrière-plan
 *   (Twilio coupe à 15 s, une réponse IA peut être plus longue).
 */

const TWIML_VIDE = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

function urlPublique(): string {
  if (process.env.TWILIO_WEBHOOK_URL) return process.env.TWILIO_WEBHOOK_URL;
  const base = (process.env.AUTH_URL ?? "").replace(/\/$/, "");
  return `${base}/api/webhooks/twilio-sms`;
}

function twiml(status = 200) {
  return new NextResponse(TWIML_VIDE, { status, headers: { "Content-Type": "text/xml; charset=utf-8" } });
}

export async function POST(request: Request) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return NextResponse.json({ error: "Twilio non configuré" }, { status: 503 });

  const brut = await request.text();
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(brut)) params[k] = v;

  if (!signatureTwilioValide(token, urlPublique(), params, request.headers.get("x-twilio-signature"))) {
    journal.warn("[twilio-sms] signature refusée");
    return NextResponse.json({ error: "Signature invalide" }, { status: 403 });
  }

  // Sans session : organisation du numéro appelé (lib/organisation/canaux.ts, lot 11). Numéro inconnu : texto ignoré
  // (TwiML vide, Twilio ne réessaie pas), rien n'est créé nulle part — jamais « par défaut chez Exemple ».
  const org = await orgDuNumeroTwilio(params.To);
  if (!org) {
    journaliserCanalInconnu("TWILIO_NUMERO", params.To, "twilio-sms");
    return twiml();
  }
  return avecOrganisation(org, () => recevoir(params));
}

async function recevoir(params: Record<string, string>): Promise<Response> {
  const sid = params.MessageSid ?? params.SmsMessageSid;
  const from = params.From ?? "";
  if (!sid || !/\d{10}/.test(from.replace(/\D/g, ""))) return twiml();

  // Notre propre numéro (boucle) : ignorer.
  const notre = process.env.TWILIO_FROM_NUMBER ? toE164(process.env.TWILIO_FROM_NUMBER) : "";
  if (toE164(from) === notre) return twiml();
  // Numéros internes (L'admin, bureau ; réglage sms:numeros_internes, L2A-34) : jamais traités comme un client.
  // (sauf s'il est aussi une fiche partenaire contactée — ex. la fiche test de l'admin).
  // Employés, sous-traitants et fournisseurs : reconnus par traiterTexteEntrant (tâche, jamais de lead).
  if ((await estNumeroInterne(toE164(from))) && !(await partenaireParTelephone(toE164(from)))) {
    journal.info(`[twilio-sms] texto d'un numéro de Exemple (${toE164(from)}) ignoré — signature valide`);
    return twiml();
  }

  const nbMedias = Number(params.NumMedia ?? "0") || 0;
  const corps = reparerAccentsCasses((params.Body ?? "").trim());

  // Message vocal : transcription Whisper (jusqu'à quelques minutes) → traité en
  // arrière-plan, Twilio reçoit sa réponse tout de suite (coupure à 15 s).
  if (contientVocal(params)) {
    void (async () => {
      const { texte, incertain } = await texteAvecVocaux(corps, params);
      await traiter(from, texte, sid, incertain, params);
    })().catch((e) => journal.error("[twilio-sms] vocal:", (e as Error).message));
    return twiml();
  }

  const texte =
    corps + (nbMedias > 0 ? `${corps ? " " : ""}[${nbMedias} pièce${nbMedias > 1 ? "s" : ""} jointe${nbMedias > 1 ? "s" : ""} MMS — voir Twilio]` : "");
  if (!texte) return twiml();

  try {
    await traiter(from, texte, sid, false, params);
  } catch (e) {
    journal.error("[twilio-sms] traitement:", (e as Error).message);
    // 500 → Twilio réessaie ; l'idempotence par MessageSid évite le doublon.
    return twiml(500);
  }
  return twiml();
}

async function traiter(from: string, texte: string, sid: string, vocalIncertain: boolean, params: Record<string, string | undefined> = {}) {
  const r = await traiterTexteEntrant({ phone: from, text: texte, providerId: sid });
  // Photos du client (MMS) → fichiers de sa fiche (2026-11-22), en arrière-plan.
  if (r.leadId && !r.doublon && (Number(params.NumMedia ?? "0") || 0) > 0) {
    const leadId = r.leadId;
    void import("@/lib/leads/pieces-client")
      .then((m) => m.rangerMmsDansFiche(leadId, sid, params))
      .catch((e) => journal.warn("[twilio-sms] photos MMS non rangées", (e as Error).message));
  }
  if (!r.repondre || !r.leadId) return;
  const leadId = r.leadId;
  if (vocalIncertain) {
    // Vocal mal compris : pas de réponse d'Jean, l'admin reprend.
    const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, select: { title: true } });
    await (await prismaOrg()).db.todo
      .create({
        data: {
          organizationId: await getOrgId(),
          titre: `🎤 ${lead?.title ?? toE164(from)} : message vocal à écouter (transcription peu fiable)`,
          description: `${texte.slice(0, 1500)}\n\nTél. ${toE164(from)} — aucune réponse automatique envoyée.`,
          priorite: "HAUTE",
          statut: "A_FAIRE",
          leadId,
          echeance: new Date(Date.now() + 24 * 3600_000),
        },
      })
      .catch((e) => journal.error("[twilio-sms] tâche vocal:", (e as Error).message));
    await texterAdmin(`🎤 ${lead?.title ?? toE164(from)} a laissé un vocal mal compris, pas de réponse auto : ${texte.slice(0, 250)}`);
    return;
  }
  void handleInboundMessage(leadId).catch((e) =>
    journal.error(`[twilio-sms] orchestrateur ${leadId}:`, (e as Error).message),
  );
}
