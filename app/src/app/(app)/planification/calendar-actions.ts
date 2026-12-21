"use server";
import { exigerFonctionActive } from "@/lib/acces/droits";

import { revalidatePath } from "next/cache";
import { updateTaskDates } from "@/lib/actions/schedule";
import { prismaOrg } from "@/lib/organisation/db";
import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { deplacerRdv, prendreRdv, typeRdvDe } from "@/lib/leads/rdv";
import { createAppointmentForLead } from "../agenda/actions";
import { planifierRappelsAppel, planifierRappelsClient } from "@/lib/jobs/rappels-rdv";

interface Res {
  ok: boolean;
  error?: string;
  /** Message de confirmation à montrer (tâche de chantier : combien de tâches suivantes ont été décalées). */
  message?: string;
}

import type { CalendarEventKind } from "@/lib/planification/evenements-types";
export type { CalendarEventKind };

const ROLES_BUREAU = ["SUPERADMIN", "ADMIN", "OFFICE"];

/**
 * Déplacement / redimensionnement d'un événement du calendrier (drag & drop).
 * - task : dates de la tâche Gantt, par l'action du Gantt (updateTaskDates : mêmes rôles, accès au projet, journal,
 *   et les tâches qui en dépendent sont décalées comme dans le Gantt, L2A-15)
 * - appointment : RDV, par la fonction commune (lib/leads/rdv.ts, L2A-13) : rappels replanifiés, événement Google qui
 *   garde sa description, son lieu et son titre (avant : effacés, titre « Visite soumission » même pour un appel)
 * - leadRdv : ancien RDV de fiche sans rendez-vous : le vrai rendez-vous est créé à la nouvelle heure (type tiré de la fiche)
 * L2A-23 : dans le cadre action() (rôle vérifié, erreurs traduites). Rôles des projets pour les tâches ; les RDV et les
 * appels restent au bureau (SUPERADMIN, ADMIN, OFFICE), comme avant.
 */
export const moveCalendarEvent = action({ nom: "planification.moveCalendarEvent", roles: rolesPour("projets") }, () => async (user, kind: CalendarEventKind, id: string, startISO: string, endISO: string): Promise<Res> => {
  await exigerFonctionActive("projets"); // module 13 R6 (fonction incluse, côté serveur)
  if (kind === "task") return deplacerTache(id, startISO, endISO);
  if (!ROLES_BUREAU.includes(user.role)) return { ok: false, error: "Seul le bureau peut déplacer un rendez-vous ou un appel." };
  const { db } = await prismaOrg();
  const start = new Date(startISO);
  const end = new Date(endISO);
  // Une plage d'heures (la tâche de chantier, en jours, est traitée plus haut).
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
    return { ok: false, error: "Plage horaire invalide." };
  }

  if (kind === "appointment") {
    const dureeMin = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60000));
    const r = await deplacerRdv(id, start, { dureeMin, source: "calendrier", acteur: { user }, creneau: "avertir" });
    if (!r.ok) return { ok: false, error: r.error };
    revalidatePath("/planification");
    return { ok: true, ...(r.avertissements.length ? { message: `RDV déplacé. ⚠️ ${r.avertissements.join(" ")}` } : {}) };
  } else if (kind === "leadRdv") {
    // RDV saisi sur la fiche sans vrai rendez-vous : il devient un rendez-vous à la nouvelle heure.
    const lead = await db.lead.findUnique({ where: { id }, select: { rdvType: true } });
    if (!lead) return { ok: false, error: "Lead introuvable." };
    const dureeMin = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60000));
    const r = await prendreRdv({
      leadId: id,
      quand: start,
      type: typeRdvDe(lead.rdvType),
      dureeMin,
      source: "calendrier",
      acteur: { user },
      creneau: "avertir",
      siDejaUnRdv: "deplacer",
    });
    if (!r.ok) return { ok: false, error: r.error };
    revalidatePath("/planification");
    return { ok: true, ...(r.avertissements.length ? { message: `RDV déplacé. ⚠️ ${r.avertissements.join(" ")}` } : {}) };
  } else if (kind === "clientRdv") {
    // RDV saisi sur la fiche d'un client : la date suit, rappels recréés.
    await db.client.update({ where: { id }, data: { rdvAt: start } });
    await planifierRappelsClient(id, start);
  } else if (kind === "partnerCall") {
    await (await prismaOrg()).db.referrer.update({ where: { id }, data: { appelPrevuAt: start, rappelContactAt: start } });
    const { planifierSuiviApresAppel } = await import("@/lib/partenaires/entente");
    await planifierSuiviApresAppel(id, start);
    await planifierRappelsAppel({ referrerId: id }, start);
  } else if (kind === "subCall") {
    // Appel sous-traitant (IA de la demande de prix) déplacé dans le calendrier.
    await db.sousTraitant.update({ where: { id }, data: { appelPrevuAt: start, rappelContactAt: start } });
    await planifierRappelsAppel({ sousTraitantId: id }, start);
  } else {
    return { ok: false, error: "Type d'événement inconnu." };
  }

  revalidatePath("/planification");
  return { ok: true };
});

