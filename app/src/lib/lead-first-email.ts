/**
 * Copie courriel du premier texto d'Jean à un nouveau lead.
 * Best-effort : ne fait jamais échouer le flux d'origine (Gmail non connecté,
 * adresse invalide…) — on journalise et on continue.
 */
import { journal } from "@/lib/journal";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { sendEmail } from "@/lib/gmail";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { signatureCourriel } from "@/lib/organisation/voix";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Sujet et corps du courriel : Exemple → signé « — Jean » puis l'entreprise (inchangé) ; autre organisation → prénom de
 * son représentant, sinon l'entreprise seule (jamais « Jean »).
 */
export function courrielPremierContact(identite: Pick<Identite, "nom" | "representant" | "marque">, message: string): { subject: string; html: string; text: string } {
  const { prenom, entreprise } = signatureCourriel(identite);
  const bas = prenom ? [`— ${prenom}`, entreprise] : [`— ${entreprise}`];
  return {
    subject: `Votre projet — ${identite.nom}`,
    html: `<p>${escapeHtml(message).replace(/\n/g, "<br/>")}</p><p>${bas.map(escapeHtml).join("<br/>")}</p>`,
    text: `${message}\n\n${bas.join("\n")}`,
  };
}

/**
 * Envoie au lead le même message que le premier texto, par courriel, et le
 * journalise dans LeadMessage (channel EMAIL). Retourne true si envoyé.
 */
export async function envoyerPremierCourriel(
  leadId: string,
  courriel: string,
  message: string,
): Promise<boolean> {
  const to = courriel.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return false;

  try {
    const identite = await getIdentite();
    await sendEmail({ to, ...courrielPremierContact(identite, message), envoi: { categorie: "CLIENT_RELATION", automatique: true, leadId, source: "premier courriel au lead" } });
    await (await prismaOrg()).db.leadMessage.create({
      data: { organizationId: await getOrgId(), leadId, channel: "EMAIL", direction: "OUTBOUND", body: message, aiGenerated: false },
    });
    return true;
  } catch (e) {
    journal.error(`[lead-first-email] échec courriel pour lead ${leadId}:`, (e as Error).message);
    return false;
  }
}
