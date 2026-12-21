/**
 * L4-01 — Dates des « premières fois » : premier appel et premier contact d'un lead, premier envoi d'une soumission.
 * Écriture CONDITIONNELLE (`… : null` dans le where) : une date déjà posée n'est jamais réécrite (un renvoi de la
 * soumission, un deuxième appel ne la déplacent pas). Organisation active seulement (prismaOrg + organizationId explicite).
 * Au mieux : ne lève jamais (un envoi ou un appel ne doit pas échouer pour une statistique) ; rend vrai si la date a été posée.
 *
 * Branchements prévus : premier envoi = send-quote-core + « Marquer envoyé » (setQuoteStatus) ; premier appel =
 * noterAppelSansReponse et le futur résultat d'appel (L4-02) ; premier contact = envoi au lead (point central de la garde
 * d'envoi ou ses appelants). Rattrapage des anciennes lignes : scripts/rattrapage-premieres-fois.ts.
 */
import type { PrismaClient } from "@prisma/client";

// Imports paresseux : le script de rattrapage importe les fonctions pures de ce module sans charger le client Prisma du CRM.
async function poser(quoi: string, f: (db: PrismaClient, orgId: string) => Promise<{ count: number }>): Promise<boolean> {
  try {
    const { db, orgId } = await (await import("@/lib/organisation/db")).prismaOrg();
    return (await f(db, orgId)).count > 0;
  } catch (e) {
    (await import("@/lib/journal")).journal.warn(`[premieres-fois] ${quoi} non noté`, (e as Error).message);
    return false;
  }
}

/** Premier envoi de la soumission au client (jamais réécrit par un renvoi). */
export function noterPremierEnvoi(quoteId: string, quand: Date = new Date()): Promise<boolean> {
  return poser("premier envoi", (db, orgId) => db.quote.updateMany({ where: { id: quoteId, organizationId: orgId, premierEnvoiLe: null }, data: { premierEnvoiLe: quand } }));
}

/** Premier appel au lead (répondu ou non). */
export function noterPremierAppel(leadId: string, quand: Date = new Date()): Promise<boolean> {
  return poser("premier appel", (db, orgId) => db.lead.updateMany({ where: { id: leadId, organizationId: orgId, premierAppelLe: null }, data: { premierAppelLe: quand } }));
}

/** Premier message sortant au lead, tout canal (Alex comprise). */
export function noterPremierContact(leadId: string, quand: Date = new Date()): Promise<boolean> {
  return poser("premier contact", (db, orgId) => db.lead.updateMany({ where: { id: leadId, organizationId: orgId, premierContactLe: null }, data: { premierContactLe: quand } }));
}

/** La plus ancienne des dates connues (rattrapage) ; null si aucune. Code pur. */
export function premiereDate(dates: (Date | null | undefined)[]): Date | null {
  let min: Date | null = null;
  for (const d of dates) if (d && !Number.isNaN(d.getTime()) && (!min || d < min)) min = d;
  return min;
}

/** L'audit d'un devis prouve-t-il un envoi au client ? (« Soumission envoyée au client … » ou « Statut : … → Envoyé »). */
export function auditEstUnEnvoi(summary: string): boolean {
  return summary.startsWith("Soumission envoyée au client") || /^Statut : .*→ Envoy/.test(summary);
}
