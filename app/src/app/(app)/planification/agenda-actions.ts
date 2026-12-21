"use server";
/**
 * Plan 27 — événements d'agenda d'équipe (indisponibilités, congés, réunions…). Rien ne sort de l'entreprise :
 * ni texto ni courriel ; une personne ajoutée par quelqu'un d'autre voit un bandeau « Nouveau » dans Planification.
 * Droits : chacun gère SES événements ; ADMIN / OFFICE / CHARGE_PROJET (et SUPERADMIN) gèrent ceux de tout le monde
 * (lib/agenda/visibilite.ts).
 */
import { revalidatePath } from "next/cache";
import type { Role } from "@prisma/client";
import { action, type ResultatAction } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { membreDe } from "@/lib/organisation/membres";
import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";
import { finDeSerie } from "@/lib/agenda/recurrence";
import { IDS_TYPES_AGENDA, lireIdOccurrence, typeAgenda, type DonneesEvenementAgenda } from "@/lib/agenda/types";
import { peutAssignerAutres, peutModifier } from "@/lib/agenda/visibilite";
import { chercherLeadsPourRdv, type LeadTrouve } from "@/lib/leads/recherche-rdv";
import { regenererCalendarToken } from "@/lib/ics";

const ROLES: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET", "FIELD"];
const VISIBILITES = ["EQUIPE", "PRIVE", "BUREAU"];
const FREQUENCES = ["JOUR", "SEMAINE", "MOIS"];
const JOUR = 86_400_000;

interface Utilisateur {
  id: string;
  role: Role;
}

type Champs = {
  titre: string;
  type: string;
  debut: Date;
  fin: Date;
  journeeEntiere: boolean;
  notes: string | null;
  adresse: string | null;
  visibilite: string;
  bloqueDispos: boolean;
  recFreq: string | null;
  recJours: number[];
  recFin: Date | null;
  leadId: string | null;
  clientId: string | null;
  projectId: string | null;
};

/** Minuit (heure de Québec) du jour civil de `d`, décalé de `plusJours`. */
function minuitQuebec(d: Date, plusJours = 0): Date {
  const q = partiesQuebec(d);
  const c = new Date(Date.UTC(q.annee, q.mois - 1, q.jour + plusJours));
  return instantQuebec(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), 0, 0);
}

/** Valide et normalise un formulaire ; retourne les champs + participants, ou un message d'erreur. */
async function valider(d: DonneesEvenementAgenda, user: Utilisateur): Promise<{ champs: Champs; participants: string[] } | { error: string }> {
  if (!d || typeof d !== "object") return { error: "Données manquantes." };
  const type = String(d.type ?? "");
  if (!IDS_TYPES_AGENDA.includes(type as never)) return { error: `Type inconnu (${IDS_TYPES_AGENDA.join(", ")}).` };
  let debut = new Date(d.debut);
  let fin = new Date(d.fin);
  if (Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime())) return { error: "Dates invalides." };
  const journeeEntiere = !!d.journeeEntiere;
  if (journeeEntiere) {
    // Jours entiers à Québec : du minuit du premier jour au minuit qui suit le dernier jour.
    debut = minuitQuebec(debut);
    fin = fin.getTime() <= debut.getTime() ? minuitQuebec(debut, 1) : minuitQuebec(new Date(fin.getTime() - 1), 1);
  }
  if (fin.getTime() <= debut.getTime()) return { error: "La fin doit suivre le début." };
  if (fin.getTime() - debut.getTime() > 120 * JOUR) return { error: "Un événement dure au plus 120 jours." };

  const visibilite = d.visibilite && VISIBILITES.includes(d.visibilite) ? d.visibilite : "EQUIPE";
  const recFreq = d.recFreq && FREQUENCES.includes(d.recFreq) ? d.recFreq : null;
  const recJours = recFreq === "SEMAINE" ? [...new Set((d.recJours ?? []).map(Number).filter((j) => Number.isInteger(j) && j >= 0 && j <= 6))].sort() : [];
  const recFin = recFreq ? finDeSerie(d.recFin ?? null) : null;
  if (recFin && recFin.getTime() < debut.getTime()) return { error: "La fin de la répétition précède le début." };

  // Participants : soi-même seulement, sauf pour les gestionnaires de l'agenda (vide = toute l'équipe).
  let participants = [...new Set((d.participantIds ?? []).filter((x) => typeof x === "string" && x))];
  if (!peutAssignerAutres(user.role)) {
    if (participants.some((p) => p !== user.id)) return { error: "Tu peux seulement créer des événements pour toi-même. Demande au bureau pour quelqu'un d'autre." };
    participants = [user.id];
  } else if (participants.length) {
    const membres = await prisma.user.findMany({ where: { id: { in: participants }, active: true, ...membreDe(await getOrgId()) }, select: { id: true } });
    if (membres.length !== participants.length) return { error: "Une des personnes choisies n'est pas dans l'équipe." };
  }

  // Lien facultatif vers un lead, un client ou un projet de l'entreprise.
  const { db } = await prismaOrg();
  const leadId = d.leadId || null;
  const clientId = d.clientId || null;
  const projectId = d.projectId || null;
  if (leadId && !(await db.lead.findUnique({ where: { id: leadId }, select: { id: true } }))) return { error: "Lead introuvable." };
  if (clientId && !(await db.client.findUnique({ where: { id: clientId }, select: { id: true } }))) return { error: "Client introuvable." };
  if (projectId && !(await db.project.findUnique({ where: { id: projectId }, select: { id: true } }))) return { error: "Projet introuvable." };

  return {
    champs: {
      titre: (d.titre ?? "").trim().slice(0, 200) || typeAgenda(type).label,
      type,
      debut,
      fin,
      journeeEntiere,
      notes: d.notes?.trim() || null,
      adresse: d.adresse?.trim() || null,
      visibilite,
      bloqueDispos: d.bloqueDispos ?? typeAgenda(type).bloque,
      recFreq,
      recJours,
      recFin,
      leadId,
      clientId,
      projectId,
    },
    participants,
  };
}

