/**
 * L2A-12 — UNE seule façon de prendre ou de déplacer le rendez-vous d'un lead, quel que soit le chemin : fiche du lead,
 * calendrier de Planification, Claude (connecteur), IA des textos, agent Messenger / Instagram, porte-à-porte,
 * réservation en ligne (/rdv).
 *
 * Avant, sept chemins écrivaient chacun leur RDV avec leurs propres effets : la fiche ne créait jamais de vrai
 * rendez-vous (Appointment), le calendrier ne passait pas le lead à « RDV booké » ni ne créait d'événement Google,
 * le porte-à-porte faisait reculer un lead déjà en soumission, l'IA des textos ne revérifiait pas le créneau, et
 * chaque déplacement effaçait la description et le lieu de l'événement Google (titre forcé à « Visite soumission »).
 *
 * Ce que fait prendreRdv, toujours :
 *  1. lead existant et non archivé, date valide (pas déjà passée) ;
 *  2. un seul RDV à venir par lead (siDejaUnRdv : refuser, ou déplacer celui qui existe) ;
 *  3. créneau revérifié (règles de disponibilité, autres RDV, Google) : exigé pour les machines, avertissement pour
 *     une personne ;
 *  4. dans UNE transaction, sous un verrou par personne : aucun autre RDV confirmé ne chevauche, rendez-vous créé,
 *     fiche à jour (« RDV booké » seulement si le lead n'est pas déjà plus avancé, lib/leads/etape-rdv.ts), rappels ;
 *  5. ensuite, au mieux : effets de l'étape, journal du lead, événement Google, relances « nouveau lead » et anciens
 *     rappels « de fiche » annulés, courriel de confirmation si demandé.
 * Le message au client, l'alerte à l'admin et la création du lead restent chez l'appelant.
 */
import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { ignorerErreur, journal } from "@/lib/journal";
import { proposeSlots, type FiltreCreneaux } from "@/lib/availability";
import { memeHoraire } from "@/lib/deplacements/calcul";
import { createCalendarEvent, sendEmail, updateCalendarEvent } from "@/lib/gmail";
import { creerRappelsRendezVous, TYPE_RAPPEL_RDV } from "@/lib/jobs/rappels-rdv";
import { donneesRdvBooke, effetsRdvBooke, passeARdvBooke } from "./etape-rdv";
import { journaliserRdv, quandRdv, type ActeurRdv } from "./journal-rdv";
import { dateRdvValide } from "./rdv-requis";
import { creneauCouvert, DUREE_DEFAUT, libelleRdv, TYPE_APPT, typeRdvDe, type SourceRdv, type TypeRdv } from "./rdv-types";

export { annulerRdvLead as annulerRdv } from "./annuler-rdv";
export { creneauCouvert, DUREE_DEFAUT, GENRES_RDV, genreRdvDe, libelleRdv, TYPE_APPT, typeRdvDe } from "./rdv-types";
export type { GenreRdv, SourceRdv, TypeRdv } from "./rdv-types";
export type { ActeurRdv } from "./journal-rdv";

/** exiger_libre : refusé si le créneau n'est plus libre (machines) ; avertir : pris quand même, avec un avertissement (personnes). */
export type ModeCreneau = "exiger_libre" | "avertir" | "ignorer";

export interface PrendreRdvEntree {
  leadId: string;
  /** Instant déjà converti (l'appelant lit l'heure de Québec). */
  quand: Date;
  type: TypeRdv;
  /** Défaut : DUREE_DEFAUT[type]. */
  dureeMin?: number;
  /** Lieu ; visite sans lieu = adresse du lead. */
  adresse?: string | null;
  /** Qui y va (null = la personne assignée au lead). */
  assigneeId?: string | null;
  source: SourceRdv;
  acteur: ActeurRdv;
  creneau: ModeCreneau;
  /** Règle « 1 RDV par client » : refuser, ou déplacer le RDV à venir. */
  siDejaUnRdv: "refuser" | "deplacer";
  /** Contraintes de plus pour la revérification du créneau (porte-à-porte : fin à 20 h). */
  filtreCreneau?: FiltreCreneaux;
  /** Courriel de confirmation au client (fiche, option cochée). */
  confirmationCourriel?: { endroit?: string | null; genre?: string | null } | null;
  /** Lignes ajoutées à la description de l'événement Google (projet, résumé). */
  detailGoogle?: string;
  maintenant?: Date;
}

