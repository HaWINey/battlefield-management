"use server";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.5 « présence aux RDV », chantier F) — l'estimateur confirme qu'un RDV a eu
 * lieu (« RDV fait » → COMPLETE) ou que le client était absent (NO_SHOW). Sert à tous les RDV du CRM (pas seulement ceux
 * du porte-à-porte) : le nom de l'action est donc dans « agenda. » (fonction de l'agenda, pas du module porte-à-porte).
 *
 * Qui : le bureau (ADMIN, OFFICE) pour tout RDV ; le terrain et les chargés de projet seulement pour un RDV qui leur est
 * assigné (Appointment.assigneeId, sinon le responsable du lead). Un RDV annulé ne se confirme pas ; un RDV pas encore
 * commencé non plus. On peut corriger (fait ↔ absent, ou revenir à « confirmé »).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { planifierRappelsLead } from "@/lib/jobs/rappels-rdv";

export type SuiviRdv = "COMPLETE" | "NO_SHOW" | "CONFIRME";
const SUIVIS: readonly SuiviRdv[] = ["COMPLETE", "NO_SHOW", "CONFIRME"];
const LIBELLE: Record<SuiviRdv, string> = { COMPLETE: "fait", NO_SHOW: "client absent", CONFIRME: "remis à confirmé" };
/** Tolérance : on peut confirmer à partir de 15 minutes avant l'heure prévue. */
const AVANCE_MS = 15 * 60_000;

export const marquerSuiviRdvAction = action({ nom: "agenda.rdvSuivi", roles: ["ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET"] }, () => async (user, appointmentId: string, suivi: SuiviRdv) => {
  if (!SUIVIS.includes(suivi)) return { ok: false, error: "Suivi invalide (COMPLETE, NO_SHOW ou CONFIRME)." };
  const { db } = await prismaOrg();
  const rdv = await db.appointment.findFirst({
    where: { id: appointmentId },
    select: { id: true, statut: true, dateHeure: true, assigneeId: true, leadId: true, lead: { select: { title: true, assignedToId: true, rdvAt: true } } },
  });
  if (!rdv) return { ok: false, error: "Rendez-vous introuvable." };
  const bureau = user.role === "SUPERADMIN" || user.role === "ADMIN" || user.role === "OFFICE";
  const responsable = rdv.assigneeId ?? rdv.lead.assignedToId;
  if (!bureau && responsable !== user.id) return { ok: false, error: "Seule la personne qui va au rendez-vous (ou le bureau) peut le confirmer." };
  if (rdv.statut === "ANNULE") return { ok: false, error: "Ce rendez-vous est annulé." };
  if (suivi !== "CONFIRME" && rdv.dateHeure.getTime() - AVANCE_MS > Date.now()) return { ok: false, error: "Ce rendez-vous n'a pas encore eu lieu." };
  if (rdv.statut === suivi) return { ok: true };
  await db.appointment.updateMany({ where: { id: rdv.id }, data: { statut: suivi } });
  // L2A-19 : client absent → la fiche ne garde plus ce RDV (sinon RDV fantôme au calendrier et lead bloqué en « RDV
  // booké ») et ses rappels sont annulés. Seulement si la date de la fiche est celle de CE rendez-vous (un autre RDV
  // pris entre-temps reste). Retour à « confirmé » (correction) : la date revient sur la fiche si elle est vide.
  const ficheSurCeRdv = rdv.lead.rdvAt?.getTime() === rdv.dateHeure.getTime();
  if (suivi === "NO_SHOW" && ficheSurCeRdv) {
    await db.lead.updateMany({ where: { id: rdv.leadId, rdvAt: rdv.dateHeure }, data: { rdvAt: null } });
    await planifierRappelsLead(rdv.leadId, null);
  } else if (suivi === "CONFIRME" && rdv.statut === "NO_SHOW" && !rdv.lead.rdvAt) {
    await db.lead.updateMany({ where: { id: rdv.leadId, rdvAt: null }, data: { rdvAt: rdv.dateHeure } });
  }
  await recordAudit({ entityType: "LEAD", entityId: rdv.leadId, action: "UPDATE", user, summary: `RDV du ${rdv.dateHeure.toISOString().slice(0, 10)} : ${LIBELLE[suivi]}` });
  revalidatePath("/planification");
  revalidatePath(`/leads/${rdv.leadId}`);
  return { ok: true };
});