async function chargerPourDroits(id: string) {
  const { db } = await prismaOrg();
  const ev = await db.evenementAgenda.findUnique({ where: { id }, include: { participants: { select: { userId: true, vuAt: true } } } });
  if (!ev) return null;
  return { ev, droits: { visibilite: ev.visibilite, createurId: ev.createurId, participantIds: ev.participants.map((p) => p.userId) } };
}

/** Participants : ajoute / retire ; une personne ajoutée par quelqu'un d'autre reste « non vue ». */
async function majParticipants(evenementId: string, voulus: string[], user: Utilisateur) {
  const { db } = await prismaOrg();
  const orgId = await getOrgId();
  await db.evenementParticipant.deleteMany({ where: { evenementId, userId: { notIn: voulus } } });
  const existants = new Set((await db.evenementParticipant.findMany({ where: { evenementId }, select: { userId: true } })).map((p) => p.userId));
  const nouveaux = voulus.filter((u) => !existants.has(u));
  if (nouveaux.length)
    await db.evenementParticipant.createMany({
      data: nouveaux.map((userId) => ({ organizationId: orgId, evenementId, userId, vuAt: userId === user.id ? new Date() : null })),
      skipDuplicates: true,
    });
}

function rafraichir() {
  revalidatePath("/planification");
  revalidatePath("/dashboard");
}

export const creerEvenementAgenda = action({ nom: "agenda.creerEvenement", roles: ROLES }, () => async (user, d: DonneesEvenementAgenda): Promise<ResultatAction> => {
  const v = await valider(d, user);
  if ("error" in v) return { ok: false, error: v.error };
  const { db } = await prismaOrg();
  const ev = await db.evenementAgenda.create({ data: { organizationId: await getOrgId(), ...v.champs, createurId: user.id } });
  await majParticipants(ev.id, v.participants, user);
  rafraichir();
  return { ok: true, id: ev.id };
});

/**
 * Modifie un événement. portee « serie » (défaut) : tout l'événement ; pour une série, l'heure et la durée
 * choisies s'appliquent à toutes les occurrences (le premier jour de la série ne bouge pas).
 * portee « occurrence » (série seulement) : cette fois-ci seulement → retirée de la série et recréée à part.
 */