export type CodeRefusRdv = "LEAD_INTROUVABLE" | "LEAD_ARCHIVE" | "RDV_INTROUVABLE" | "DATE_INVALIDE" | "CRENEAU_PRIS" | "DEJA_UN_RDV";

export type PrendreRdvResultat =
  | { ok: true; appointmentId: string; quand: Date; deplace: boolean; etapeChangee: boolean; avertissements: string[]; confirmationEnvoyee: boolean }
  | { ok: false; code: CodeRefusRdv; error: string; rdvExistant?: { id: string; quand: Date } };

export interface DeplacerRdvOptions {
  dureeMin?: number;
  /** Fourni seulement pour CHANGER le type (sinon il reste tel quel). */
  type?: TypeRdv;
  /** undefined = lieu inchangé. */
  adresse?: string | null;
  source: SourceRdv;
  acteur: ActeurRdv;
  creneau: ModeCreneau;
  filtreCreneau?: FiltreCreneaux;
  maintenant?: Date;
}

const DETAIL_SOURCE: Record<SourceRdv, string> = {
  fiche: "fiche du lead",
  calendrier: "calendrier",
  ia_textos: "IA des textos",
  agent_messagerie: "agent Messenger / Instagram",
  porte_a_porte: "porte-à-porte",
  en_ligne: "réservation en ligne",
  claude: "Claude",
};

/** Statuts de conversation qui deviennent « RDV pris » ; les autres (transfert à un humain, désabonné, soumission envoyée…) restent. */
const STATUTS_VERS_RDV_PRIS = ["NOUVEAU", "CONTACTE_AUTO", "EN_CONVERSATION", "QUALIFIE"];

const MESSAGE_CRENEAU_PRIS = "Ce créneau n'est plus libre : choisis-en un autre.";

function refus(code: CodeRefusRdv, error: string, rdvExistant?: { id: string; quand: Date }): PrendreRdvResultat {
  return { ok: false, code, error, ...(rdvExistant ? { rdvExistant } : {}) };
}

function revalider(leadId: string): void {
  try {
    revalidatePath("/planification");
    revalidatePath("/leads");
    revalidatePath(`/leads/${leadId}`);
  } catch {
    /* appelé hors d'une requête (job, webhook) */
  }
}

/** Le créneau est-il libre selon les règles de disponibilité, les autres RDV et Google ? (lecture lente : hors transaction) */
async function creneauLibre(a: { quand: Date; dureeMin: number; type: TypeRdv; personneId: string | null; leadId: string; adresse: string | null; filtre?: FiltreCreneaux }): Promise<boolean> {
  const slots = await proposeSlots({
    from: new Date(a.quand.getTime() - (a.dureeMin + 1) * 60_000),
    daysAhead: 1,
    count: 200,
    dureeMin: a.dureeMin,
    type: a.type,
    leadId: a.leadId,
    personneId: a.personneId ?? undefined,
    adresse: a.type === "visite" ? a.adresse : null,
    filtre: a.filtre,
  });
  return creneauCouvert(slots, a.quand, a.dureeMin);
}

type Tx = Prisma.TransactionClient;

