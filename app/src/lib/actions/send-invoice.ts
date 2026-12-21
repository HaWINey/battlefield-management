"use server";

import { getIdentite } from "@/lib/organisation/parametres";
import { accentDocuments } from "@/lib/marque/marque";
import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { sendEmail } from "@/lib/gmail";
import { startChat } from "@/lib/sms";
import { publicInvoiceUrl } from "@/lib/public-link";

export interface SendInvoiceResult {
  ok: boolean;
  error?: string;
  emailSent: boolean;
  smsSent: boolean;
}

/**
 * Envoie la facture au client : courriel + texto avec le lien public du PDF.
 * Convention : JAMAIS de montant dans le courriel ni le texto — tous les
 * détails (montants et taxes) sont dans le PDF accessible par le lien signé.
 */
// L2B-27 : rôles des finances (ADMIN, OFFICE, COMPTABLE), comme « Envoyer et comptabiliser » qui l'appelle.
export const sendInvoiceToClient = action({ nom: "send-invoice.sendInvoiceToClient", roles: "finance" }, () => async (user, invoiceId: string, opts: { viaEmail?: boolean; viaSms?: boolean } = { viaEmail: true, viaSms: true }): Promise<SendInvoiceResult> => {
  const viaEmail = opts.viaEmail !== false;
  const viaSms = opts.viaSms !== false;

  const invoice = await prismaPourOrg(prisma, await getOrgId()).invoice.findUnique({
    where: { id: invoiceId },
    include: { client: true },
  });
  if (!invoice) return { ok: false, error: "Facture introuvable.", emailSent: false, smsSent: false };
  if (invoice.statut === "BROUILLON")
    return { ok: false, error: "Comptabilisez la facture avant de l'envoyer.", emailSent: false, smsSent: false };
  if (invoice.statut === "ANNULEE")
    return { ok: false, error: "Cette facture est annulée.", emailSent: false, smsSent: false };

  const destNom = invoice.client.name;
  const prenom = destNom.split(" ")[0];
  const { nom: entreprise, marque } = await getIdentite();
  // Bouton à la couleur de la marque (Exemple : #db2777, inchangé).
  const couleurBouton = accentDocuments(marque);
  const email = invoice.client.email;
  const phone = invoice.client.phone;
  const lien = publicInvoiceUrl(invoiceId);

  let emailSent = false;
  let smsSent = false;
  const erreurs: string[] = [];
  if (viaEmail && !email) erreurs.push("aucun courriel au dossier");
  if (viaSms && !phone) erreurs.push("aucun téléphone au dossier");

  // ── Courriel : LIEN vers le PDF (aucun montant dans le corps) ─────────────
  if (viaEmail && email) {
    try {
      const html =
        `<p>Bonjour ${destNom},</p>` +
        `<p>Votre facture <strong>${invoice.numero}</strong> de <strong>${entreprise}</strong> est prête. Tous les détails (montants et taxes) s'y trouvent — vous pouvez la consulter et la télécharger ici :</p>` +
        `<p><a href="${lien}" style="display:inline-block;background:${couleurBouton};color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">Consulter ma facture</a></p>` +
        `<p style="font-size:12px;color:#6b7280">Ou copiez ce lien : ${lien}</p>` +
        (invoice.dateEcheance
          ? `<p>Date d'échéance : <strong>${new Date(invoice.dateEcheance).toLocaleDateString("fr-CA")}</strong></p>`
          : "") +
        `<p>Si vous avez des questions, répondez simplement à ce courriel — ça nous fera plaisir d'en discuter.</p>` +
        `<p>Merci de votre confiance,<br/>L'équipe ${entreprise}</p>`;
      await sendEmail({
        to: email,
        subject: `Votre facture ${invoice.numero} — ${entreprise}`,
        html,
        envoi: { categorie: "CLIENT_TRANSACTION", gabarit: "facture", source: "facture" },
      });
      emailSent = true;
    } catch (e) {
      erreurs.push(`courriel : ${(e as Error).message.slice(0, 120)}`);
    }
  }

  // ── Texto (lien public vers le PDF, aucun montant) ────────────────────────
  if (viaSms && phone) {
    const smsBody =
      `Bonjour ${prenom}! Votre facture ${invoice.numero} de ${entreprise} est prête.` +
      ` Vous pouvez la consulter ici : ${lien}` +
      (emailSent ? ` (aussi envoyée par courriel à ${email})` : "") +
      ` — Si vous avez des questions, répondez simplement à ce message. 😊`;
    try {
      await startChat(phone, smsBody, { categorie: "CLIENT_TRANSACTION", source: "facture (lien)" });
      smsSent = true;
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

  await recordAudit({
    entityType: "INVOICE",
    entityId: invoiceId,
    action: "UPDATE",
    user,
    summary: `Facture ${invoice.numero} envoyée au client (${[emailSent && "courriel", smsSent && "texto"].filter(Boolean).join(" + ")})`,
  });

  revalidatePath(`/comptabilite/factures/${invoiceId}`);

  return {
    ok: true,
    error: erreurs.length ? `Envoyé partiellement — ${erreurs.join(" · ")}` : undefined,
    emailSent,
    smsSent,
  };
});

/**
 * Envoie au client le REÇU d'un encaissement par courriel (montant reçu, facture, solde restant — gabarit transactionnel
 * `recu_paiement`, le seul avec la facture et la confirmation de signature à pouvoir contenir des montants). Jamais de texto.
 */
export const envoyerRecuPaiement = action({ nom: "send-invoice.envoyerRecuPaiement", roles: "finance" }, () => async (user, paymentId: string): Promise<{ ok: boolean; error?: string; a?: string }> => {
  const { envoyerRecu } = await import("@/lib/accounting/recu-paiement");
  let r: Awaited<ReturnType<typeof envoyerRecu>>;
  try {
    r = await envoyerRecu(String(paymentId));
  } catch (e) {
    return { ok: false, error: `Échec d'envoi — ${(e as Error).message.slice(0, 160)}` };
  }
  if (!r.ok) return r;
  await recordAudit({ entityType: "INVOICE", entityId: r.invoiceId, action: "UPDATE", user, summary: `Reçu de paiement ${r.numero} envoyé à ${r.a}` });
  revalidatePath(`/comptabilite/factures/${r.invoiceId}`);
  return { ok: true, a: r.a };
});
