/**
 * Planification des rappels avant un rendez-vous ou un appel (REMINDER_OFFSETS_HOURS, défaut 24 h et 2 h).
 * Un seul jeu de rappels en attente par fiche : chaque appel annule les anciens puis recrée ceux de la nouvelle date.
 *   - lead sans Appointment (formulaire, RDV déplacé dans Planification)  → RAPPEL_RDV        { leadId, prevuA }
 *   - fiche client (Client.rdvAt)                                          → RAPPEL_RDV_CLIENT { clientId, prevuA }
 *   - appel avec un partenaire ou un sous-traitant (appelPrevuAt)          → RAPPEL_APPEL      { referrerId | sousTraitantId, prevuA }
 * `prevuA` = date visée : le handler n'envoie rien si la fiche ne porte plus cette date.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, organisationDuClient, prismaPourOrg } from "@/lib/organisation/contexte";
import { estTypeAppel, heuresParDefaut, momentsDepuisHeures, type TypeRappel } from "./rappels-delais";
import { lireHeuresRappel } from "./rappels-delais-reglage";

export const TYPE_RAPPEL_RDV = "RAPPEL_RDV";
export const TYPE_RAPPEL_RDV_CLIENT = "RAPPEL_RDV_CLIENT";
export const TYPE_RAPPEL_APPEL = "RAPPEL_APPEL";

type Db = Prisma.TransactionClient;

/**
 * Plan 21 : le rappel le plus éloigné encore à venir (24 h par défaut) d'une VISITE de lead porte la vidéo de
 * préparation (`video: true`). Le handler vérifie ensuite que c'est la première rencontre et qu'une vidéo est réglée.
 */
export function videoSiPremier(type: string, rappel: TypeRappel | undefined, rang: number): { video?: true } {
  return type === TYPE_RAPPEL_RDV && rappel === "visite" && rang === 0 ? { video: true } : {};
}

/** Heures avant le rendez-vous où un rappel part (« 24,2 »). */
export function decalagesRappel(spec: string | undefined = process.env.REMINDER_OFFSETS_HOURS): number[] {
  return (spec ?? "24,2")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => n > 0);
}

/** Moments d'envoi encore à venir pour un rendez-vous à `date`. */
export function momentsRappel(date: Date, maintenant = new Date(), spec?: string): { heures: number; runAt: Date }[] {
  return decalagesRappel(spec)
    .map((heures) => ({ heures, runAt: new Date(date.getTime() - heures * 3600_000) }))
    .filter((m) => m.runAt > maintenant);
}

async function remplacer(dbRecu: Db | undefined, type: string, cle: string, id: string, date: Date | null, extra: Record<string, string> = {}, rappel?: TypeRappel): Promise<number> {
  // Organisation : celle du client/tx reçu s'il est enveloppé, sinon l'organisation active (lot 6).
  const orgId = (dbRecu && organisationDuClient(dbRecu)) || (await getOrgId());
  const db = prismaPourOrg((dbRecu ?? prisma) as unknown as PrismaClient, orgId);
  await db.scheduledJob.updateMany({
    where: { type, status: "PENDING", payload: { path: [cle], equals: id } },
    data: { status: "CANCELLED" },
  });
  if (!date) return 0;
  // Délais choisis dans Réglages → Disponibilités (visite / appel) ; appels partenaires et sous-traitants : .env.
  const moments = momentsDepuisHeures(date, rappel ? await lireHeuresRappel(rappel) : heuresParDefaut());
  for (const [i, m] of moments.entries()) {
    await db.scheduledJob.create({
      data: { organizationId: orgId, type, runAt: m.runAt, status: "PENDING", payload: { [cle]: id, ...extra, prevuA: date.toISOString(), step: `${m.heures}h`, ...videoSiPremier(type, rappel, i) } },
    });
  }
  return moments.length;
}

/** Rappels d'un RDV de lead. Avec `appointmentId`, le rappel suit ce rendez-vous ; sinon il suit Lead.rdvAt. */
export async function planifierRappelsLead(leadId: string, date: Date | null, appointmentId?: string | null, db?: Db): Promise<number> {
  let rappel: TypeRappel = "visite";
  if (appointmentId && date) {
    try {
      const orgId = (db && organisationDuClient(db)) || (await getOrgId());
      const appt = await prismaPourOrg((db ?? prisma) as unknown as PrismaClient, orgId).appointment.findUnique({ where: { id: appointmentId }, select: { type: true } });
      if (estTypeAppel(appt?.type)) rappel = "appel";
    } catch {
      /* type inconnu : délais des visites */
    }
  }
  return remplacer(db, TYPE_RAPPEL_RDV, "leadId", leadId, date, appointmentId ? { appointmentId } : {}, rappel);
}

/** Rappels d'un RDV fixé sur une fiche client. */
export function planifierRappelsClient(clientId: string, date: Date | null, db?: Db): Promise<number> {
  return remplacer(db, TYPE_RAPPEL_RDV_CLIENT, "clientId", clientId, date, {}, "visite");
}

/** Rappels d'un appel prévu avec un partenaire (référencement) ou un sous-traitant. */
export function planifierRappelsAppel(cible: { referrerId: string } | { sousTraitantId: string }, date: Date | null, db?: Db): Promise<number> {
  return "referrerId" in cible
    ? remplacer(db, TYPE_RAPPEL_APPEL, "referrerId", cible.referrerId, date)
    : remplacer(db, TYPE_RAPPEL_APPEL, "sousTraitantId", cible.sousTraitantId, date);
}

/** Vrai si la fiche porte encore la date que le rappel visait (sinon : rendez-vous déplacé ou retiré). */
export function dateToujoursPrevue(actuelle: Date | null | undefined, prevuA: string | undefined): boolean {
  if (!actuelle || !prevuA) return false;
  return actuelle.getTime() === new Date(prevuA).getTime();
}

/**
 * Rappels d'un NOUVEAU rendez-vous (Appointment) : crée les jobs aux délais réglés pour son type, sans toucher aux
 * rappels d'un autre rendez-vous du même lead. Le handler suit `appointmentId` (rien si annulé ou déplacé).
 */
export async function creerRappelsRendezVous(leadId: string, appointmentId: string, date: Date, type: TypeRappel, maintenant: Date = new Date(), dbRecu?: Db): Promise<number> {
  // Dans la transaction de prise de RDV (lib/leads/rdv.ts) : `dbRecu` = la transaction, enveloppée pour son organisation.
  const orgId = (dbRecu && organisationDuClient(dbRecu)) || (await getOrgId());
  const db = prismaPourOrg((dbRecu ?? prisma) as unknown as PrismaClient, orgId);
  const moments = momentsDepuisHeures(date, await lireHeuresRappel(type), maintenant);
  for (const [i, m] of moments.entries()) {
    await db.scheduledJob.create({
      data: { organizationId: orgId, type: TYPE_RAPPEL_RDV, runAt: m.runAt, status: "PENDING", payload: { leadId, appointmentId, prevuA: date.toISOString(), step: `${m.heures}h`, ...videoSiPremier(TYPE_RAPPEL_RDV, type, i) } },
    });
  }
  return moments.length;
}