/** Autre RDV confirmé de la même personne qui chevauche [quand, quand + dureeMin] (lu DANS la transaction). */
async function conflitDans(tx: Tx, a: { quand: Date; dureeMin: number; personne: string | null; sauf?: string | null }) {
  const debut = a.quand.getTime();
  const fin = debut + a.dureeMin * 60_000;
  const proches = await tx.appointment.findMany({
    where: { statut: "CONFIRME", dateHeure: { gte: new Date(debut - 12 * 3600_000), lt: new Date(fin) }, ...(a.sauf ? { id: { not: a.sauf } } : {}) },
    select: { id: true, dateHeure: true, dureeMin: true, assigneeId: true, lead: { select: { title: true, assignedToId: true } } },
  });
  return (
    (proches ?? []).find(
      (p) =>
        p.dateHeure.getTime() + (p.dureeMin || 30) * 60_000 > debut &&
        memeHoraire(p.assigneeId ?? p.lead?.assignedToId ?? null, a.personne),
    ) ?? null
  );
}

async function verrouiller(tx: Tx, orgId: string, personne: string | null): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rdv:${orgId}:${personne ?? "equipe"}`}))`;
}

/** Relances « nouveau lead » en attente et anciens rappels de fiche (sans rendez-vous) annulés : le RDV a les siens. */
async function annulerSuivisEtRappelsFiche(leadId: string): Promise<void> {
  const { db } = await prismaOrg();
  await db.scheduledJob.updateMany({
    where: { type: "SUIVI_LEAD", status: "PENDING", payload: { path: ["leadId"], equals: leadId } },
    data: { status: "CANCELLED" },
  });
  const rappels = await db.scheduledJob.findMany({
    where: { type: TYPE_RAPPEL_RDV, status: "PENDING", payload: { path: ["leadId"], equals: leadId } },
    select: { id: true, payload: true },
  });
  const deFiche = rappels.filter((r) => !(r.payload as { appointmentId?: string } | null)?.appointmentId).map((r) => r.id);
  if (deFiche.length) await db.scheduledJob.updateMany({ where: { id: { in: deFiche } }, data: { status: "CANCELLED" } });
}

/** Courriel de confirmation (gabarit unique, sans prix) au premier contact du lead qui a un courriel. */
async function envoyerConfirmation(leadId: string, quand: Date, type: TypeRdv, c: { endroit?: string | null; genre?: string | null }): Promise<boolean> {
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { title: true, address: true, city: true, civilite: true, qualificationData: true } });
  const contact = await db.contact.findFirst({ where: { leadId, email: { not: null } }, orderBy: { ordre: "asc" }, select: { email: true } });
  if (!lead || !contact?.email) return false;
  const qd = (lead.qualificationData as Record<string, unknown>) ?? {};
  // Salutation « Bonjour M./Mme Nom, » — civilité + nom de famille ; sinon repli.
  const civilite = lead.civilite?.trim() || "";
  const nomFamille = (qd.nom as string) || lead.title.split(" ").slice(-1)[0] || "";
  const prenom = (qd.prenom as string) || lead.title.split(" ")[0] || "";
  const nomAffiche = civilite && nomFamille ? `${civilite} ${nomFamille}` : nomFamille || prenom;
  const endroit = c.endroit?.trim() || (type === "appel" ? "Par téléphone" : [lead.address, lead.city].filter(Boolean).join(", "));
  const { getIdentite } = await import("@/lib/organisation/parametres");
  const { courrielConfirmationRdv, sujetConfirmationRdv } = await import("@/lib/rdv-email");
  const identite = await getIdentite();
  try {
    await sendEmail({
      to: contact.email,
      subject: sujetConfirmationRdv(identite, quand),
      html: courrielConfirmationRdv(identite, nomAffiche, quand, c.genre?.trim() || (type === "appel" ? "Appel" : "Visite"), endroit),
      envoi: { categorie: "CLIENT_TRANSACTION", leadId, source: "confirmation de RDV" },
    });
    return true;
  } catch (e) {
    journal.error(`[rdv] échec courriel de confirmation (lead ${leadId}):`, (e as Error).message);
    return false;
  }
}

