/**
 * « RDV booké » exige un vrai rendez-vous à l'horaire (2026-11-25).
 *
 * Avant : glisser une carte dans « RDV booké » changeait seulement la colonne. Julie Essai (RDV pris au
 * téléphone le 19 nov. pour le 24 nov. 18 h 30) n'a jamais été à l'horaire : personne ne s'est présenté.
 * Maintenant, passer un lead à « RDV booké » demande la date et l'heure, sauf s'il a déjà un RDV à venir
 * (date sur la fiche ou rendez-vous confirmé).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { instantQuebec } from "@/lib/fuseau-quebec";

/** Détails du RDV donnés en même temps que le passage à « RDV booké ». */
export interface RdvAuPassage {
  /** Début du RDV (ISO). */
  quand: string;
  type?: string | null;
  endroit?: string | null;
  envoyerConfirmation?: boolean;
}

export const MESSAGE_RDV_REQUIS =
  "Entre la date et l'heure du rendez-vous : un lead « RDV booké » doit être à l'horaire.";

/** Vrai si la date est un début de RDV utilisable (valide et pas déjà passée de plus de 12 h). */
export function dateRdvValide(quand: string | null | undefined, maintenant = new Date()): boolean {
  if (!quand) return false;
  const d = new Date(quand);
  return !Number.isNaN(d.getTime()) && d.getTime() > maintenant.getTime() - 12 * 3600_000;
}

/** Vrai si la fiche porte une date de RDV à venir. Fonction pure (testée). */
export function dateFicheAVenir(rdvAt: Date | null | undefined, maintenant = new Date()): boolean {
  return !!rdvAt && rdvAt.getTime() >= maintenant.getTime();
}

/** Le lead a-t-il déjà un rendez-vous à venir (date de la fiche ou rendez-vous confirmé) ? */
export async function aUnRdvAVenir(leadId: string, maintenant = new Date()): Promise<boolean> {
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { rdvAt: true } });
  if (dateFicheAVenir(lead?.rdvAt, maintenant)) return true;
  const appt = await db.appointment.findFirst({
    where: { leadId, statut: "CONFIRME", dateHeure: { gte: maintenant } },
    select: { id: true },
  });
  return !!appt;
}

/**
 * Date et heure venues du connecteur Claude : « 2026-11-24T14:00 » (sans fuseau) = heure de Québec, comme l'annonce
 * le schéma. Le conteneur est en UTC : sans ça, 14 h devenait 9 h. Une date avec fuseau (Z, +hh:mm) passe telle quelle.
 */
export function lireDateHeureQuebec(texte: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(texte.trim());
  if (!m) return texte;
  return instantQuebec(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])).toISOString();
}
