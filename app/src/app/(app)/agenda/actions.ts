"use server";
import { exigerFonctionActive } from "@/lib/acces/droits";

import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { prisma } from "@/lib/prisma";
import { membreDe } from "@/lib/organisation/membres";
import { action } from "@/server/action";
import { quandRdv } from "@/lib/leads/journal-rdv";
import { plageEnConflit } from "@/lib/availability";

interface Res { ok: boolean; error?: string; id?: string; avertissements?: string[] }

// L2A-23 : actions dans le cadre action() (rôle vérifié, erreurs traduites, trace au journal des actions).
export const addAvailabilityRule = action({ nom: "agenda.addAvailabilityRule", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, jourSemaine: number, heureDebut: string, heureFin: string, typeRdv: string = "tous", userId: string = ""): Promise<Res> => {
  await exigerFonctionActive("crm"); // module 13 R6 (fonction incluse, côté serveur)
  if (!/^\d{2}:\d{2}$/.test(heureDebut) || !/^\d{2}:\d{2}$/.test(heureFin)) return { ok: false, error: "Heures invalides (HH:MM)." };
  if (heureFin <= heureDebut) return { ok: false, error: "L'heure de fin doit suivre l'heure de début." };
  if (!["tous", "visite", "appel"].includes(typeRdv)) return { ok: false, error: "Type invalide." };
  if (!Number.isInteger(jourSemaine) || jourSemaine < 0 || jourSemaine > 6) return { ok: false, error: "Jour invalide." };
  // Plan 27 : horaire propre à une personne de l'équipe (vide = horaire de l'entreprise).
  if (userId && !(await prisma.user.findFirst({ where: { id: userId, ...membreDe(await getOrgId()) }, select: { id: true } }))) return { ok: false, error: "Personne introuvable dans l'équipe." };
  // L2A-18 : une plage qui chevauche une autre du même jour, même personne et même type proposait deux fois les mêmes heures.
  const memeJour = await (await prismaOrg()).db.availabilityRule.findMany({ where: { jourSemaine, userId: userId || null }, select: { jourSemaine: true, heureDebut: true, heureFin: true, typeRdv: true, userId: true } });
  const conflit = plageEnConflit({ jourSemaine, heureDebut, heureFin, typeRdv, userId: userId || null }, memeJour);
  if (conflit) return { ok: false, error: `Cette plage chevauche celle de ${conflit.heureDebut} à ${conflit.heureFin} (même jour, même type${userId ? ", même personne" : ""}). Modifie ou supprime l'autre plage d'abord.` };
  const r = await (await prismaOrg()).db.availabilityRule.create({ data: { organizationId: await getOrgId(), jourSemaine, heureDebut, heureFin, typeRdv, userId: userId || null } });
  revalidatePath("/agenda");
  revalidatePath("/planification");
  revalidatePath("/reglages/disponibilites");
  return { ok: true, id: r.id };
});

export const deleteAvailabilityRule = action({ nom: "agenda.deleteAvailabilityRule", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<Res> => {
  await exigerFonctionActive("crm"); // module 13 R6 (fonction incluse, côté serveur)
  await (await prismaOrg()).db.availabilityRule.delete({ where: { id } });
  revalidatePath("/agenda");
  revalidatePath("/planification");
  revalidatePath("/reglages/disponibilites");
  return { ok: true };
});

/**
 * RDV d'un lead créé depuis le calendrier (ou par Claude). L2A-13 : par la fonction commune (lib/leads/rdv.ts) — vrai
 * rendez-vous, lead dans « RDV booké » (s'il n'est pas déjà plus avancé), date sur la fiche, événement Google, rappels
 * aux délais du type ; un lead qui a déjà un RDV à venir est refusé (le déplacer plutôt). Type par défaut : visite,
 * comme avant (question Q1 de l'admin non tranchée).
 */
export const createAppointmentForLead = action({ nom: "agenda.createAppointmentForLead", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (user, leadId: string, dateHeure: string, dureeMin: number = 0, adresse: string | null = null, type: string = "visite"): Promise<Res> => {
  await exigerFonctionActive("crm"); // module 13 R6 (fonction incluse, côté serveur)
  const when = new Date(dateHeure);
  if (isNaN(when.getTime())) return { ok: false, error: "Date invalide." };
  const { prendreRdv } = await import("@/lib/leads/rdv");
  const typeRdv = type === "appel" ? "appel" : "visite";
  const r = await prendreRdv({
    leadId,
    quand: when,
    type: typeRdv,
    dureeMin: dureeMin > 0 ? dureeMin : undefined,
    adresse: adresse?.trim() || null,
    source: "calendrier",
    acteur: { user },
    creneau: "avertir",
    siDejaUnRdv: "refuser",
  });
  if (!r.ok) return { ok: false, error: r.code === "DEJA_UN_RDV" ? `${r.error} Déplace-le plutôt (glisser dans le calendrier ou fiche du lead).` : r.error };
  // Tâche « RDV confirmé » : heure de Québec (avant : heure UTC du serveur).
  await (await prismaOrg()).db.todo.create({
    data: { organizationId: await getOrgId(), titre: `📅 RDV confirmé`, description: `${typeRdv === "appel" ? "Appel" : "Visite"} le ${quandRdv(when)}${adresse ? ` — ${adresse}` : ""}`, priorite: "NORMALE", statut: "A_FAIRE", leadId },
  });
  revalidatePath("/agenda");
  revalidatePath("/planification");
  revalidatePath("/conversations");
  return { ok: true, id: r.appointmentId, ...(r.avertissements.length ? { avertissements: r.avertissements } : {}) };
});
