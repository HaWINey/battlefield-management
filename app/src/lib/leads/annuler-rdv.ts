/**
 * Annulation du rendez-vous d'un lead, au complet : rendez-vous (Appointment) « ANNULE », événement Google Agenda
 * supprimé, date du RDV retirée de la fiche et rappels annulés.
 *
 * Avant le 2026-11-24, seul le formulaire du lead annulait le rendez-vous : retirer la date par la fiche ou le
 * connecteur (updateLeadRdv) laissait le RDV « confirmé » à l'horaire, et l'agent IA des messages privés n'avait
 * aucun outil pour annuler (Solange Essai a annulé sur Messenger, le bot a répondu « je transmets », rien n'a suivi
 * et le rappel est parti le lendemain matin).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { deleteCalendarEvent } from "@/lib/gmail";
import { planifierRappelsLead } from "@/lib/jobs/rappels-rdv";
import { journaliserRdv, type ActeurRdv } from "@/lib/leads/journal-rdv";

export interface RdvAnnule {
  id: string;
  dateHeure: Date;
  type: string;
}

/**
 * Annule TOUS les rendez-vous confirmés du lead (normalement un seul). Retourne ceux qui ont été annulés.
 * `acteur` : qui annule (inscrit dans l'historique du lead et l'audit, lib/leads/journal-rdv.ts) ; `detail` : raison.
 */
export async function annulerRdvLead(leadId: string, acteur: ActeurRdv, detail?: string | null): Promise<RdvAnnule[]> {
  const { db } = await prismaOrg();
  const rdvs = await db.appointment.findMany({
    where: { leadId, statut: "CONFIRME" },
    select: { id: true, dateHeure: true, type: true, googleEventId: true },
  });
  const fiche = await db.lead.findUnique({ where: { id: leadId }, select: { rdvAt: true } });
  if (rdvs.length) {
    await db.appointment.updateMany({ where: { id: { in: rdvs.map((r) => r.id) } }, data: { statut: "ANNULE" } });
  }
  await db.lead.update({ where: { id: leadId }, data: { rdvAt: null, rdvType: null } });
  await planifierRappelsLead(leadId, null);
  for (const r of rdvs) {
    if (!r.googleEventId) continue;
    await deleteCalendarEvent(r.googleEventId).catch((e: Error) => journal.warn("[rdv] Google Agenda : événement non supprimé", e.message));
  }
  const avant = rdvs[0]?.dateHeure ?? fiche?.rdvAt ?? null;
  if (avant) await journaliserRdv({ leadId, quoi: "annule", acteur, avant, detail });
  return rdvs.map(({ id, dateHeure, type }) => ({ id, dateHeure, type }));
}
