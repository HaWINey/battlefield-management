/**
 * Plan 27 — lecture des événements d'agenda d'équipe sur une période (récurrences dépliées).
 * Base commune : occupations (créneaux, trajets), calendrier de Planification, MCP.
 */
import { prismaOrg } from "@/lib/organisation/db";
import type { Role } from "@prisma/client";
import { occurrences, type Occurrence } from "./recurrence";
import { idOccurrence } from "./types";
import { niveauVisibilite, peutModifier } from "./visibilite";

export interface EvenementAgendaCharge {
  id: string;
  titre: string;
  type: string;
  journeeEntiere: boolean;
  notes: string | null;
  adresse: string | null;
  couleur: string | null;
  visibilite: string;
  bloqueDispos: boolean;
  recFreq: string | null;
  recJours: number[];
  recFin: Date | null;
  debut: Date;
  fin: Date;
  createurId: string | null;
  createurNom: string | null;
  participantIds: string[];
  leadId: string | null;
  clientId: string | null;
  projectId: string | null;
  occurrences: Occurrence[];
}

export async function chargerEvenementsAgenda(debut: Date, fin: Date, opts: { bloquantsSeulement?: boolean; ids?: string[] } = {}): Promise<EvenementAgendaCharge[]> {
  const { db } = await prismaOrg();
  const lignes = await db.evenementAgenda.findMany({
    where: {
      ...(opts.bloquantsSeulement ? { bloqueDispos: true } : {}),
      ...(opts.ids ? { id: { in: opts.ids } } : {}),
      debut: { lt: fin },
      OR: [
        { recFreq: null, fin: { gt: debut } },
        { recFreq: { not: null }, OR: [{ recFin: null }, { recFin: { gte: debut } }] },
      ],
    },
    include: { participants: { select: { userId: true } }, createur: { select: { name: true } } },
    orderBy: { debut: "asc" },
    take: 2000,
  });
  return lignes
    .map((e) => ({
      id: e.id, titre: e.titre, type: e.type, journeeEntiere: e.journeeEntiere, notes: e.notes, adresse: e.adresse, couleur: e.couleur,
      visibilite: e.visibilite, bloqueDispos: e.bloqueDispos, recFreq: e.recFreq, recJours: e.recJours, recFin: e.recFin,
      debut: e.debut, fin: e.fin, createurId: e.createurId, createurNom: e.createur?.name ?? null,
      participantIds: e.participants.map((p) => p.userId), leadId: e.leadId, clientId: e.clientId, projectId: e.projectId,
      occurrences: occurrences(e, debut, fin),
    }))
    .filter((e) => e.occurrences.length > 0);
}

/** Une occurrence telle qu'un utilisateur a le droit de la voir (titre, notes et adresse retirés si « Occupé »). */
export interface OccurrenceVisible {
  /** « id|début de l'occurrence ». */
  rawId: string;
  evenementId: string;
  debut: Date;
  fin: Date;
  occupe: boolean;
  titre: string;
  type: string;
  journeeEntiere: boolean;
  notes: string | null;
  adresse: string | null;
  couleur: string | null;
  visibilite: string | null;
  bloqueDispos: boolean;
  recFreq: string | null;
  recJours: number[];
  recFin: Date | null;
  /** Début et fin de l'événement lui-même (série : la première occurrence). */
  serieDebut: Date | null;
  serieFin: Date | null;
  createurId: string | null;
  createurNom: string | null;
  participantIds: string[];
  leadId: string | null;
  clientId: string | null;
  projectId: string | null;
  modifiable: boolean;
}

/** Occurrences visibles par `user` sur la période (règles de lib/agenda/visibilite.ts, appliquées ici, côté serveur). */
export async function evenementsAgendaVisibles(user: { id: string; role: Role }, debut: Date, fin: Date): Promise<OccurrenceVisible[]> {
  const evs = await chargerEvenementsAgenda(debut, fin);
  const res: OccurrenceVisible[] = [];
  for (const e of evs) {
    const niveau = niveauVisibilite(e, user);
    if (niveau === "rien") continue;
    const occupe = niveau === "occupe";
    for (const o of e.occurrences) {
      res.push({
        rawId: idOccurrence(e.id, o.debut), evenementId: e.id, debut: o.debut, fin: o.fin, occupe,
        titre: occupe ? "Occupé" : e.titre, type: occupe ? "INDISPONIBLE" : e.type, journeeEntiere: e.journeeEntiere,
        notes: occupe ? null : e.notes, adresse: occupe ? null : e.adresse, couleur: occupe ? null : e.couleur,
        visibilite: occupe ? null : e.visibilite, bloqueDispos: e.bloqueDispos,
        recFreq: occupe ? null : e.recFreq, recJours: occupe ? [] : e.recJours, recFin: occupe ? null : e.recFin,
        serieDebut: occupe ? null : e.debut, serieFin: occupe ? null : e.fin,
        createurId: occupe ? null : e.createurId, createurNom: occupe ? null : e.createurNom, participantIds: e.participantIds,
        leadId: occupe ? null : e.leadId, clientId: occupe ? null : e.clientId, projectId: occupe ? null : e.projectId,
        modifiable: !occupe && peutModifier(e, user),
      });
    }
  }
  return res.sort((a, b) => a.debut.getTime() - b.debut.getTime());
}

/** Événements où quelqu'un d'autre m'a ajouté et que je n'ai pas encore vus (bandeau « Nouveau »). */
export async function evenementsAgendaNonVus(userId: string) {
  const { db } = await prismaOrg();
  return db.evenementParticipant.findMany({
    where: { userId, vuAt: null },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { evenement: { select: { id: true, titre: true, type: true, debut: true, fin: true, journeeEntiere: true, recFreq: true, createur: { select: { name: true } } } } },
  });
}
