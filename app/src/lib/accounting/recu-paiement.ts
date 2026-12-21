/**
 * Reçu de paiement envoyé au client par courriel (gabarit transactionnel `recu_paiement` : SEUL courriel, avec la
 * confirmation de signature et la facture, qui peut contenir des montants — lib/courriel/transactionnels.ts ; jamais de
 * texto). Montant reçu, date, facture réglée, total payé et solde restant, avec le lien du PDF de la facture.
 * Envoi à la demande (bouton de la facture, connecteur par approbation) : rien ne part tout seul.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { publicInvoiceUrl } from "@/lib/public-link";

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const argent = (n: number) => new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Total payé et solde d'une facture après ses encaissements. PUR. */
export function soldeApresPaiements(total: number, paiements: number[]): { paye: number; solde: number; reglee: boolean } {
  const paye = r2(paiements.reduce((s, m) => s + m, 0));
  const solde = r2(total - paye);
  return { paye, solde: Math.abs(solde) < 0.005 ? 0 : solde, reglee: solde < 0.005 };
}

/** Corps du reçu. PUR. */
export function htmlRecu(r: { prenom: string; entreprise: string; signature: string; numeroPaiement: string; numeroFacture: string; date: Date; montant: number; total: number; paye: number; solde: number; lienFacture: string; projet: string | null }): { sujet: string; html: string } {
  const date = r.date.toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Toronto" });
  const ligne = (a: string, b: string, gras = false) => `<tr><td style="padding:6px 0;color:#6b7280">${a}</td><td style="padding:6px 0;text-align:right;${gras ? "font-weight:600" : ""}">${b}</td></tr>`;
  return {
    sujet: `Reçu de paiement ${r.numeroPaiement} — ${r.entreprise}`,
    html:
      `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:620px">` +
      `<p>Bonjour ${echapper(r.prenom)},</p>` +
      `<p>Nous avons bien reçu votre paiement${r.projet ? ` pour ${echapper(r.projet)}` : ""}. Merci !</p>` +
      `<table style="width:100%;max-width:420px;border-collapse:collapse;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;margin:12px 0">` +
      ligne("Montant reçu", argent(r.montant), true) +
      ligne("Date", echapper(date)) +
      ligne("Facture", echapper(r.numeroFacture)) +
      ligne("Total de la facture", argent(r.total)) +
      ligne("Total payé à ce jour", argent(r.paye)) +
      ligne("Solde restant", r.solde > 0 ? argent(r.solde) : "Aucun : facture réglée", true) +
      `</table>` +
      `<p><a href="${echapper(r.lienFacture)}">Voir ma facture</a></p>` +
      `<p>Gardez ce courriel comme preuve de paiement (reçu ${echapper(r.numeroPaiement)}).</p>` +
      `<p>${echapper(r.signature)}<br/><span style="font-size:12px;color:#6b7280">${echapper(r.entreprise)}</span></p></div>`,
  };
}

/** Prépare le reçu d'un encaissement (sans l'envoyer). */
export async function courrielRecu(paymentId: string): Promise<{ ok: true; a: string | null; sujet: string; html: string; invoiceId: string; numero: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const p = await db.payment.findUnique({
    where: { id: paymentId },
    select: { numero: true, sens: true, montant: true, date: true, invoice: { select: { id: true, numero: true, total: true, statut: true, client: { select: { name: true, email: true } }, project: { select: { name: true } }, payments: { select: { montant: true } } } } },
  });
  if (!p || p.sens !== "RECU" || !p.invoice) return { ok: false, error: "Encaissement introuvable." };
  if (Number(p.montant) <= 0) return { ok: false, error: "Un remboursement n'a pas de reçu de paiement." };
  if (p.invoice.statut === "ANNULEE") return { ok: false, error: "Cette facture est annulée." };
  const identite = await getIdentite();
  const { paye, solde } = soldeApresPaiements(Number(p.invoice.total), p.invoice.payments.map((x) => Number(x.montant)));
  const { sujet, html } = htmlRecu({
    prenom: p.invoice.client.name.trim().split(/\s+/)[0] || p.invoice.client.name,
    entreprise: identite.nom,
    signature: identite.signature,
    numeroPaiement: p.numero,
    numeroFacture: p.invoice.numero,
    date: p.date,
    montant: Number(p.montant),
    total: Number(p.invoice.total),
    paye,
    solde,
    lienFacture: publicInvoiceUrl(p.invoice.id),
    projet: p.invoice.project?.name ?? null,
  });
  return { ok: true, a: p.invoice.client.email, sujet, html, invoiceId: p.invoice.id, numero: p.numero };
}

/** ENVOI du reçu au client (courriel seulement). */
export async function envoyerRecu(paymentId: string): Promise<{ ok: true; a: string; invoiceId: string; numero: string } | { ok: false; error: string }> {
  const c = await courrielRecu(paymentId);
  if (!c.ok) return c;
  if (!c.a) return { ok: false, error: "Le client n'a pas d'adresse courriel : ajoute-la à sa fiche." };
  const { peutContenirMontants } = await import("@/lib/courriel/transactionnels");
  if (!peutContenirMontants("recu_paiement")) return { ok: false, error: "Gabarit non permis." };
  const { sendEmail } = await import("@/lib/gmail");
  await sendEmail({ to: c.a, subject: c.sujet, html: c.html, envoi: { categorie: "CLIENT_TRANSACTION", gabarit: "recu_paiement", source: "reçu de paiement" } });
  const { db } = await prismaOrg();
  await db.payment.update({ where: { id: paymentId }, data: { recuEnvoyeLe: new Date() } });
  return { ok: true, a: c.a, invoiceId: c.invoiceId, numero: c.numero };
}