/** Prend le rendez-vous d'un lead (voir l'en-tête du module). */
export async function prendreRdv(e: PrendreRdvEntree): Promise<PrendreRdvResultat> {
  const maintenant = e.maintenant ?? new Date();
  const { db, orgId } = await prismaOrg();
  const lead = await db.lead.findUnique({
    where: { id: e.leadId },
    select: { id: true, title: true, stage: true, assignedToId: true, archivedAt: true, address: true, city: true, phone: true, engagementStatus: true },
  });
  if (!lead) return refus("LEAD_INTROUVABLE", "Lead introuvable.");
  if (lead.archivedAt) return refus("LEAD_ARCHIVE", "Ce lead est archivé : restaure-le avant de prendre un rendez-vous.");
  if (Number.isNaN(e.quand.getTime()) || !dateRdvValide(e.quand.toISOString(), maintenant)) {
    return refus("DATE_INVALIDE", "Date du rendez-vous invalide ou déjà passée.");
  }

  // Un seul RDV à venir par lead.
  const existant = await db.appointment.findFirst({
    where: { leadId: e.leadId, statut: "CONFIRME", dateHeure: { gt: maintenant } },
    orderBy: { dateHeure: "asc" },
    select: { id: true, dateHeure: true },
  });
  if (existant) {
    if (e.siDejaUnRdv === "refuser") {
      return refus("DEJA_UN_RDV", `Ce lead a déjà un rendez-vous le ${quandRdv(existant.dateHeure)}.`, { id: existant.id, quand: existant.dateHeure });
    }
    const d = await deplacerRdv(existant.id, e.quand, {
      dureeMin: e.dureeMin,
      type: e.type,
      adresse: e.adresse,
      source: e.source,
      acteur: e.acteur,
      creneau: e.creneau,
      filtreCreneau: e.filtreCreneau,
      maintenant,
    });
    // Fiche : RDV déplacé avec « confirmation par courriel » cochée → le client reçoit la nouvelle date.
    if (d.ok && e.confirmationCourriel) return { ...d, confirmationEnvoyee: await envoyerConfirmation(e.leadId, e.quand, e.type, e.confirmationCourriel) };
    return d;
  }

  const type = e.type;
  const dureeMin = e.dureeMin && e.dureeMin > 0 ? e.dureeMin : DUREE_DEFAUT[type];
  const adresse = e.adresse?.trim() || (type === "visite" ? [lead.address, lead.city].filter(Boolean).join(", ") || null : null);
  const personne = e.assigneeId ?? lead.assignedToId ?? null;
  const avertissements: string[] = [];

  if (e.creneau !== "ignorer") {
    const libre = await creneauLibre({ quand: e.quand, dureeMin, type, personneId: personne, leadId: lead.id, adresse, filtre: e.filtreCreneau }).catch((err) => {
      journal.warn("[rdv] créneau non vérifié", (err as Error).message);
      return null;
    });
    if (libre !== true) {
      if (e.creneau === "exiger_libre") return refus("CRENEAU_PRIS", MESSAGE_CRENEAU_PRIS);
      avertissements.push(
        libre === null
          ? "Le créneau n'a pas pu être vérifié (horaire illisible pour le moment)."
          : "Hors des plages de disponibilité, ou trop près d'un autre rendez-vous : vérifie l'horaire.",
      );
    }
  }

  const versRdvBooke = donneesRdvBooke(lead.stage);
  const resultat = await db.$transaction(async (tx) => {
    await verrouiller(tx, orgId, personne);
    const conflit = await conflitDans(tx, { quand: e.quand, dureeMin, personne });
    if (conflit && e.creneau === "exiger_libre") return { conflit, appt: null };
    const appt = await tx.appointment.create({
      data: { organizationId: orgId, leadId: lead.id, dateHeure: e.quand, dureeMin, type: TYPE_APPT[type], adresse, assigneeId: e.assigneeId ?? null, statut: "CONFIRME" },
    });
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        rdvAt: e.quand,
        rdvType: TYPE_APPT[type],
        ...versRdvBooke,
        ...(STATUTS_VERS_RDV_PRIS.includes(lead.engagementStatus) ? { engagementStatus: "RDV_PRIS" } : {}),
      },
    });
    await creerRappelsRendezVous(lead.id, appt.id, e.quand, type, maintenant, tx);
    return { conflit, appt };
  });
  if (!resultat.appt) return refus("CRENEAU_PRIS", MESSAGE_CRENEAU_PRIS);
  const appt = resultat.appt;
  if (resultat.conflit) avertissements.push(`En même temps qu'un autre rendez-vous (${resultat.conflit.lead?.title ?? "?"}, ${quandRdv(resultat.conflit.dateHeure)}).`);

  const etapeChangee = passeARdvBooke(lead.stage);
  await effetsRdvBooke(lead, lead.stage, e.acteur);
  await journaliserRdv({ leadId: lead.id, quoi: "pris", acteur: e.acteur, apres: e.quand, detail: DETAIL_SOURCE[e.source] });

  try {
    const googleEventId = await createCalendarEvent({
      summary: libelleRdv(type, lead.title, e.source),
      description: [e.detailGoogle?.trim(), `Tél : ${lead.phone ?? "—"}`].filter(Boolean).join("\n"),
      location: type === "visite" ? adresse ?? "" : undefined,
      start: e.quand,
      durationMin: dureeMin,
      crm: true,
    });
    if (googleEventId) await db.appointment.update({ where: { id: appt.id }, data: { googleEventId } });
  } catch (err) {
    journal.error("[rdv] Google Agenda :", (err as Error).message);
  }

  await annulerSuivisEtRappelsFiche(lead.id).catch(ignorerErreur("rdv"));
  const confirmationEnvoyee = e.confirmationCourriel ? await envoyerConfirmation(lead.id, e.quand, type, e.confirmationCourriel) : false;
  revalider(lead.id);
  return { ok: true, appointmentId: appt.id, quand: e.quand, deplace: false, etapeChangee, avertissements, confirmationEnvoyee };
}

