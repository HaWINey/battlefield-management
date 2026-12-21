/**
 * Notifications chantier au client : la veille (à partir de 16 h), un texto
 * annonce les journées travaillées du lendemain et l'heure d'arrivée de l'équipe.
 * Idempotent par (projet, date) via la clé du ScheduledJob NOTIF_CHANTIER.
 */

import type { Identite } from "@/lib/organisation/identite";
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { partiesQuebec } from "@/lib/fuseau-quebec";

/** Crée les jobs NOTIF_CHANTIER pour demain (appelé par le worker, en soirée). */
export async function generateChantierNotifs(now = new Date()): Promise<number> {
  const { db, orgId } = await prismaOrg();
  // Heure de QUÉBEC (le conteneur est en UTC : « 16 h » partait à 11 h) ; jamais de texto après 20 h.
  const q = partiesQuebec(now);
  if (q.heure < 16 || q.heure >= 20) return 0;

  // Demain au calendrier de Québec ; les dates des tâches sont des jours à minuit UTC.
  const demain = new Date(Date.UTC(q.annee, q.mois - 1, q.jour + 1));
  const finDemain = new Date(demain.getTime() + 86_400_000 - 1);
  const jour = demain.toISOString().slice(0, 10);

  const tasks = await db.scheduleTask.findMany({
    where: {
      dateDebut: { lte: finDemain },
      dateFin: { gte: demain },
      project: { notifClient: true, status: { in: ["PLANIFIE", "EN_COURS"] } },
    },
    include: { project: { include: { client: true } } },
  });

  // Regrouper par projet — un seul texto par client par jour.
  const parProjet = new Map<string, { nomClient: string; phone: string; heure: string; taches: string[]; projectId: string }>();
  for (const t of tasks) {
    const phone = t.project.client.phone;
    if (!phone) continue;
    const cur = parProjet.get(t.projectId) ?? {
      projectId: t.projectId,
      nomClient: t.project.client.name,
      phone,
      heure: t.project.heureArrivee,
      taches: [],
    };
    if (cur.taches.length < 3) cur.taches.push(t.nom);
    parProjet.set(t.projectId, cur);
  }

  let crees = 0;
  for (const notif of parProjet.values()) {
    const key = `${notif.projectId}:${jour}`;
    const deja = await db.scheduledJob.findFirst({
      where: { type: "NOTIF_CHANTIER", payload: { path: ["key"], equals: key } },
      select: { id: true },
    });
    if (deja) continue;
    await db.scheduledJob.create({
      data: {
        organizationId: orgId,
        type: "NOTIF_CHANTIER",
        runAt: now,
        status: "PENDING",
        payload: {
          key,
          projectId: notif.projectId,
          date: jour,
          phone: notif.phone,
          nomClient: notif.nomClient,
          heure: notif.heure,
          taches: notif.taches,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    crees++;
  }
  return crees;
}

/** Compose le texto de la veille. */
export function composeNotifChantier(identite: Pick<Identite, "nom">, payload: {
  nomClient?: string;
  heure?: string;
  taches?: string[];
  date?: string;
}): string {
  const prenom = (payload.nomClient ?? "").split(" ")[0] || "bonjour";
  const heure = payload.heure ?? "07:00";
  const taches = Array.isArray(payload.taches) && payload.taches.length
    ? payload.taches.join(", ")
    : "les travaux prévus";
  const jourTxt = payload.date
    ? new Intl.DateTimeFormat("fr-CA", { weekday: "long", day: "numeric", month: "long" }).format(
        new Date(`${payload.date}T12:00:00`),
      )
    : "demain";
  return (
    `Bonjour ${prenom}, c'est l'équipe de ${identite.nom}. ` +
    `Petit mot pour vous aviser qu'on sera chez vous demain (${jourTxt}) ` +
    `à partir de ${heure.replace(":", " h ")} pour : ${taches}. ` +
    `Si ça ne convient pas, répondez à ce message. Bonne soirée!`
  );
}
