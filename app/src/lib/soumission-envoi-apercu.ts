/**
 * Destinataires et aperçu de l'envoi d'une soumission au client (courriel + texto) — RIEN n'est envoyé ici.
 * Mêmes destinataires et même texte que l'envoi réel (lib/send-quote-core.ts) : `destinatairesEnvoi` est partagé.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { getIdentite } from "@/lib/organisation/parametres";
import { publicSignUrl } from "@/lib/public-link";
import { courrielSoumission, textoSoumission } from "@/lib/soumission-courriel";

type Contact = { nom?: string | null; email?: string | null; telephone?: string | null };
export interface DevisPourEnvoi {
  client?: { name: string | null; email?: string | null; phone?: string | null } | null;
  lead?: { title: string | null; phone?: string | null; contacts?: Contact[] } | null;
}

/** Qui reçoit la soumission : client d'abord, sinon le 1er contact du lead (règle de l'envoi réel). */
export function destinatairesEnvoi(q: DevisPourEnvoi): { destNom: string; prenom: string; email: string | null; phone: string | null } {
  const contact = q.lead?.contacts?.[0];
  const destNom = q.client?.name ?? contact?.nom ?? q.lead?.title ?? "client";
  return {
    destNom,
    prenom: destNom.split(" ")[0],
    email: q.client?.email ?? contact?.email ?? null,
    phone: q.lead?.phone ?? contact?.telephone ?? q.client?.phone ?? null,
  };
}

/** Texte lisible d'un courriel HTML simple (paragraphes, sauts de ligne, liens gardés en clair). */
export function texteDuCourriel(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Aperçu du courriel et du texto que le client recevrait avec `send_quote` (mêmes options viaEmail / viaSms). */
export async function apercuEnvoiSoumission(quoteId: string, opts: { viaEmail?: boolean; viaSms?: boolean; html?: boolean } = {}) {
  const { db } = await prismaOrg();
  const q = await db.quote.findFirst({
    where: { OR: [{ id: quoteId }, { numero: quoteId }] },
    include: { client: true, lead: { include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } } },
  });
  if (!q) return { ok: false as const, error: "Soumission introuvable." };
  const d = destinatairesEnvoi(q);
  const identite = await getIdentite();
  const lien = publicSignUrl(q.id);
  const viaEmail = opts.viaEmail !== false;
  const twilio = !!(await integrationDe(await getOrgId(), "twilio"));
  const viaSms = opts.viaSms !== false && twilio;
  const courrielPart = viaEmail && !!d.email;
  const { sujet, html } = courrielSoumission(identite, { numero: q.numero, destNom: d.destNom, lien });
  const remarques: string[] = [];
  if (q.signedAt) remarques.push("Soumission déjà signée : un envoi n'a plus de raison d'être.");
  else if (q.status !== "BROUILLON") remarques.push(`Statut ${q.status} : un envoi serait un RENVOI (le décompte du rabais ne repart pas).`);
  if (opts.viaSms !== false && !twilio) remarques.push("Textos non configurés pour l'entreprise : seul le courriel partirait.");
  return {
    ok: true as const,
    quoteId: q.id,
    numero: q.numero,
    statut: q.status,
    lienSignature: lien,
    courriel: courrielPart
      ? { a: d.email, sujet, texte: texteDuCourriel(html), ...(opts.html ? { html } : {}) }
      : { partirait: false, raison: viaEmail ? "aucun courriel au dossier" : "viaEmail: false" },
    texto:
      viaSms && d.phone
        ? { a: d.phone, corps: textoSoumission(identite, { prenom: d.prenom, numero: q.numero, lien, aussiParCourriel: courrielPart ? d.email : null }) }
        : { partirait: false, raison: !viaSms ? (twilio ? "viaSms: false" : "textos non configurés") : "aucun téléphone au dossier" },
    remarques,
    note: "Aperçu seulement : rien n'est envoyé. Envoyer : send_quote (approbation de l'admin).",
  };
}