/**
 * Tâche de chantier glissée dans le calendrier (L2A-15) : passe par l'action du Gantt (rôles des projets, accès au
 * projet, journal d'audit, cascade des dépendances). Toujours en jours à minuit UTC (le calendrier envoie
 * « AAAA-MM-JJT00:00:00.000Z », dernier jour inclus). Renvoie le nombre de tâches suivantes décalées.
 */
async function deplacerTache(id: string, startISO: string, endISO: string): Promise<Res> {
  const start = new Date(startISO);
  const end = new Date(endISO);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return { ok: false, error: "Plage horaire invalide." };
  const jour = (d: Date) => `${d.toISOString().slice(0, 10)}T00:00:00.000Z`;
  const { db } = await prismaOrg();
  const tache = await db.scheduleTask.findUnique({ where: { id }, select: { projectId: true } });
  if (!tache) return { ok: false, error: "Tâche introuvable." };
  const dates = async () =>
    new Map((await db.scheduleTask.findMany({ where: { projectId: tache.projectId }, select: { id: true, dateDebut: true, dateFin: true } })).map((t) => [t.id, `${t.dateDebut.getTime()}|${t.dateFin.getTime()}`]));
  const avant = await dates();
  const res = await updateTaskDates(id, jour(start), jour(end));
  if (!res.ok) return { ok: false, error: res.error ?? "Déplacement refusé." };
  const apres = await dates();
  const decalees = [...apres].filter(([tid, v]) => tid !== id && avant.get(tid) !== undefined && avant.get(tid) !== v).length;
  return {
    ok: true,
    message: decalees ? `Tâche déplacée (${decalees} tâche${decalees > 1 ? "s" : ""} suivante${decalees > 1 ? "s" : ""} décalée${decalees > 1 ? "s" : ""})` : "Tâche déplacée",
  };
}

/**
 * Création rapide d'un RDV en cliquant un créneau du calendrier (style Google Calendar). Fonction « crm » (avant :
 * « projets », incohérent avec agenda.createAppointmentForLead). Type : visite par défaut (question Q1 non tranchée).
 */
export const quickCreateRdv = action({ nom: "planification.quickCreateRdv", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, leadId: string, startISO: string, dureeMin: number = 0, adresse: string | null = null, type: string = "visite"): Promise<Res & { avertissements?: string[] }> => {
  await exigerFonctionActive("crm"); // module 13 R6 (fonction incluse, côté serveur)
  if (!leadId) return { ok: false, error: "Choisis un lead." };
  const res = await createAppointmentForLead(leadId, startISO, dureeMin, adresse, type);
  if (res.ok) revalidatePath("/planification");
  return res;
});
