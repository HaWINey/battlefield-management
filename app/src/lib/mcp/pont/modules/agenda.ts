/**
 * Pont MCP — module Agenda / Planification (app/(app)/agenda/actions.ts, planification/calendar-actions.ts,
 * planification/deplacements-actions.ts). Voir modules/leads.ts pour le modèle.
 *  - créer / déplacer un RDV : interne (rappels planifiés comme dans l'interface, aucun envoi immédiat) ;
 *  - lectures : RDV et événements à venir, créneaux libres (lib/availability.ts), règles de disponibilité,
 *    trajets planifiés (lib/deplacements).
 */
import { addAvailabilityRule, createAppointmentForLead, deleteAvailabilityRule } from "@/app/(app)/agenda/actions";
import { moveCalendarEvent, quickCreateRdv } from "@/app/(app)/planification/calendar-actions";
import { changerAssigneRdv, enregistrerDeplacements } from "@/app/(app)/planification/deplacements-actions";
import { enregistrerObjectifIa, enregistrerRappelsRdv, enregistrerVideoRencontre } from "@/app/(app)/agenda/ia-leads-actions";
import { documentsVideo, resumeVues } from "@/lib/rencontre/video";
import { apercuEnvoiVideoDossier, enregistrerCaseVideo, enregistrerDelaiVideo, enregistrerMessagesVideo, envoyerVideoDossier, envoyerVideoMaintenant, reglerVideosDossier, restaurerCaseVideo } from "@/app/(app)/agenda/videotheque-actions";
import { LIBELLE_MOMENT, LIBELLE_TYPE, MESSAGES_DEFAUT, MOMENTS_MESSAGES, MOMENTS_VIDEO, TYPES_PROJET_VIDEO, cleCase } from "@/lib/videotheque/modele";
import { infosVideoDocument, lireHistoriqueOrg, lireMessagesOrg, lireVideothequeOrg, statsCasesOrg, videosDuDossier } from "@/lib/videotheque/serveur";
import { OBJECTIFS } from "@/lib/ia-leads/objectif";
import { lireObjectifIa } from "@/lib/ia-leads/objectif-reglage";
import { lireHeuresRappel } from "@/lib/jobs/rappels-delais-reglage";
import { formatSlotFr, proposeSlots, type FiltreCreneaux, type MomentJournee } from "@/lib/availability";
import { calculerBlocs } from "@/lib/deplacements/calcul";
import { lireConfigDeplacements } from "@/lib/deplacements/config";
import { chargerOccupations } from "@/lib/deplacements/occupations";
import { trajeteur } from "@/lib/deplacements/trajet";
import { prismaOrg } from "@/lib/organisation/db";
import { membreDe } from "@/lib/organisation/membres";
import type { CalendarEventKind } from "@/lib/planification/evenements-types";
import { chercherLeadsRdv, creerEvenementAgenda, deplacerEvenementAgenda, marquerEvenementsAgendaVus, modifierEvenementAgenda, regenererJetonCalendrier, supprimerEvenementAgenda } from "@/app/(app)/planification/agenda-actions";
import { evenementsAgendaNonVus, evenementsAgendaVisibles } from "@/lib/agenda/serveur";
import { FREQUENCES_AGENDA, IDS_TYPES_AGENDA, TYPES_EVENEMENT_AGENDA, lireIdOccurrence, typeAgenda, type DonneesEvenementAgenda } from "@/lib/agenda/types";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";

const JOUR = 86_400_000;

/** video_apercu_envoi et l'aperçu joint à la demande video_envoyer : l'action serveur des fiches (mêmes rôles). */
const apercuDepuisArgs = (a: Record<string, unknown>) =>
  apercuEnvoiVideoDossier({ projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null }, str(a.moment), {
    type: strOu(a.type) ?? null,
    documentId: strOu(a.documentId) ?? null,
    forcer: booleen(a.forcer),
  });
const TYPES_EVENEMENT = ["task", "appointment", "leadRdv", "clientRdv", "partnerCall", "subCall", "agendaEvent"] as const;

/** Plan 27 : « 2026-12-20T09:00 » ou « 2026-12-20 » sans fuseau = heure de Québec (le conteneur est en UTC). */
function isoQuebec(v: unknown): string {
  const t = str(v).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(t);
  if (!m) return t;
  return instantQuebec(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0)).toISOString();
}

const SCHEMA_EVENEMENT_AGENDA = {
  titre: S.texte("Titre (défaut : le libellé du type)"),
  type: S.choix(IDS_TYPES_AGENDA, `Type : ${TYPES_EVENEMENT_AGENDA.map((t) => `${t.id} = ${t.label}${t.bloque ? " (bloque les créneaux par défaut)" : ""}`).join(" ; ")}`),
  debut: S.dateHeure("Début, heure de Québec (ex. 2026-12-20T09:00) ; journée entière : la date AAAA-MM-JJ"),
  fin: S.dateHeure("Fin, heure de Québec ; journée entière : le DERNIER jour inclus AAAA-MM-JJ"),
  journeeEntiere: S.bool("Journée(s) entière(s) (congé, vacances)"),
  participantIds: S.liste("Membres de l'équipe concernés (ids) ; vide = TOUTE l'équipe (ex. bureau fermé). Défaut : toi-même"),
  visibilite: S.choix(["EQUIPE", "PRIVE", "BUREAU"], "EQUIPE (défaut, tout le monde voit) ; PRIVE (les autres voient « Occupé ») ; BUREAU (invisible aux comptes terrain)"),
  bloqueDispos: S.bool("Retire ces heures des créneaux proposés aux clients (défaut selon le type)"),
  adresse: S.texte("Lieu (facultatif) : le temps de route est alors compté"),
  notes: S.texte("Notes"),
  recFreq: S.choix(FREQUENCES_AGENDA.map((f) => f.id).filter(Boolean), "Répétition : JOUR, SEMAINE ou MOIS (absent = une seule fois)"),
  recJours: { type: "array", items: { type: "number" }, description: "SEMAINE : jours (0 = dimanche … 6 = samedi) ; défaut : le jour du début" },
  recFin: S.date("Dernier jour de la répétition AAAA-MM-JJ (absent = sans fin)"),
  leadId: S.id("Lead lié (facultatif)"),
  clientId: S.id("Client lié (facultatif)"),
  projectId: S.id("Projet lié (facultatif)"),
};

