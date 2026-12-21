import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { EQUIPE } from "@/lib/equipe";
import { membreDe } from "@/lib/organisation/membres";

/**
 * Réglages rapides communs aux fiches client, lead et projet (docs/plan/17).
 * « Prochain suivi » = UNE tâche ouverte « 📞 Suivi … » liée à la fiche : on la crée, on la déplace,
 * ou on la marque faite — jamais deux tâches de suivi ouvertes pour la même fiche.
 */

export type Cible = { clientId: string } | { leadId: string } | { projectId: string };

export const TITRES_SUIVI = { client: "📞 Suivi client", lead: "📞 Suivi lead", projet: "📞 Suivi projet" } as const;
const titreDe = (c: Cible) => ("clientId" in c ? TITRES_SUIVI.client : "leadId" in c ? TITRES_SUIVI.lead : TITRES_SUIVI.projet);

/** Compte actif de l'équipe de l'organisation (sinon null). */
export async function membreActif(userId: string): Promise<{ id: string; name: string } | null> {
  return prisma.user.findFirst({
    where: { id: userId, active: true, ...EQUIPE, ...membreDe(await getOrgId()) },
    select: { id: true, name: true },
  });
}

/** Retrouve un membre de l'équipe par son nom (début du prénom suffit) ou son courriel — pour le connecteur MCP. */
export async function membreParNom(texte: string): Promise<{ id: string; name: string } | null | "ambigu"> {
  const t = texte.trim();
  if (!t) return null;
  const membres = await prisma.user.findMany({
    where: { active: true, ...EQUIPE, ...membreDe(await getOrgId()) },
    select: { id: true, name: true, email: true },
  });
  const bas = t.toLowerCase();
  const exact = membres.filter((m) => m.name.toLowerCase() === bas || m.email.toLowerCase() === bas);
  if (exact.length === 1) return { id: exact[0]!.id, name: exact[0]!.name };
  const debut = membres.filter((m) => m.name.toLowerCase().startsWith(bas));
  if (debut.length === 1) return { id: debut[0]!.id, name: debut[0]!.name };
  return debut.length > 1 ? "ambigu" : null;
}

/** Tâche de suivi ouverte de la fiche (ou null). */
export async function suiviOuvert(cible: Cible): Promise<{ id: string; echeance: Date | null; description: string | null } | null> {
  return (await prismaOrg()).db.todo.findFirst({
    where: { ...cible, titre: titreDe(cible), statut: { not: "FAIT" } },
    select: { id: true, echeance: true, description: true },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Fixe (date) ou retire (null) le prochain suivi d'une fiche.
 * `pour` = responsable de la fiche (sinon la personne qui fixe le suivi).
 */
export async function fixerSuiviTache(opts: {
  cible: Cible;
  date: Date | null;
  description: string;
  /** Responsable de la tâche (null = personne, ex. connecteur sans utilisateur). */
  pour: string | null;
  createdById: string | null;
}): Promise<void> {
  const { db } = await prismaOrg();
  const orgId = await getOrgId();
  const ouverte = await suiviOuvert(opts.cible);
  if (!opts.date) {
    if (ouverte) await db.todo.update({ where: { id: ouverte.id }, data: { statut: "FAIT" } });
    return;
  }
  if (ouverte) {
    await db.todo.update({ where: { id: ouverte.id }, data: { echeance: opts.date, description: opts.description } });
    return;
  }
  const data = {
    organizationId: orgId,
    titre: titreDe(opts.cible),
    description: opts.description,
    echeance: opts.date,
    priorite: "NORMALE" as const,
    statut: "A_FAIRE" as const,
    ...(opts.pour ? { assignedToId: opts.pour, assignations: { create: [{ organizationId: orgId, userId: opts.pour }] } } : {}),
    createdById: opts.createdById,
  };
  // Lead : une seule tâche de suivi ouverte (phase 3 des relances) ; client / projet : comme avant.
  if ("leadId" in opts.cible) {
    const { creerTacheSuiviLead } = await import("@/lib/leads/tache-suivi");
    await creerTacheSuiviLead({ ...data, leadId: opts.cible.leadId });
    return;
  }
  await db.todo.create({ data: { ...data, ...opts.cible } });
}

/** La tâche de suivi ouverte suit le nouveau responsable. */
export async function suiviSuitResponsable(cible: Cible, userId: string): Promise<void> {
  const { db } = await prismaOrg();
  const orgId = await getOrgId();
  const ouverte = await suiviOuvert(cible);
  if (!ouverte) return;
  await db.todo.update({
    where: { id: ouverte.id },
    data: { assignedToId: userId, assignations: { deleteMany: {}, create: [{ organizationId: orgId, userId }] } },
  });
}

/** Ligne automatique dans « Notes et appels » de la fiche (type AUTRE). */
export async function noterReglage(cible: Cible, userId: string | null, contenu: string): Promise<void> {
  await (await prismaOrg()).db.activity.create({
    data: { organizationId: await getOrgId(), type: "AUTRE", contenu, userId, ...cible },
  });
}

export const formatJourQuebec = (d: Date) =>
  new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Toronto" }).format(d);
