import { revalidatePath } from "next/cache";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { sendEmail } from "@/lib/gmail";
import { sendSms } from "@/lib/orchestrator";
import { startChat } from "@/lib/sms";
import { integrationDe } from "@/lib/organisation/integrations";
import { publicSignUrl } from "@/lib/public-link";
import { courrielSoumission, textoSoumission } from "@/lib/soumission-courriel";
import { destinatairesEnvoi } from "@/lib/soumission-envoi-apercu";
import { getIdentite } from "@/lib/organisation/parametres";
import { marquerSoumissionEnvoyee } from "@/lib/actions/soumission-followup";
import { noterPremierEnvoi } from "@/lib/leads/premieres-fois";

export interface SendQuoteResult {
  ok: boolean;
  error?: string;
  emailSent: boolean;
  smsSent: boolean;
}

/**
 * Cœur de l'envoi d'une soumission au client : courriel (lien de signature) + texto.
 * Passe le devis à ENVOYE et démarre les suivis automatiques (lead).
 * PAS un server action, aucune vérification de session ici. Deux appelants seulement :
 * sendQuoteToClient (session ADMIN/OFFICE) et l'outil MCP send_quote (réseau privé seulement).
 */
export async function sendQuoteCore(
  user: AuditUser,
  quoteId: string,
  opts: { viaEmail?: boolean; viaSms?: boolean } = { viaEmail: true, viaSms: true },
): Promise<SendQuoteResult> {
  const viaEmail = opts.viaEmail !== false;
  // Organisation sans Twilio (R9) : aucun texto tenté, le courriel part seul (jamais d'erreur « texto » à l'utilisateur).
  const textos = !!(await integrationDe(await getOrgId(), "twilio"));
  const viaSms = opts.viaSms !== false && textos;

  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: quoteId },
    include: {
      client: true,
      lead: { include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } },
    },
  });
  if (!quote) return { ok: false, error: "Soumission introuvable.", emailSent: false, smsSent: false };

  // Plan 22 : un premier envoi exige le contrat d'entreprise et la garantie validés pour la version courante.
  const refusContrat = await (await import("@/lib/contrat/service")).refusEnvoi(quote.id, quote.status);
  if (refusContrat) return { ok: false, error: refusContrat, emailSent: false, smsSent: false };

  // Mêmes destinataires que l'aperçu (page /devis/[id]/courriel, connecteur devis.apercuEnvoi).
  const { destNom, prenom, email, phone } = destinatairesEnvoi(quote);
  // Convention Exemple : JAMAIS de montant dans le courriel ni le texto —
  // « tous les détails (étapes, prix et taxes) sont dans la soumission ».

  if (viaEmail && !email && viaSms && !phone) {
    return { ok: false, error: "Aucun courriel ni téléphone au dossier.", emailSent: false, smsSent: false };
  }

  let emailSent = false;
  let smsSent = false;
  const erreurs: string[] = [];
  if (viaEmail && !email) erreurs.push("aucun courriel au dossier (le PDF est passé par le lien texto)");
  if (viaSms && !phone) erreurs.push("aucun téléphone au dossier");

  // ── Courriel : LIEN de consultation + signature (pas de PDF joint) ─────────
  if (viaEmail && email) {
    try {
      const lienSign = publicSignUrl(quoteId);
      const { sujet, html } = courrielSoumission(await getIdentite(), { numero: quote.numero, destNom, lien: lienSign });
      await sendEmail({ to: email, subject: sujet, html, envoi: { categorie: "CLIENT_TRANSACTION", leadId: quote.leadId ?? null, source: "envoi de la soumission" } });
      emailSent = true;
      if (quote.leadId) {
        await (await prismaOrg()).db.leadMessage.create({
          data: {
            organizationId: await getOrgId(),
            leadId: quote.leadId,
            channel: "EMAIL",
            direction: "OUTBOUND",
            body: `[Courriel] Soumission ${quote.numero} envoyée (lien de consultation + signature)`,
            aiGenerated: false,
          },
        });
      }
    } catch (e) {
      erreurs.push(`courriel : ${(e as Error).message.slice(0, 120)}`);
    }
  }

  // ── Texto (avec lien public : consultation + signature en ligne) ───────────
  if (viaSms && phone) {
    const lien = publicSignUrl(quoteId);
    const smsBody = textoSoumission(await getIdentite(), { prenom, numero: quote.numero, lien, aussiParCourriel: emailSent ? email : null });
    const envoiTexto = { categorie: "CLIENT_TRANSACTION", leadId: quote.leadId ?? null, source: "envoi de la soumission" } as const;
    try {
      if (quote.lead) {
        await sendSms({ id: quote.lead.id, chatGuid: quote.lead.chatGuid, phone: quote.lead.phone ?? phone }, smsBody, envoiTexto);
      } else {
        await startChat(phone, smsBody, envoiTexto);
      }
      smsSent = true;
      if (quote.leadId) {
        await (await prismaOrg()).db.leadMessage.create({
          data: { organizationId: await getOrgId(), leadId: quote.leadId, channel: "SMS", direction: "OUTBOUND", body: smsBody, aiGenerated: false },
        });
      }
    } catch (e) {
      erreurs.push(`texto : ${(e as Error).message.slice(0, 120)}`);
    }
  }

  if (!emailSent && !smsSent) {
    return {
      ok: false,
      error: erreurs.length ? `Échec d'envoi — ${erreurs.join(" · ")}` : "Aucun canal disponible (courriel/téléphone manquants).",
      emailSent,
      smsSent,
    };
  }

  // ── Statut + suivis automatiques ────────────────────────────────────────────
  if (quote.status === "BROUILLON") {
    await (await prismaOrg()).db.quote.update({ where: { id: quoteId }, data: { status: "ENVOYE" } });
  }
  // L4-01 : date du PREMIER envoi (un renvoi ne la change pas ; Soumission.envoyeeAt = dernier envoi).
  await noterPremierEnvoi(quoteId);
  // Partie chez le client : l'estimation d'origine ne se modifie plus (nouvelle version pour changer).
  const { verrouillerEstimationsDuDevis } = await import("@/lib/estimate/verrou");
  await verrouillerEstimationsDuDevis(quoteId);
  await marquerSoumissionEnvoyee(quoteId);
  // Rabais de signature rapide : le décompte part à l'envoi (termes figés ; un renvoi ne le repart pas).
  await (await import("@/lib/devis-rabais")).demarrerRabaisALEnvoi(quoteId);

  await recordAudit({
    entityType: "QUOTE",
    entityId: quoteId,
    action: "UPDATE",
    user,
    summary: `Soumission envoyée au client (${[emailSent && "courriel", smsSent && "texto"].filter(Boolean).join(" + ")})`,
  });

  revalidatePath(`/devis/${quoteId}`);
  revalidatePath("/devis");
  if (quote.leadId) revalidatePath(`/leads/${quote.leadId}`);

  return {
    ok: true,
    error: erreurs.length ? `Envoyé partiellement — ${erreurs.join(" · ")}` : undefined,
    emailSent,
    smsSent,
  };
}