/** Arguments MCP → données du formulaire (journée entière : la fin donnée est le dernier jour inclus). */
function donneesAgenda(a: Record<string, unknown>, moi: string | null): DonneesEvenementAgenda {
  const journee = booleen(a.journeeEntiere);
  const debut = isoQuebec(a.debut);
  let fin = isoQuebec(a.fin || a.debut);
  if (journee) fin = new Date(new Date(fin).getTime() + 86_400_000).toISOString();
  return {
    titre: strOu(a.titre),
    type: str(a.type) || "INDISPONIBLE",
    debut,
    fin,
    journeeEntiere: journee,
    notes: strOu(a.notes) ?? null,
    adresse: strOu(a.adresse) ?? null,
    visibilite: strOu(a.visibilite),
    bloqueDispos: a.bloqueDispos === undefined ? undefined : booleen(a.bloqueDispos),
    participantIds: Array.isArray(a.participantIds) ? a.participantIds.map(str).filter(Boolean) : moi ? [moi] : [],
    recFreq: strOu(a.recFreq) ?? null,
    recJours: Array.isArray(a.recJours) ? a.recJours.map((j) => nombre(j)).filter((j): j is number => j !== undefined) : [],
    recFin: strOu(a.recFin) ?? null,
    leadId: strOu(a.leadId) ?? null,
    clientId: strOu(a.clientId) ?? null,
    projectId: strOu(a.projectId) ?? null,
  };
}

const ROLES_AGENDA = ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET", "FIELD"] as const;

/** Noms des personnes (id → nom) pour des réponses lisibles. */
async function nomsDe(ids: (string | null)[]): Promise<Map<string, string>> {
  const uniques = [...new Set(ids.filter((x): x is string => !!x))];
  if (!uniques.length) return new Map();
  const { db, orgId } = await prismaOrg();
  // Table de plateforme : seulement les membres de l'entreprise courante.
  const users = await db.user.findMany({ where: { id: { in: uniques }, ...membreDe(orgId) }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name ?? u.id]));
}

/** Fenêtre [début, fin] à partir de « du » (défaut maintenant) et d'un nombre de jours borné. */
function fenetre(a: Record<string, unknown>, defautJours: number, maxJours: number): { debut: Date; fin: Date } {
  const du = strOu(a.du) ? new Date(str(a.du)) : new Date();
  const debut = Number.isNaN(du.getTime()) ? new Date() : du;
  const jours = Math.min(maxJours, Math.max(1, nombre(a.jours) ?? defautJours));
  return { debut, fin: new Date(debut.getTime() + jours * JOUR) };
}