/**
 * Déplace un rendez-vous confirmé (date, durée ; type et lieu seulement s'ils sont fournis). L'événement Google ne
 * reçoit QUE ce qui change : sa description et son lieu restent. Mêmes verrou et contrôle de chevauchement.
 */
export async function deplacerRdv(appointmentId: string, quand: Date, o: DeplacerRdvOptions): Promise<PrendreRdvResultat> {
  const maintenant = o.maintenant ?? new Date();
  const { db, orgId } = await prismaOrg();
  const appt = await db.appointment.findUnique({
    where: { id: appointmentId },
    include: { lead: { select: { id: true, title: true, phone: true, address: true, city: true, assignedToId: true, archivedAt: true } } },
  });
  if (!appt || appt.statut !== "CONFIRME" || !appt.lead) return refus("RDV_INTROUVABLE", "Rendez-vous introuvable ou déjà annulé.");
  if (appt.lead.archivedAt) return refus("LEAD_ARCHIVE", "Ce lead est archivé : restaure-le avant de déplacer son rendez-vous.");
  if (Number.isNaN(quand.getTime()) || !dateRdvValide(quand.toISOString(), maintenant)) {
    return refus("DATE_INVALIDE", "Date du rendez-vous invalide ou déjà passée.");
  }

  const typeAvant = typeRdvDe(appt.type);
  const type = o.type ?? typeAvant;
  const typeChange = type !== typeAvant;
  const dureeMin = o.dureeMin && o.dureeMin > 0 ? o.dureeMin : typeChange ? DUREE_DEFAUT[type] : appt.dureeMin || DUREE_DEFAUT[type];
  const adresseFournie = o.adresse !== undefined;
  const adresse = adresseFournie ? o.adresse?.trim() || (type === "visite" ? appt.adresse : null) : appt.adresse;
  const adresseChange = (adresse ?? null) !== (appt.adresse ?? null);
  const memeDate = appt.dateHeure.getTime() === quand.getTime();
  const dureeChange = dureeMin !== appt.dureeMin;
  const personne = appt.assigneeId ?? appt.lead.assignedToId ?? null;
  const avertissements: string[] = [];

  // Revérification complète pour les machines seulement : le RDV déplacé et son événement Google comptent encore comme
  // occupés dans proposeSlots ; pour une personne, le contrôle de chevauchement (sans le RDV lui-même) suffit.
  if (o.creneau === "exiger_libre" && !memeDate) {
    const libre = await creneauLibre({ quand, dureeMin, type, personneId: personne, leadId: appt.leadId, adresse, filtre: o.filtreCreneau }).catch(() => false);
    if (!libre) return refus("CRENEAU_PRIS", MESSAGE_CRENEAU_PRIS);
  }

  const resultat = await db.$transaction(async (tx) => {
    await verrouiller(tx, orgId, personne);
    const conflit = o.creneau === "ignorer" ? null : await conflitDans(tx, { quand, dureeMin, personne, sauf: appt.id });
    if (conflit && o.creneau === "exiger_libre") return { conflit, ok: false };
    await tx.appointment.update({
      where: { id: appt.id },
      data: { dateHeure: quand, dureeMin, ...(typeChange ? { type: TYPE_APPT[type] } : {}), ...(adresseChange ? { adresse } : {}) },
    });
    await tx.lead.update({ where: { id: appt.leadId }, data: { rdvAt: quand, ...(typeChange ? { rdvType: TYPE_APPT[type] } : {}) } });
    // Même date et même type : les rappels déjà planifiés restent (aucun double). Sinon : tous les rappels en attente
    // du lead annulés (y compris d'anciens rappels « de fiche »), ceux de la nouvelle heure créés.
    if (!memeDate || typeChange) {
      await tx.scheduledJob.updateMany({
        where: { type: TYPE_RAPPEL_RDV, status: "PENDING", payload: { path: ["leadId"], equals: appt.leadId } },
        data: { status: "CANCELLED" },
      });
      await creerRappelsRendezVous(appt.leadId, appt.id, quand, type, maintenant, tx);
    }
    return { conflit, ok: true };
  });
  if (!resultat.ok) return refus("CRENEAU_PRIS", MESSAGE_CRENEAU_PRIS);
  if (resultat.conflit) avertissements.push(`En même temps qu'un autre rendez-vous (${resultat.conflit.lead?.title ?? "?"}, ${quandRdv(resultat.conflit.dateHeure)}).`);

  if (!memeDate) {
    await journaliserRdv({ leadId: appt.leadId, quoi: "deplace", acteur: o.acteur, avant: appt.dateHeure, apres: quand, detail: DETAIL_SOURCE[o.source] });
  }

  try {
    if (appt.googleEventId) {
      const changements = {
        ...(!memeDate || dureeChange ? { start: quand, durationMin: dureeMin } : {}),
        ...(typeChange ? { summary: libelleRdv(type, appt.lead.title) } : {}),
        ...(adresseChange || typeChange ? { location: type === "visite" ? adresse ?? "" : "" } : {}),
      };
      if (Object.keys(changements).length) await updateCalendarEvent(appt.googleEventId, changements);
    } else {
      const googleEventId = await createCalendarEvent({
        summary: libelleRdv(type, appt.lead.title, o.source),
        description: `Tél : ${appt.lead.phone ?? "—"}`,
        location: type === "visite" ? adresse ?? "" : undefined,
        start: quand,
        durationMin: dureeMin,
        crm: true,
      });
      if (googleEventId) await db.appointment.update({ where: { id: appt.id }, data: { googleEventId } });
    }
  } catch (err) {
    journal.error("[rdv] Google Agenda (déplacement) :", (err as Error).message);
  }

  revalider(appt.leadId);
  return { ok: true, appointmentId: appt.id, quand, deplace: true, etapeChangee: false, avertissements, confirmationEnvoyee: false };
}