export const modifierEvenementAgenda = action({ nom: "agenda.modifierEvenement", roles: ROLES }, () => async (user, id: string, d: DonneesEvenementAgenda, portee: string = "serie", occurrenceISO: string = ""): Promise<ResultatAction> => {
  const { evenementId, occurrence: occDeLId } = lireIdOccurrence(id);
  const c = await chargerPourDroits(evenementId);
  if (!c) return { ok: false, error: "Événement introuvable." };
  if (!peutModifier(c.droits, user)) return { ok: false, error: "Seuls le créateur, les participants ou le bureau peuvent modifier cet événement." };
  // Un non-gestionnaire ne change pas la liste des participants (validée comme « lui-même », puis conservée).
  const v = await valider(peutAssignerAutres(user.role) ? d : { ...d, participantIds: [user.id] }, user);
  if ("error" in v) return { ok: false, error: v.error };
  const participants = peutAssignerAutres(user.role) ? v.participants : c.droits.participantIds.length ? c.droits.participantIds : v.participants;
  const { db } = await prismaOrg();
  const occ = occurrenceISO ? new Date(occurrenceISO) : occDeLId;

  if (portee === "occurrence" && c.ev.recFreq) {
    if (!occ || Number.isNaN(occ.getTime())) return { ok: false, error: "Occurrence manquante." };
    await db.evenementAgenda.update({ where: { id: evenementId }, data: { exceptions: { push: occ } } });
    const seul = await db.evenementAgenda.create({ data: { organizationId: await getOrgId(), ...v.champs, recFreq: null, recJours: [], recFin: null, createurId: c.ev.createurId ?? user.id } });
    await majParticipants(seul.id, participants, user);
    rafraichir();
    return { ok: true, id: seul.id };
  }

  let { debut, fin } = v.champs;
  let exceptions = c.ev.exceptions;
  if (c.ev.recFreq && v.champs.recFreq) {
    // Série : on garde le premier jour de la série, avec la nouvelle heure ; les exceptions suivent le décalage.
    const base = partiesQuebec(c.ev.debut);
    const h = partiesQuebec(debut);
    const nouveauDebut = v.champs.journeeEntiere ? minuitQuebec(c.ev.debut) : instantQuebec(base.annee, base.mois, base.jour, h.heure, h.minute);
    const decalage = nouveauDebut.getTime() - c.ev.debut.getTime();
    fin = new Date(nouveauDebut.getTime() + (fin.getTime() - debut.getTime()));
    debut = nouveauDebut;
    exceptions = c.ev.exceptions.map((x) => new Date(x.getTime() + decalage));
  }
  await db.evenementAgenda.update({ where: { id: evenementId }, data: { ...v.champs, debut, fin, exceptions } });
  await majParticipants(evenementId, participants, user);
  rafraichir();
  return { ok: true, id: evenementId };
});

/** Supprime l'événement (portee « serie ») ou seulement une occurrence d'une série (portee « occurrence »). */
export const supprimerEvenementAgenda = action({ nom: "agenda.supprimerEvenement", roles: ROLES }, () => async (user, id: string, portee: string = "serie", occurrenceISO: string = ""): Promise<ResultatAction> => {
  const { evenementId, occurrence: occDeLId } = lireIdOccurrence(id);
  const c = await chargerPourDroits(evenementId);
  if (!c) return { ok: false, error: "Événement introuvable." };
  if (!peutModifier(c.droits, user)) return { ok: false, error: "Seuls le créateur, les participants ou le bureau peuvent supprimer cet événement." };
  const { db } = await prismaOrg();
  const occ = occurrenceISO ? new Date(occurrenceISO) : occDeLId;
  if (portee === "occurrence" && c.ev.recFreq) {
    if (!occ || Number.isNaN(occ.getTime())) return { ok: false, error: "Occurrence manquante." };
    await db.evenementAgenda.update({ where: { id: evenementId }, data: { exceptions: { push: occ } } });
  } else {
    await db.evenementAgenda.delete({ where: { id: evenementId } });
  }
  rafraichir();
  return { ok: true };
});

/**
 * Glisser-déposer / redimensionner dans le calendrier. id = « id|début de l'occurrence » (ou l'id seul).
 * Dans une série, seule l'occurrence déplacée bouge (elle devient un événement à part).
 */