export const ACTIONS_AGENDA: ActionMcp[] = [
  {
    nom: "agenda.reglagesIaLeads",
    module: "agenda",
    categorie: "lecture",
    description:
      "Réglages de l'IA qui contacte les nouveaux leads (Réglages → Disponibilités) : objectif (visite à domicile, appel téléphonique de 15 min, ou au choix du client) appliqué aux textos et aux messages privés Messenger/Instagram, délais des rappels automatiques (texto + courriel) envoyés au client avant une visite et avant un appel, en heures, et vidéo « Préparer notre première rencontre » jointe au premier rappel d'une première visite.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const [objectif, visite, appel, docs] = await Promise.all([lireObjectifIa(), lireHeuresRappel("visite"), lireHeuresRappel("appel"), documentsVideo()]);
      return {
        objectif,
        objectifs: OBJECTIFS,
        rappelsHeuresAvant: { visite, appel },
        videoPremiereRencontre: { video: docs.video ? { id: docs.video.id, nom: docs.video.nom } : null, image: docs.poster ? { id: docs.poster.id, nom: docs.poster.nom } : null },
      };
    },
  },
  {
    nom: "agenda.enregistrerObjectifIa",
    module: "agenda",
    categorie: "interne",
    description:
      "Change l'objectif de l'IA qui contacte les nouveaux leads : « visite » (propose seulement la visite gratuite à domicile), « appel » (propose un appel de 15 min) ou « choix » (visite en premier, appel si le client préfère). S'applique aux textos de Alex et à l'agent Messenger/Instagram (consigne repoussée à ChatbotX). Aucun message envoyé.",
    schema: { type: "object", properties: { objectif: S.choix(["visite", "appel", "choix"], "Objectif") }, required: ["objectif"] },
    appeler: (a) => enregistrerObjectifIa(str(a.objectif)),
  },
  {
    nom: "agenda.enregistrerRappelsRdv",
    module: "agenda",
    categorie: "interne",
    description:
      "Choisit quand partent les rappels automatiques (texto + courriel) au client avant une visite ou avant un appel : liste d'heures avant le rendez-vous (ex. [24, 2] ; 0.5 = 30 min ; 4 rappels max ; liste vide = aucun rappel). S'applique aux rendez-vous pris ou déplacés ensuite.",
    schema: {
      type: "object",
      properties: {
        type: S.choix(["visite", "appel"], "Type de rendez-vous"),
        heures: { type: "array", items: { type: "number" }, description: "Heures avant le rendez-vous (ex. [24, 2])" },
      },
      required: ["type", "heures"],
    },
    appeler: (a) => enregistrerRappelsRdv(str(a.type), Array.isArray(a.heures) ? a.heures.map(Number) : []),
  },
  {
    nom: "agenda.enregistrerVideoRencontre",
    module: "agenda",
    categorie: "interne",
    description:
      "Choisit la vidéo « Préparer notre première rencontre » : son lien part dans le rappel le plus tôt (24 h avant par défaut) d'une PREMIÈRE visite de lead, sur le canal principal du client seulement (texto ou courriel). videoId = id d'un document vidéo de Fichiers (vide = plus de vidéo) ; posterId = id d'une image d'aperçu (facultatif). S'applique aux rendez-vous pris ou déplacés ensuite.",
    schema: {
      type: "object",
      properties: {
        videoId: S.texte("Id du document vidéo (vide = retirer)"),
        posterId: S.texte("Id de l'image d'aperçu (facultatif)"),
      },
      required: ["videoId"],
    },
    appeler: (a) => enregistrerVideoRencontre(str(a.videoId), str(a.posterId)),
  },
  {
    nom: "agenda.vuesVideoRencontre",
    module: "agenda",
    categorie: "lecture",
    description: "Combien de fois un lead a regardé ses vidéos (« Préparer notre première rencontre » et vidéothèque), quand, sur quel appareil, jusqu'où (progression en %) et quelle vidéo (titre).",
    schema: { type: "object", properties: { leadId: S.texte("Id du lead") }, required: ["leadId"] },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const leadId = str(a.leadId);
      const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, select: { id: true } });
      if (!lead) return { ok: false, error: "Lead introuvable" };
      return resumeVues(leadId);
    },
  },
  // ── Vidéothèque (2026-11-30, lib/videotheque) ─────────────────────────────
  {
    nom: "agenda.videotheque",
    outil: "videotheque_voir",
    module: "agenda",
    categorie: "lecture",
    description:
      "Vidéothèque de l'entreprise (Réglages → Disponibilités) : pour chaque moment (AVANT_RENCONTRE = joint au rappel de 24 h d'une première visite ; AVANT_TRAVAUX = X jours ouvrables avant le début prévu du projet ; APRES_TRAVAUX = quand le projet passe à « Terminé ») et chaque type de projet (INTERIEUR ; EXTERIEUR = terrassement / extérieur), la vidéo envoyée au client : document de Fichiers ou lien, titre, active ou non. Case vide ou inactive = rien n'est envoyé. Type inconnu = INTERIEUR. Pour chaque case : durée et dimensions de la vidéo, envois et visionnement moyen (%) des 90 derniers jours. Changer une case : videotheque_placer ; versions précédentes : videotheque_historique.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const [vt, stats] = await Promise.all([lireVideothequeOrg(), statsCasesOrg()]);
      const ids = [...new Set(Object.values(vt.cases).flatMap((c) => [c?.documentId, c?.posterId]).filter((x): x is string => !!x))];
      const docs = ids.length ? await (await prismaOrg()).db.document.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true } }) : [];
      const nom = new Map(docs.map((d) => [d.id, d.nom]));
      const videos = [...new Set(Object.values(vt.cases).map((c) => c?.documentId).filter((x): x is string => !!x && nom.has(x)))];
      const infos = new Map(await Promise.all(videos.map(async (id) => [id, await infosVideoDocument(id)] as const)));
      return {
        joursAvantDebut: vt.joursAvantDebut,
        joursApresFin: vt.joursApresFin,
        cases: MOMENTS_VIDEO.flatMap((m) =>
          TYPES_PROJET_VIDEO.map((t) => {
            const c = vt.cases[cleCase(m, t)];
            const st = stats[cleCase(m, t)];
            const iv = c?.documentId ? infos.get(c.documentId) : null;
            return {
              moment: m, momentLibelle: LIBELLE_MOMENT[m], type: t, typeLibelle: LIBELLE_TYPE[t],
              actif: !!c?.actif, titre: c?.titre ?? null,
              video: c?.documentId ? { documentId: c.documentId, nom: nom.get(c.documentId) ?? "(fichier introuvable)", dureeSecondes: iv?.duree ?? null, dimensions: iv ? `${iv.largeur}x${iv.hauteur}` : null } : null,
              lien: c?.url ?? null,
              image: c?.posterId ? { documentId: c.posterId, nom: nom.get(c.posterId) ?? "(fichier introuvable)" } : null,
              envois90j: st?.envois ?? 0, vus90j: st?.vus ?? 0, visionnementMoyenPct90j: st?.progressionMoyenne ?? 0,
            };
          }),
        ),
      };
    },
  },
  {
    nom: "agenda.enregistrerCaseVideo",
    outil: "videotheque_placer",
    module: "agenda",
    categorie: "interne",
    description:
      "Place, remplace ou retire la vidéo d'UNE case de la vidéothèque (moment × type de projet) : documentId = vidéo de Fichiers (prioritaire ; voir fichier_televerser_preparer pour en téléverser une) OU url = lien https externe (YouTube…), posterId = image d'aperçu facultative (Fichiers), titre montré au client, actif. Les champs non fournis sont relus et gardés ; documentId et url vides = case vidée. N'ENVOIE RIEN ; l'ancienne valeur va dans l'historique (videotheque_historique / videotheque_restaurer) et dans le journal. S'applique aux envois suivants (rappels, passages du jour). Avant d'activer une case : video_apercu_envoi sur un vrai dossier.",
    schema: {
      type: "object",
      properties: {
        moment: S.choix(MOMENTS_VIDEO, "Moment"),
        type: S.choix(TYPES_PROJET_VIDEO, "Type de projet"),
        documentId: S.texte("Id du document vidéo de Fichiers (vide = aucun)"),
        url: S.texte("Lien https externe (si aucun document)"),
        posterId: S.texte("Id de l'image d'aperçu (facultatif)"),
        titre: S.texte("Titre montré au client"),
        actif: S.bool("Case active (la vidéo part)"),
      },
      required: ["moment", "type"],
    },
    appeler: async (a) => {
      const vt = await lireVideothequeOrg();
      const m = str(a.moment) as (typeof MOMENTS_VIDEO)[number];
      const t = str(a.type) as (typeof TYPES_PROJET_VIDEO)[number];
      const c = MOMENTS_VIDEO.includes(m) && TYPES_PROJET_VIDEO.includes(t) ? vt.cases[cleCase(m, t)] : undefined;
      const champ = (k: string, defaut: string | null | undefined) => (a[k] !== undefined ? str(a[k]) : (defaut ?? ""));
      return enregistrerCaseVideo(m, t, {
        documentId: champ("documentId", c?.documentId),
        url: champ("url", c?.url),
        posterId: champ("posterId", c?.posterId),
        titre: champ("titre", c?.titre),
        actif: a.actif !== undefined ? booleen(a.actif) : !!c?.actif,
      });
    },
  },
  {
    nom: "agenda.enregistrerDelaiVideo",
    outil: "videotheque_delai",
    module: "agenda",
    categorie: "interne",
    description:
      "Vidéothèque : délais en jours OUVRABLES. jours = avant le début prévu d'un projet, pour la vidéo « avant les travaux » (0 à 20, défaut 3) ; joursApres = après le passage à « Terminé », pour la vidéo « après les travaux » (0 à 7, défaut 1 ; elle attend aussi que les déficiences soient fermées). Champ absent = gardé. Aucun message envoyé.",
    schema: { type: "object", properties: { jours: S.nombre("Jours ouvrables avant le début (0 à 20)"), joursApres: S.nombre("Jours ouvrables après « Terminé » (0 à 7)") } },
    appeler: async (a) => {
      const vt = await lireVideothequeOrg();
      return enregistrerDelaiVideo(nombre(a.jours) ?? vt.joursAvantDebut, nombre(a.joursApres) ?? null);
    },
  },
  {
    nom: "agenda.historiqueVideotheque",
    outil: "videotheque_historique",
    module: "agenda",
    categorie: "lecture",
    description:
      "Versions précédentes d'une case de la vidéothèque (ou de toutes si moment / type absents), les plus récentes d'abord : id de la version, quand elle a été remplacée, par qui, et la case telle qu'elle était (vidéo, lien, image, titre, active). Remettre une version : videotheque_restaurer.",
    schema: { type: "object", properties: { moment: S.choix(MOMENTS_VIDEO, "Moment (facultatif)"), type: S.choix(TYPES_PROJET_VIDEO, "Type de projet (facultatif)") } },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const h = await lireHistoriqueOrg();
      const m = strOu(a.moment);
      const t = strOu(a.type);
      return {
        cases: MOMENTS_VIDEO.flatMap((mo) => TYPES_PROJET_VIDEO.map((ty) => ({ mo, ty })))
          .filter(({ mo, ty }) => (!m || m === mo) && (!t || t === ty))
          .map(({ mo, ty }) => ({ moment: mo, type: ty, versions: h[cleCase(mo, ty)] ?? [] })),
      };
    },
  },
  {
    nom: "agenda.restaurerCaseVideo",
    outil: "videotheque_restaurer",
    module: "agenda",
    categorie: "interne",
    description:
      "Remet une version précédente d'une case de la vidéothèque (versionId lu dans videotheque_historique). La valeur actuelle part à son tour dans l'historique. N'ENVOIE RIEN ; journalisé.",
    schema: {
      type: "object",
      properties: { moment: S.choix(MOMENTS_VIDEO, "Moment"), type: S.choix(TYPES_PROJET_VIDEO, "Type de projet"), versionId: S.texte("Id de la version (videotheque_historique)") },
      required: ["moment", "type", "versionId"],
    },
    appeler: (a) => restaurerCaseVideo(str(a.moment), str(a.type), str(a.versionId)),
  },
  {
    nom: "agenda.apercuEnvoiVideo",
    outil: "video_apercu_envoi",
    module: "agenda",
    categorie: "lecture",
    description:
      "Aperçu SANS RIEN ENVOYER d'une vidéo pour un projet (projectId) ou un lead (leadId) et un moment : vidéo choisie (même si la case est inactive, pour la vérifier avant de l'activer), type retenu et pourquoi, canal, destinataire, opt-out, texte exact du texto ou du courriel, quand il partirait, et la liste des raisons s'il ne partirait pas (opt-out, déjà envoyée, case inactive, dossier fermé…). type = imposer INTERIEUR / EXTERIEUR ; documentId = une autre vidéo de Fichiers ; forcer = ignorer « déjà envoyée ».",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet (prioritaire sur leadId)"),
        leadId: S.id("Lead (si pas de projet)"),
        moment: S.choix(MOMENTS_VIDEO, "Moment"),
        type: S.choix(TYPES_PROJET_VIDEO, "Type imposé (facultatif)"),
        documentId: S.texte("Autre vidéo de Fichiers (facultatif)"),
        forcer: S.bool("Renvoyer même si déjà envoyée"),
      },
      required: ["moment"],
    },
    appeler: (a) => apercuDepuisArgs(a),
  },
  {
    nom: "agenda.envoyerVideo",
    outil: "video_envoyer",
    module: "agenda",
    categorie: "sortant",
    description:
      "Envoie une vidéo au client d'un projet (projectId) ou à un lead (leadId) sur son canal principal (texto, sinon courriel), texte court signé, jamais de prix. Comme agenda.envoyerVideoMaintenant, avec documentId (envoyer une autre vidéo de Fichiers que celle de la case) et forcer (renvoyer une vidéo déjà partie ; sinon refusé). La demande d'approbation contient l'aperçu complet (video_apercu_envoi) ; refusée tout de suite si l'aperçu dit qu'elle ne partirait pas. Entre 20 h et 9 h, l'envoi est reporté au prochain 9 h.",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet (prioritaire sur leadId)"),
        leadId: S.id("Lead (si pas de projet)"),
        moment: S.choix(MOMENTS_VIDEO, "Moment de la vidéo"),
        type: S.choix(TYPES_PROJET_VIDEO, "Type imposé (facultatif)"),
        documentId: S.texte("Autre vidéo de Fichiers (facultatif)"),
        forcer: S.bool("Renvoyer même si déjà envoyée"),
      },
      required: ["moment"],
    },
    apercuApprobation: async (a) => {
      const r = await apercuDepuisArgs(a);
      if (r.ok && !r.partira) return { ok: false, error: `Cette vidéo ne partirait pas : ${r.raisons.join(" ")}`, apercu: r };
      return r;
    },
    appeler: (a) =>
      envoyerVideoDossier({ projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null }, str(a.moment), {
        type: strOu(a.type) ?? null,
        documentId: strOu(a.documentId) ?? null,
        forcer: booleen(a.forcer),
      }),
  },
  {
    nom: "agenda.enregistrerMessagesVideo",
    outil: "videotheque_messages",
    module: "agenda",
    categorie: "interne",
    description:
      "Lit ou modifie les textes des vidéos de projet (AVANT_TRAVAUX, APRES_TRAVAUX ; « avant la rencontre » garde son texte). Sans argument : textes actuels et textes par défaut. Variables : {prenom}, {lien} (OBLIGATOIRE : la page de la vidéo), {signature} (« Exemple »). Le courriel reprend le même texte (objet « Votre projet avec {entreprise} », image d'aperçu). Tout texte avec un montant ($, dollars…) est REFUSÉ. Texte vide = retour au défaut. N'envoie rien.",
    schema: { type: "object", properties: { AVANT_TRAVAUX: S.texte("Texte « avant les travaux »"), APRES_TRAVAUX: S.texte("Texte « après les travaux »") } },
    appeler: async (a) => {
      const textes = Object.fromEntries(MOMENTS_MESSAGES.filter((m) => a[m] !== undefined).map((m) => [m, a[m] === null ? null : str(a[m])]));
      if (!Object.keys(textes).length) {
        await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
        return { textes: await lireMessagesOrg(), parDefaut: MESSAGES_DEFAUT };
      }
      const r = await enregistrerMessagesVideo(textes);
      return r.ok ? { ...r, textes: await lireMessagesOrg() } : r;
    },
  },
  {
    nom: "agenda.reglerVideosDossier",
    outil: "video_dossier_regler",
    module: "agenda",
    categorie: "interne",
    description:
      "Réglage vidéo d'un dossier : videosAuto (false = AUCUNE vidéo automatique pour ce client, quel que soit le moment ; l'envoi manuel par video_envoyer reste possible avec l'approbation) et typeForce (INTERIEUR, EXTERIEUR, ou \"\" pour revenir au type déduit du dossier). Projet : videosAuto va sur le CLIENT du projet, le type sur le projet. Lead : les deux sur le lead (repris par le client à la conversion). N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet (prioritaire sur leadId)"),
        leadId: S.id("Lead"),
        videosAuto: S.bool("Vidéos automatiques (oui / non)"),
        typeForce: S.texte("INTERIEUR, EXTERIEUR ou vide (déduit)"),
      },
    },
    appeler: (a) =>
      reglerVideosDossier(
        { projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null },
        { videosAuto: a.videosAuto === undefined ? null : booleen(a.videosAuto), typeForce: a.typeForce === undefined ? undefined : str(a.typeForce) },
      ),
  },
  {
    nom: "agenda.envoyerVideoMaintenant",
    module: "agenda",
    categorie: "sortant",
    description:
      "Envoie TOUT DE SUITE au client une vidéo de la vidéothèque (moment + type ; type vide = celui du dossier, inconnu = INTERIEUR) : au client du projet (projectId) ou au lead (leadId), sur son canal principal (texto, sinon courriel), texte court signé, jamais de prix. Entre 20 h et 9 h, l'envoi est reporté au prochain 9 h. Voir agenda.videosDossier pour ce qui est déjà parti.",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet (prioritaire sur leadId)"),
        leadId: S.id("Lead (si pas de projet)"),
        moment: S.choix(MOMENTS_VIDEO, "Moment de la vidéo à envoyer"),
        type: S.choix(TYPES_PROJET_VIDEO, "Type de projet (facultatif)"),
      },
      required: ["moment"],
    },
    appeler: (a) => envoyerVideoMaintenant({ projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null }, str(a.moment), str(a.type)),
  },
  {
    nom: "agenda.videosDossier",
    outil: "videos_dossier",
    module: "agenda",
    categorie: "lecture",
    description:
      "Vidéos de la vidéothèque d'un projet (projectId) ou d'un lead (leadId) : type retenu (intérieur / terrassement), vidéos déjà parties (titre, canal, statut, vues, progression %) et celles qui partiront (quelle vidéo, quand).",
    schema: { type: "object", properties: { projectId: S.id("Projet"), leadId: S.id("Lead") } },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const projectId = strOu(a.projectId);
      const leadId = projectId ? undefined : strOu(a.leadId);
      if (!projectId && !leadId) return { ok: false, error: "projectId ou leadId requis" };
      const db = (await prismaOrg()).db;
      const existe = projectId ? await db.project.findUnique({ where: { id: projectId }, select: { id: true } }) : await db.lead.findUnique({ where: { id: leadId as string }, select: { id: true } });
      if (!existe) return { ok: false, error: projectId ? "Projet introuvable" : "Lead introuvable" };
      return videosDuDossier({ projectId, leadId });
    },
  },
  {
    nom: "agenda.createAppointmentForLead",
    module: "agenda",
    categorie: "interne",
    description:
      "Crée un RDV confirmé pour un lead (visite par défaut, ou appel) : lead passé « RDV booké » (s'il n'est pas déjà plus avancé), date sur la fiche, événement Google Agenda créé, rappels automatiques au client aux délais du type (envoyés plus tard par le répartiteur), tâche « 📅 RDV confirmé ». Refusé si le lead a déjà un RDV à venir (le déplacer avec planification.moveCalendarEvent ou lead_rdv) ; avertissements si hors horaire ou en même temps qu'un autre RDV. Aucun courriel de confirmation. Pour le RDV sur la fiche du lead avec confirmation : leads.updateLeadRdvAvecConfirmation.",
    schema: {
      type: "object",
      properties: {
        leadId: S.id("Lead"),
        dateHeure: S.dateHeure("Début du RDV, heure de Québec (ex. 2026-11-24T14:00)"),
        dureeMin: S.nombre("Durée en minutes (défaut : 30 pour une visite, 15 pour un appel)"),
        adresse: S.texte("Adresse de la visite (facultatif ; défaut : adresse du lead)"),
        type: S.choix(["visite", "appel"], "Type de RDV (défaut visite)"),
      },
      required: ["leadId", "dateHeure"],
    },
    appeler: (a) => createAppointmentForLead(str(a.leadId), str(a.dateHeure), nombre(a.dureeMin) ?? 0, strOu(a.adresse) ?? null, strOu(a.type) ?? "visite"),
  },
  {
    nom: "planification.quickCreateRdv",
    module: "agenda",
    categorie: "interne",
    description: "Création rapide d'un RDV depuis le calendrier de Planification (même effet que agenda.createAppointmentForLead : RDV confirmé, lead passé « RDV booké », événement Google Agenda, rappels planifiés, tâche ; aucun envoi immédiat).",
    schema: {
      type: "object",
      properties: {
        leadId: S.id("Lead"),
        debut: S.dateHeure("Début du RDV, heure de Québec"),
        dureeMin: S.nombre("Durée en minutes (défaut : 30 pour une visite, 15 pour un appel)"),
        adresse: S.texte("Adresse (facultatif)"),
        type: S.choix(["visite", "appel"], "Type de RDV (défaut visite)"),
      },
      required: ["leadId", "debut"],
    },
    appeler: (a) => quickCreateRdv(str(a.leadId), str(a.debut), nombre(a.dureeMin) ?? 0, strOu(a.adresse) ?? null, strOu(a.type) ?? "visite"),
  },
  {
    nom: "planification.moveCalendarEvent",
    module: "agenda",
    outil: "agenda_deplacer",
    categorie: "interne",
    description:
      "Déplace / redimensionne un événement du calendrier (comme le glisser-déposer). type : task (tâche de chantier Gantt, en jours : les tâches qui en dépendent suivent comme dans le Gantt ; le résultat dit combien ont été décalées), appointment (RDV : rappels replanifiés + événement Google Agenda de l'entreprise mis à jour, sa description, son lieu et son titre gardés ; avertissement si hors horaire ou en même temps qu'un autre RDV), leadRdv (ancien RDV de fiche sans rendez-vous : le vrai rendez-vous est créé à la nouvelle heure), clientRdv (RDV de la fiche client, rappels replanifiés), partnerCall (appel partenaire planifié + suivi après l'appel), subCall (appel sous-traitant), agendaEvent (événement d'agenda d'équipe ; dans une série, seule cette occurrence bouge). Aucun message envoyé tout de suite. Les ids viennent de agenda.evenements (type + id).",
    schema: {
      type: "object",
      properties: {
        type: S.choix(TYPES_EVENEMENT, "Type de l'événement"),
        id: S.id("Id de l'objet (tâche, RDV, lead, client, partenaire ou sous-traitant selon le type ; agendaEvent : l'id « id|début » donné par agenda.evenements)"),
        debut: S.dateHeure("Nouveau début"),
        fin: S.dateHeure("Nouvelle fin (après le début)"),
      },
      required: ["type", "id", "debut", "fin"],
    },
    appeler: (a) => moveCalendarEvent(str(a.type) as CalendarEventKind, str(a.id), str(a.debut), str(a.fin)),
  },
  {
    nom: "planification.changerAssigneRdv",
    module: "agenda",
    categorie: "interne",
    description:
      "Change qui va au RDV. source appointment : la personne du RDV lui-même (userId vide = revenir à la personne assignée au lead) ; source leadRdv (ancien RDV de fiche sans rendez-vous) : le rendez-vous est créé à la même heure puis assigné (le lead garde son responsable).",
    schema: {
      type: "object",
      properties: { source: S.choix(["appointment", "leadRdv"], "Type d'événement"), id: S.id("Id du RDV (appointment) ou du lead (leadRdv)"), userId: S.id("Membre de l'équipe ; vide = aucun / hérité") },
      required: ["source", "id"],
    },
    appeler: (a) => changerAssigneRdv(str(a.source), str(a.id), strOu(a.userId) ?? null),
  },
  {
    nom: "agenda.creerEvenement",
    module: "agenda",
    categorie: "interne",
    description:
      "Plan 27 — crée un événement d'agenda d'équipe qui n'est pas un RDV client : indisponibilité, congé, réunion, formation, RDV personnel, travail de bureau, achat / livraison, rappel. S'il bloque les créneaux, l'IA des leads et la réservation en ligne ne proposent plus ces heures (à la personne concernée ; sans participant = toute l'équipe). Rien n'est envoyé ; une personne ajoutée par quelqu'un d'autre le voit marqué « Nouveau ». Seul le bureau (ADMIN / OFFICE / CHARGE_PROJET) peut créer pour d'autres.",
    schema: { type: "object", properties: SCHEMA_EVENEMENT_AGENDA, required: ["type", "debut"] },
    appeler: async (a) => {
      const moi = await exigerRole(...ROLES_AGENDA);
      return creerEvenementAgenda(donneesAgenda(a, moi.id));
    },
  },
  {
    nom: "agenda.modifierEvenement",
    module: "agenda",
    categorie: "interne",
    description:
      "Plan 27 — modifie un événement d'agenda d'équipe (id « id|début » de agenda.evenements, ou l'id seul). Les champs absents gardent leur valeur. portee : serie (défaut ; pour une série, l'heure et la durée s'appliquent à toutes les occurrences) ou occurrence (cette fois-ci seulement : retirée de la série et recréée à part).",
    schema: {
      type: "object",
      properties: { id: S.id("Id de l'événement ou de l'occurrence (« id|début »)"), portee: S.choix(["serie", "occurrence"], "Portée pour une série (défaut serie)"), ...SCHEMA_EVENEMENT_AGENDA },
      required: ["id"],
    },
    appeler: async (a) => {
      await exigerRole(...ROLES_AGENDA);
      const { evenementId, occurrence } = lireIdOccurrence(str(a.id));
      const { db } = await prismaOrg();
      const ev = await db.evenementAgenda.findUnique({ where: { id: evenementId }, include: { participants: { select: { userId: true } } } });
      if (!ev) return { ok: false, error: "Événement introuvable." };
      // Formulaire complet : on part de l'événement (ou de l'occurrence visée) et on fusionne les champs donnés.
      const duree = ev.fin.getTime() - ev.debut.getTime();
      const base = occurrence ?? ev.debut;
      const debutISO = a.debut ? isoQuebec(a.debut) : base.toISOString();
      const finDonnee = a.fin ? isoQuebec(a.fin) : null;
      const journee = a.journeeEntiere === undefined ? ev.journeeEntiere : booleen(a.journeeEntiere);
      const fin = finDonnee ? (journee ? new Date(new Date(finDonnee).getTime() + 86_400_000).toISOString() : finDonnee) : new Date(new Date(debutISO).getTime() + duree).toISOString();
      const d: DonneesEvenementAgenda = {
        titre: strOu(a.titre) ?? ev.titre,
        type: strOu(a.type) ?? ev.type,
        debut: debutISO,
        fin,
        journeeEntiere: journee,
        notes: a.notes === undefined ? ev.notes : strOu(a.notes) ?? null,
        adresse: a.adresse === undefined ? ev.adresse : strOu(a.adresse) ?? null,
        visibilite: strOu(a.visibilite) ?? ev.visibilite,
        bloqueDispos: a.bloqueDispos === undefined ? ev.bloqueDispos : booleen(a.bloqueDispos),
        participantIds: Array.isArray(a.participantIds) ? a.participantIds.map(str).filter(Boolean) : ev.participants.map((p) => p.userId),
        recFreq: a.recFreq === undefined ? ev.recFreq : strOu(a.recFreq) ?? null,
        recJours: Array.isArray(a.recJours) ? a.recJours.map((j) => nombre(j)).filter((j): j is number => j !== undefined) : ev.recJours,
        recFin: a.recFin === undefined ? (ev.recFin ? ev.recFin.toISOString().slice(0, 10) : null) : strOu(a.recFin) ?? null,
        leadId: a.leadId === undefined ? ev.leadId : strOu(a.leadId) ?? null,
        clientId: a.clientId === undefined ? ev.clientId : strOu(a.clientId) ?? null,
        projectId: a.projectId === undefined ? ev.projectId : strOu(a.projectId) ?? null,
      };
      return modifierEvenementAgenda(str(a.id), d, str(a.portee) === "occurrence" ? "occurrence" : "serie", "");
    },
  },
  {
    nom: "agenda.supprimerEvenement",
    module: "agenda",
    categorie: "suppression",
    description: "Plan 27 — supprime un événement d'agenda d'équipe (portee serie, défaut) ou seulement une occurrence d'une série (portee occurrence, id « id|début »).",
    schema: {
      type: "object",
      properties: { id: S.id("Id de l'événement ou de l'occurrence (« id|début »)"), portee: S.choix(["serie", "occurrence"], "Portée (défaut serie)") },
      required: ["id"],
    },
    appeler: (a) => supprimerEvenementAgenda(str(a.id), str(a.portee) === "occurrence" ? "occurrence" : "serie", ""),
  },
  {
    nom: "agenda.deplacerEvenement",
    module: "agenda",
    categorie: "interne",
    description: "Plan 27 — déplace un événement d'agenda d'équipe (comme le glisser-déposer). Dans une série, seule l'occurrence visée (id « id|début ») bouge. journeeEntiere : true = devient journée(s) entière(s) (du premier au dernier jour), false = devient un événement à heures (1 h s'il gardait la durée d'une journée) ; absent = inchangé.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Id « id|début » de agenda.evenements"),
        debut: S.dateHeure("Nouveau début, heure de Québec"),
        fin: S.dateHeure("Nouvelle fin, heure de Québec"),
        journeeEntiere: S.bool("Journée entière (true) ou à heures (false) ; absent = inchangé"),
      },
      required: ["id", "debut", "fin"],
    },
    appeler: (a) => deplacerEvenementAgenda(str(a.id), isoQuebec(a.debut), isoQuebec(a.fin), typeof a.journeeEntiere === "boolean" ? a.journeeEntiere : null),
  },
  {
    nom: "agenda.chercherLeadsRdv",
    module: "agenda",
    categorie: "lecture",
    description: "Cherche un lead pour lui créer un RDV (fenêtre de création rapide du calendrier) : nom, adresse, ville, contact, courriel ou téléphone (tout format) ; leads non archivés, 20 résultats, les plus récents d'abord.",
    schema: { type: "object", properties: { requete: S.texte("Texte cherché (2 caractères au moins)") }, required: ["requete"] },
    appeler: (a) => chercherLeadsRdv(str(a.requete)),
  },
  {
    nom: "agenda.regenererJetonCalendrier",
    module: "agenda",
    categorie: "interne",
    // Casse tous les abonnements existants (iPhone, Google) : L'admin approuve lui-même.
    approbation: true,
    description: "Change l'adresse du flux iCal des RDV (Planification → Agenda, « S'abonner au calendrier ») si elle a fui : l'ancienne adresse cesse aussitôt de fonctionner et chaque agenda abonné doit se réabonner avec la nouvelle. Administrateurs seulement.",
    schema: { type: "object", properties: {} },
    appeler: () => regenererJetonCalendrier(),
  },
  {
    nom: "agenda.evenementsNonVus",
    module: "agenda",
    categorie: "lecture",
    description: "Plan 27 — événements d'agenda où quelqu'un d'autre t'a ajouté et que tu n'as pas encore vus (bandeau « Nouveau » de Planification).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      const moi = await exigerRole(...ROLES_AGENDA);
      return (await evenementsAgendaNonVus(moi.id)).map(({ evenement: e }) => ({ id: e.id, titre: e.titre, type: typeAgenda(e.type).label, debut: e.debut, fin: e.fin, repetition: e.recFreq, par: e.createur?.name ?? null }));
    },
  },
  {
    nom: "agenda.marquerEvenementsVus",
    module: "agenda",
    categorie: "interne",
    description: "Plan 27 — marque comme vus les événements d'agenda où quelqu'un d'autre t'a ajouté (retire le bandeau « Nouveau »).",
    schema: { type: "object", properties: {} },
    appeler: () => marquerEvenementsAgendaVus(),
  },
  {
    nom: "agenda.addAvailabilityRule",
    module: "agenda",
    categorie: "interne",
    description: "Ajoute une plage de disponibilité (heure de Québec) utilisée pour proposer des créneaux aux clients (IA des textos, ChatbotX, réservation en ligne). Avec userId : horaire de travail propre à une personne (s'il existe, il REMPLACE celui de l'entreprise pour les RDV qui lui sont assignés). Refusée si elle chevauche une plage du même jour, de la même personne et du même type (bout à bout permis).",
    schema: {
      type: "object",
      properties: {
        jourSemaine: S.nombre("Jour : 0 = dimanche … 6 = samedi"),
        heureDebut: S.texte("HH:MM"),
        heureFin: S.texte("HH:MM (après le début)"),
        typeRdv: S.choix(["tous", "visite", "appel"], "Type de RDV visé (défaut tous)"),
        userId: S.id("Horaire propre à cette personne (remplace celui de l'entreprise pour elle) ; absent = horaire de l'entreprise"),
      },
      required: ["jourSemaine", "heureDebut", "heureFin"],
    },
    appeler: (a) => addAvailabilityRule(nombre(a.jourSemaine) ?? -1, str(a.heureDebut), str(a.heureFin), str(a.typeRdv) || "tous", strOu(a.userId) ?? ""),
  },
  {
    nom: "agenda.deleteAvailabilityRule",
    module: "agenda",
    categorie: "suppression",
    description: "Supprime définitivement une plage de disponibilité (id de agenda.reglesDisponibilite). Les créneaux proposés aux clients ne l'utiliseront plus.",
    schema: { type: "object", properties: { id: S.id("Plage de disponibilité") }, required: ["id"] },
    appeler: (a) => deleteAvailabilityRule(str(a.id)),
  },
  {
    nom: "planification.enregistrerDeplacements",
    module: "agenda",
    categorie: "interne",
    description:
      "Modifie les réglages des déplacements (adresse du bureau géolocalisée, marge, battement, trajet inconnu, retour au bureau, trafic Google). Seuls les champs fournis changent (les autres sont relus et gardés).",
    schema: {
      type: "object",
      properties: {
        adresseBureau: S.texte("Adresse du bureau (avec ville et code postal)"),
        margeMin: S.nombre("Minutes ajoutées à chaque trajet"),
        tamponMin: S.nombre("Battement minimum entre deux occupations (min)"),
        trajetInconnuMin: S.nombre("Minutes prévues quand le lieu est inconnu"),
        retourBureau: S.bool("Bloc « retour au bureau » après la dernière visite"),
        traficGoogle: S.bool("Temps de route avec le trafic prévu (Google, payant au-delà du plafond)"),
      },
    },
    appeler: async (a) => {
      const c = await lireConfigDeplacements();
      return enregistrerDeplacements({
        adresseBureau: a.adresseBureau !== undefined ? str(a.adresseBureau) : c.adresseBureau,
        margeMin: nombre(a.margeMin) ?? c.margeMin,
        tamponMin: nombre(a.tamponMin) ?? c.tamponMin,
        trajetInconnuMin: nombre(a.trajetInconnuMin) ?? c.trajetInconnuMin,
        retourBureau: a.retourBureau !== undefined ? booleen(a.retourBureau) : c.retourBureau,
        traficGoogle: a.traficGoogle !== undefined ? booleen(a.traficGoogle) : c.traficGoogle,
      });
    },
  },

  // ── Lectures ──────────────────────────────────────────────────────────────
  {
    nom: "agenda.evenements",
    module: "agenda",
    outil: "agenda_a_venir",
    categorie: "lecture",
    description:
      "RDV et événements à venir de l'horaire (Planification) : visites / RDV (Appointment), RDV saisis sur une fiche lead ou client, appels partenaires et sous-traitants planifiés, événements d'agenda d'équipe (agendaEquipe : indisponibilités, congés, réunions… ; privés = « Occupé ») ; tâches de chantier en option. Chaque événement : type + id (pour planification.moveCalendarEvent), début, fin, libellé, type, adresse, téléphone, personne qui y va, statut.",
    schema: {
      type: "object",
      properties: {
        du: S.dateHeure("Début de la période (défaut : maintenant)"),
        jours: S.nombre("Nombre de jours (défaut 7, max 60)"),
        personneId: S.id("Seulement les événements de cette personne (et ceux sans personne précise)"),
        inclureChantiers: S.bool("Inclure les tâches de chantier (Gantt)"),
      },
    },
    appeler: async (a) => {
      const moi = await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const { debut, fin } = fenetre(a, 7, 60);
      const personne = strOu(a.personneId);
      const occupations = (await chargerOccupations(debut, fin, { positions: false }))
        .filter((o) => o.source !== "agendaEvent")
        .filter((o) => o.fin >= debut && o.debut <= fin)
        .filter((o) => !personne || o.personneId === null || o.personneId === personne)
        .slice(0, 50);
      const chantiers = booleen(a.inclureChantiers)
        ? await (await prismaOrg()).db.scheduleTask.findMany({
            where: { dateFin: { gte: debut }, dateDebut: { lte: fin }, ...(personne ? { OR: [{ assignedToUserId: personne }, { assignedToUserId: null }] } : {}) },
            orderBy: { dateDebut: "asc" },
            take: 50,
            select: { id: true, nom: true, dateDebut: true, dateFin: true, assignedToUserId: true, project: { select: { id: true, name: true } } },
          })
        : [];
      // Plan 27 : événements d'agenda d'équipe, selon ce que l'utilisateur du jeton a le droit de voir.
      const agenda = (await evenementsAgendaVisibles(moi, debut, fin))
        .filter((e) => !personne || e.participantIds.length === 0 || e.participantIds.includes(personne))
        .slice(0, 50);
      const noms = await nomsDe([...occupations.map((o) => o.personneId), ...chantiers.map((t) => t.assignedToUserId), ...agenda.flatMap((e) => e.participantIds)]);
      return {
        periode: { du: debut, au: fin },
        agendaEquipe: agenda.map((e) => ({
          type: "agendaEvent",
          id: e.rawId,
          titre: e.titre,
          typeEvenement: e.occupe ? "Occupé (privé)" : typeAgenda(e.type).label,
          debut: e.debut,
          fin: e.fin,
          journeeEntiere: e.journeeEntiere,
          bloqueCreneaux: e.bloqueDispos,
          repetition: e.recFreq,
          adresse: e.adresse,
          notes: e.notes,
          personnes: e.participantIds.length ? e.participantIds.map((id) => noms.get(id) ?? id) : "toute l'équipe",
          modifiable: e.modifiable,
        })),
        evenements: occupations.map((o) => ({
          type: o.source,
          id: o.rawId,
          debut: o.debut,
          fin: o.fin,
          libelle: o.libelle,
          typeRdv: o.typeLibelle,
          enPersonne: o.enPersonne,
          adresse: o.adresse,
          telephone: o.telephone,
          statut: o.statut,
          personne: o.personneId ? noms.get(o.personneId) ?? o.personneId : null,
          fiche: o.href,
        })),
        chantiers: chantiers.map((t) => ({ type: "task", id: t.id, nom: t.nom, projet: t.project.name, projetId: t.project.id, debut: t.dateDebut, fin: t.dateFin, personne: t.assignedToUserId ? noms.get(t.assignedToUserId) ?? null : null })),
      };
    },
  },
  {
    nom: "agenda.creneauxLibres",
    module: "agenda",
    outil: "creneaux_libres",
    categorie: "lecture",
    description:
      "Prochains créneaux libres pour un RDV (même calcul que l'IA des textos et la réservation : règles de disponibilité, RDV existants + 30 min de battement, agenda Google occupé, temps de route depuis le RDV précédent ou le bureau). Ne réserve rien. Rappel : par texto, jamais le jour même et fin max 20 h.",
    schema: {
      type: "object",
      properties: {
        type: S.choix(["visite", "appel"], "Type de RDV (défaut visite)"),
        dureeMin: S.nombre("Durée en minutes (défaut 30)"),
        nombre: S.nombre("Nombre de créneaux (défaut 5, max 15)"),
        joursAVenir: S.nombre("Horizon en jours (défaut 14, max 45)"),
        leadId: S.id("Lead visé : sa personne assignée et son adresse servent au calcul du trajet"),
        adresse: S.texte("Adresse de la visite (prioritaire sur celle du lead)"),
        aPartirDe: S.date("Première date acceptable AAAA-MM-JJ"),
        jours: { type: "array", items: { type: "number" }, description: "Jours permis (0 = dimanche … 6 = samedi)" },
        moments: { type: "array", items: { type: "string", enum: ["matin", "apres-midi", "soir"] }, description: "Moments permis" },
        datesExclues: S.liste("Dates refusées AAAA-MM-JJ"),
        maxParJour: S.nombre("Nombre max de créneaux par jour"),
      },
    },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const filtre: FiltreCreneaux = {};
      if (strOu(a.aPartirDe)) filtre.aPartirDe = str(a.aPartirDe);
      if (Array.isArray(a.jours)) filtre.jours = a.jours.map((j) => nombre(j)).filter((j): j is number => j !== undefined);
      if (Array.isArray(a.moments)) filtre.moments = a.moments.map(str).filter((m): m is MomentJournee => ["matin", "apres-midi", "soir"].includes(m));
      if (Array.isArray(a.datesExclues)) filtre.datesExclues = a.datesExclues.map(str).filter(Boolean);
      if (nombre(a.maxParJour)) filtre.maxParJour = nombre(a.maxParJour);
      const slots = await proposeSlots({
        type: str(a.type) === "appel" ? "appel" : "visite",
        dureeMin: nombre(a.dureeMin) ?? 30,
        count: Math.min(15, Math.max(1, nombre(a.nombre) ?? 5)),
        daysAhead: Math.min(45, Math.max(1, nombre(a.joursAVenir) ?? 14)),
        leadId: strOu(a.leadId),
        adresse: strOu(a.adresse) ?? null,
        filtre,
      });
      return slots.map((s) => ({ debut: s.start, fin: s.end, libelle: formatSlotFr(s) }));
    },
  },
  {
    nom: "agenda.reglesDisponibilite",
    module: "agenda",
    categorie: "lecture",
    description: "Plages de disponibilité (jour 0 = dimanche … 6 = samedi, heures de Québec, type tous / visite / appel ; userId rempli = horaire propre à cette personne, vide = horaire de l'entreprise) et réglages des déplacements (adresse du bureau, marges, trafic).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const [regles, c] = await Promise.all([
        (await prismaOrg()).db.availabilityRule.findMany({ orderBy: [{ jourSemaine: "asc" }, { heureDebut: "asc" }], select: { id: true, jourSemaine: true, heureDebut: true, heureFin: true, typeRdv: true, actif: true, userId: true } }),
        lireConfigDeplacements(),
      ]);
      return {
        regles,
        deplacements: { adresseBureau: c.adresseBureau, bureauGeolocalise: !!c.bureau, margeMin: c.margeMin, tamponMin: c.tamponMin, trajetInconnuMin: c.trajetInconnuMin, retourBureau: c.retourBureau, traficGoogle: c.traficGoogle },
      };
    },
  },
  {
    nom: "agenda.trajets",
    module: "agenda",
    categorie: "lecture",
    description:
      "Trajets planifiés entre les RDV (blocs « déplacement » de Planification) : pour chaque visite, minutes de route prévues (marge comprise), d'où on part (bureau ou RDV précédent), minutes qui manquent si c'est trop serré, et retours au bureau. Temps de route OSRM (gratuit) ou Google avec trafic si activé (plafond mensuel).",
    schema: {
      type: "object",
      properties: { du: S.dateHeure("Début de la période (défaut : maintenant)"), jours: S.nombre("Nombre de jours (défaut 3, max 14)"), personneId: S.id("Seulement cette personne") },
    },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const { debut, fin } = fenetre(a, 3, 14);
      const [occupations, config] = await Promise.all([chargerOccupations(debut, fin), lireConfigDeplacements()]);
      const blocs = await calculerBlocs(occupations, config, trajeteur({ trafic: config.traficGoogle }));
      const parId = new Map(occupations.map((o) => [o.id, o]));
      const personne = strOu(a.personneId);
      const choisis = blocs.filter((b) => b.fin >= debut && b.debut <= fin && (!personne || b.personneId === personne)).slice(0, 50);
      const noms = await nomsDe(choisis.map((b) => b.personneId));
      return {
        bureauConfigure: !!config.bureau,
        trajets: choisis.map((b) => {
          const o = parId.get(b.occupationId);
          return {
            debut: b.debut,
            fin: b.fin,
            minutes: b.minutes,
            manqueMin: b.manqueMin,
            retourAuBureau: b.retour,
            depuis: b.depuis.type === "rdv" ? b.depuis.libelle : b.depuis.type,
            versRdv: o ? { type: o.source, id: o.rawId, libelle: o.libelle, debut: o.debut, adresse: o.adresse } : null,
            personne: b.personneId ? noms.get(b.personneId) ?? b.personneId : null,
          };
        }),
      };
    },
  },
];