/**
 * Déplacement (glisser-déposer). L2A-19 : `journeeEntiere` = où il a été déposé (null = inchangé). Un événement
 * « journée entière » glissé dans la grille horaire devient un événement à heures (1 h s'il gardait la durée d'une
 * journée) ; déposé dans la rangée « toute la journée », il devient journée entière, du minuit au minuit de Québec.
 * Avant : il restait « journée entière » avec des heures.
 */
export const deplacerEvenementAgenda = action({ nom: "agenda.deplacerEvenement", roles: ROLES }, () => async (user, id: string, debutISO: string, finISO: string, journeeEntiere: boolean | null = null): Promise<ResultatAction> => {
  const { evenementId, occurrence } = lireIdOccurrence(id);
  const c = await chargerPourDroits(evenementId);
  if (!c) return { ok: false, error: "Événement introuvable." };
  if (!peutModifier(c.droits, user)) return { ok: false, error: "Seuls le créateur, les participants ou le bureau peuvent déplacer cet événement." };
  let debut = new Date(debutISO);
  let fin = new Date(finISO);
  if (Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime()) || fin <= debut) return { ok: false, error: "Plage horaire invalide." };
  const devientJournee = journeeEntiere === null ? c.ev.journeeEntiere : journeeEntiere;
  if (devientJournee) {
    debut = minuitQuebec(debut);
    fin = fin.getTime() <= debut.getTime() ? minuitQuebec(debut, 1) : minuitQuebec(new Date(fin.getTime() - 1), 1);
  } else if (c.ev.journeeEntiere && fin.getTime() - debut.getTime() >= JOUR) {
    fin = new Date(debut.getTime() + 3_600_000);
  }
  const { db } = await prismaOrg();
  if (c.ev.recFreq) {
    if (!occurrence) return { ok: false, error: "Occurrence manquante." };
    await db.evenementAgenda.update({ where: { id: evenementId }, data: { exceptions: { push: occurrence } } });
    const { id: _i, organizationId: _o, createdAt: _c, updatedAt: _u, participants, exceptions: _e, ...reste } = c.ev;
    const seul = await db.evenementAgenda.create({ data: { ...reste, organizationId: await getOrgId(), debut, fin, journeeEntiere: devientJournee, recFreq: null, recJours: [], recFin: null } });
    if (participants.length)
      await db.evenementParticipant.createMany({ data: participants.map((p) => ({ organizationId: seul.organizationId, evenementId: seul.id, userId: p.userId, vuAt: p.vuAt })) });
  } else {
    await db.evenementAgenda.update({ where: { id: evenementId }, data: { debut, fin, journeeEntiere: devientJournee } });
  }
  rafraichir();
  return { ok: true };
});

/** Bandeau « Nouveau » : marque comme vus les événements où quelqu'un d'autre m'a ajouté. */
export const marquerEvenementsAgendaVus = action({ nom: "agenda.marquerEvenementsVus", roles: ROLES }, () => async (user): Promise<ResultatAction> => {
  const { db } = await prismaOrg();
  await db.evenementParticipant.updateMany({ where: { userId: user.id, vuAt: null }, data: { vuAt: new Date() } });
  rafraichir();
  return { ok: true };
});

/**
 * L2A-14 — recherche d'un lead pour la création rapide d'un RDV (clic sur un créneau du calendrier) : nom, adresse,
 * contact, courriel ou téléphone, 20 résultats. Lecture seulement ; mêmes rôles que la création rapide.
 */
export const chercherLeadsRdv = action({ nom: "agenda.chercherLeadsRdv", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, requete: string): Promise<ResultatAction & { leads?: LeadTrouve[] }> => {
  return { ok: true, leads: await chercherLeadsPourRdv(String(requete ?? "")) };
});

/**
 * L2A-16 — nouvelle adresse du flux iCal (si elle a fui) : l'ancienne cesse aussitôt de fonctionner et les agendas
 * abonnés (iPhone, Google) doivent se réabonner. Administrateurs seulement ; confirmation à l'écran.
 */
export const regenererJetonCalendrier = action({ nom: "agenda.regenererJetonCalendrier", roles: ["SUPERADMIN", "ADMIN"] }, () => async (): Promise<ResultatAction> => {
  await regenererCalendarToken();
  revalidatePath("/planification");
  return { ok: true };
});
