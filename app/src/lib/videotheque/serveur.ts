/**
 * Vidéothèque — partie SERVEUR (organisation active : prismaOrg / reglagesOrg). Voir modele.ts pour les règles.
 *
 *  - lireVideothequeOrg / ecrireVideothequeOrg : réglage `videotheque` (JSON). L'écriture garde aussi les anciennes clés
 *    du plan 21 (`rencontre:video` / `rencontre:poster`) alignées sur la case « avant la rencontre » (liens déjà envoyés).
 *  - typeDuLead / typeDuProjet : intérieur ou terrassement (typeDepuis, modele.ts).
 *  - envoyerVideo : UN envoi au client sur son canal principal (texto, sinon courriel), tracé dans EnvoiVideo, journalisé
 *    dans la conversation du lead (LeadMessage) et/ou l'historique du projet (Activity). Clé `cleAuto` = une seule fois.
 *  - preparerVideoRappel : vidéo « avant la rencontre » jointe au rappel de 24 h (lib/jobs/rappels.ts).
 *  - planifierVideosProjets / traiterVideosProjets : passage quotidien (jours ouvrables, 9 h à 20 h, heure de Québec)
 *    qui envoie « avant les travaux » et « après les travaux ».
 *  - enregistrerVueEnvoi / avancerVueEnvoi : lectures de la page publique /rencontre/v/<id>/<sig>.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { getIdentite } from "@/lib/organisation/parametres";
import { ignorerErreur, journal } from "@/lib/journal";
import { dansHeuresSilence, heureQuebec } from "@/lib/heures-silence";
import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";
import { jourQuebec, plusJours, versJour } from "@/lib/projects/calendrier";
import { appareilDe, CLE_POSTER, CLE_VIDEO, canalPrincipal, choisirCanalPrincipal, lireReglageVideo, type CanalPrincipal } from "@/lib/rencontre/video";
import {
  CLE_VIDEOTHEQUE,
  HEURE_DEBUT_ENVOI,
  HEURE_FIN_ENVOI,
  MOMENTS_VIDEO,
  TYPES_PROJET_VIDEO,
  apresTravauxPret,
  ATTENTE_DEFICIENCES_JOURS,
  CLE_MESSAGES_VIDEOTHEQUE,
  cleAutoLead,
  lireMessages,
  type MessagesVideotheque,
  avantTravauxDu,
  caseEnvoyable,
  choisirCase,
  cleAutoProjet,
  cleCase,
  lireVideotheque,
  typeDepuis,
  typeExplique,
  type CaseVideo,
  type MomentVideo,
  type TypeProjetVideo,
  type Videotheque,
  TITRE_DEFAUT,
  CLE_HISTORIQUE_VIDEOTHEQUE,
  lireHistorique,
  statsCase,
  type CleCase,
  type HistoriqueVideotheque,
  type StatsCase,
} from "./modele";
import { textesVideo } from "./textes";
import { urlApp } from "@/lib/config/url-app";

export const TYPE_JOB_VIDEOS_PROJETS = "VIDEOS_PROJETS";
export const TYPE_JOB_ENVOI_VIDEO = "ENVOI_VIDEO";

// --- Réglage ----------------------------------------------------------------------------------------------------

export async function lireVideothequeOrg(): Promise<Videotheque> {
  const r = await reglagesOrg();
  const json = await r.lire(CLE_VIDEOTHEQUE).catch(() => null);
  return lireVideotheque(json, json ? undefined : await lireReglageVideo());
}

export async function ecrireVideothequeOrg(vt: Videotheque): Promise<void> {
  const r = await reglagesOrg();
  await r.ecrire(CLE_VIDEOTHEQUE, JSON.stringify(vt));
  // Liens /rencontre/<lead>/<sig> déjà envoyés (plan 21) : ils servent l'ancienne clé → on la garde alignée.
  const ref = [vt.cases[cleCase("AVANT_RENCONTRE", "INTERIEUR")], vt.cases[cleCase("AVANT_RENCONTRE", "EXTERIEUR")]].find((c) => caseEnvoyable(c) && c.documentId);
  await r.ecrire(CLE_VIDEO, ref?.documentId ?? "");
  await r.ecrire(CLE_POSTER, ref?.posterId ?? "");
}

/** Le document existe dans l'organisation et a le bon type (« video/ » ou « image/ »). */
export async function documentDuType(id: string, prefixe: "video/" | "image/"): Promise<{ id: string; cheminFichier: string; type: string | null; nom: string } | null> {
  const d = await (await prismaOrg()).db.document.findUnique({ where: { id }, select: { id: true, cheminFichier: true, type: true, nom: true } });
  return d && (d.type ?? "").startsWith(prefixe) ? d : null;
}

// --- Lien signé de l'envoi --------------------------------------------------------------------------------------

function signer(envoiId: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`video:${envoiId}`).digest("hex").slice(0, 24);
}

export function lienEnvoiValide(envoiId: string, sig: string): boolean {
  const attendu = Buffer.from(signer(envoiId));
  const recu = Buffer.from(sig ?? "");
  return Boolean(process.env.AUTH_SECRET) && attendu.length === recu.length && timingSafeEqual(attendu, recu);
}

const base = () => urlApp();
export const lienEnvoi = (envoiId: string) => `${base()}/rencontre/v/${envoiId}/${signer(envoiId)}`;
export const lienPosterEnvoi = (envoiId: string) => `${base()}/api/public/rencontre/v/${envoiId}/${signer(envoiId)}/poster`;

// --- Intérieur ou terrassement ----------------------------------------------------------------------------------

type Typage = { typeSoumission: string | null; signedAt?: Date | null; createdAt: Date };

/** Soumission (ou estimation) typée la plus pertinente : signée d'abord, puis la plus récente ; null ignorées. */
function typeSoumissionDe(liste: Typage[]): string | null {
  const types = liste.filter((q) => q.typeSoumission);
  types.sort((a, b) => Number(!!b.signedAt) - Number(!!a.signedAt) || b.createdAt.getTime() - a.createdAt.getTime());
  return types[0]?.typeSoumission ?? null;
}

export async function typeDuLead(leadId: string): Promise<TypeProjetVideo | null> {
  return typeDepuis(await entreesTypeLead(leadId));
}

async function entreesTypeLead(leadId: string) {
  const db = (await prismaOrg()).db;
  const [lead, quotes, estimations] = await Promise.all([
    db.lead.findUnique({ where: { id: leadId }, select: { typeVideoForce: true, categorieTravaux: { select: { code: true } } } }),
    db.quote.findMany({ where: { leadId, brouillonAnnuleLe: null }, select: { typeSoumission: true, signedAt: true, createdAt: true }, take: 20 }),
    db.estimate.findMany({ where: { leadId }, select: { typeSoumission: true, createdAt: true }, take: 20 }),
  ]);
  return { typeForce: lead?.typeVideoForce ?? null, typeSoumission: typeSoumissionDe([...quotes, ...estimations]), categorieCode: lead?.categorieTravaux?.code ?? null };
}

export async function typeDuProjet(projectId: string): Promise<TypeProjetVideo | null> {
  const e = await entreesTypeProjet(projectId);
  return e ? typeDepuis(e) : null;
}

/** Type d'un dossier et la source qui l'a décidé (aperçu d'envoi). */
export async function typeExpliqueDuDossier(cible: { leadId?: string | null; projectId?: string | null }): Promise<{ type: TypeProjetVideo | null; raison: string }> {
  const e = cible.projectId ? await entreesTypeProjet(cible.projectId) : cible.leadId ? await entreesTypeLead(cible.leadId) : null;
  return typeExplique(e ?? {});
}

async function entreesTypeProjet(projectId: string) {
  const db = (await prismaOrg()).db;
  const p = await db.project.findUnique({ where: { id: projectId }, select: { secteur: true, leadId: true, typeVideoForce: true, lead: { select: { typeVideoForce: true, categorieTravaux: { select: { code: true } } } } } });
  if (!p) return null;
  const quotes = await db.quote.findMany({ where: { projectId, brouillonAnnuleLe: null }, select: { id: true, typeSoumission: true, signedAt: true, createdAt: true }, take: 20 });
  const estimations = quotes.length ? await db.estimate.findMany({ where: { quoteId: { in: quotes.map((q) => q.id) } }, select: { typeSoumission: true, createdAt: true, quoteId: true } }) : [];
  // L'estimation (choisie dans l'estimateur) passe avant le gabarit de la soumission (même ordre que lib/projects/start.ts).
  const signee = quotes.find((q) => q.signedAt);
  const estSignee = signee ? estimations.find((e) => e.quoteId === signee.id)?.typeSoumission : null;
  return {
    typeForce: p.typeVideoForce ?? p.lead?.typeVideoForce ?? null,
    typeSoumission: estSignee ?? typeSoumissionDe([...quotes, ...estimations]),
    categorieCode: p.lead?.categorieTravaux?.code ?? null,
    secteur: p.secteur,
  };
}

// --- Destinataire -----------------------------------------------------------------------------------------------

interface Dossier {
  leadId: string | null;
  projectId: string | null;
  prenom: string;
  nom: string;
  phone: string | null;
  email: string | null;
  chatGuid: string | null;
  canal: CanalPrincipal | null;
  /** Raison pour laquelle rien ne peut partir (projet annulé, client désabonné…). */
  refus: string | null;
}

const prenomDe = (nom: string | null | undefined) => (nom ?? "").trim().split(/\s+/)[0] || "";

async function chargerDossier(cible: { leadId?: string | null; projectId?: string | null }): Promise<Dossier | null> {
  const db = (await prismaOrg()).db;
  if (cible.projectId) {
    const p = await db.project.findUnique({
      where: { id: cible.projectId },
      select: {
        id: true, status: true, archivedAt: true, leadId: true,
        client: { select: { name: true, phone: true, email: true, emailOptOut: true, contacts: { orderBy: { ordre: "asc" }, take: 1, select: { nom: true, telephone: true, email: true } } } },
        lead: { select: { id: true, optOut: true, chatGuid: true, phone: true, contacts: { orderBy: { ordre: "asc" }, take: 1, select: { nom: true, telephone: true, email: true } } } },
      },
    });
    if (!p) return null;
    const c = p.client;
    const sansTexto = !!p.lead?.optOut;
    const phone = sansTexto ? null : (c.phone ?? c.contacts[0]?.telephone ?? p.lead?.phone ?? p.lead?.contacts[0]?.telephone ?? null);
    const email = c.emailOptOut ? null : (c.email ?? c.contacts[0]?.email ?? p.lead?.contacts[0]?.email ?? null);
    const canal = p.leadId ? await canalPrincipal(p.leadId, phone, email) : choisirCanalPrincipal(null, phone, email);
    const nom = c.contacts[0]?.nom || c.name;
    const refus = p.archivedAt ? "Ce projet est archivé." : p.status === "ANNULE" ? "Ce projet est annulé." : !canal ? "Aucun moyen de joindre ce client (téléphone ou courriel)." : null;
    return { leadId: p.leadId, projectId: p.id, prenom: prenomDe(nom), nom, phone, email, chatGuid: p.lead?.chatGuid ?? null, canal, refus };
  }
  if (!cible.leadId) return null;
  const lead = await db.lead.findUnique({
    where: { id: cible.leadId },
    select: { id: true, title: true, phone: true, optOut: true, chatGuid: true, archivedAt: true, contacts: { orderBy: { ordre: "asc" }, take: 1, select: { nom: true, telephone: true, email: true } } },
  });
  if (!lead) return null;
  const phone = lead.phone ?? lead.contacts[0]?.telephone ?? null;
  const email = lead.contacts[0]?.email ?? null;
  const canal = await canalPrincipal(lead.id, phone, email);
  const nom = lead.contacts[0]?.nom || lead.title;
  const refus = lead.archivedAt ? "Ce lead est archivé." : lead.optOut ? "Cette personne ne veut plus recevoir de messages." : !canal ? "Aucun moyen de joindre ce lead (téléphone ou courriel)." : null;
  return { leadId: lead.id, projectId: null, prenom: prenomDe(nom), nom, phone, email, chatGuid: lead.chatGuid, canal, refus };
}

// --- Phase 3 VID : textes, réglage par dossier, tâches -----------------------------------------------------------

export async function lireMessagesOrg(): Promise<MessagesVideotheque> {
  return lireMessages(await (await reglagesOrg()).lire(CLE_MESSAGES_VIDEOTHEQUE).catch(() => null));
}

export async function ecrireMessagesOrg(m: MessagesVideotheque): Promise<void> {
  await (await reglagesOrg()).ecrire(CLE_MESSAGES_VIDEOTHEQUE, JSON.stringify(m));
}

/**
 * Raison pour laquelle AUCUNE vidéo AUTOMATIQUE ne part pour ce dossier (null = permis) : `videosAuto` à non sur le
 * client ou sur le lead, ou STOP par texto (`Lead.optOut`, qui bloque aussi le courriel pour les envois automatiques).
 * L'envoi manuel (video_envoyer, approbation de l'admin) reste possible ; l'aperçu l'affiche.
 */
export async function autoBloque(cible: { leadId?: string | null; projectId?: string | null }): Promise<string | null> {
  const { db } = await prismaOrg();
  let client: { videosAuto: boolean } | null = null;
  let lead: { videosAuto: boolean; optOut: boolean; client: { videosAuto: boolean } | null } | null = null;
  if (cible.projectId) {
    const p = await db.project.findUnique({ where: { id: cible.projectId }, select: { client: { select: { videosAuto: true } }, lead: { select: { videosAuto: true, optOut: true, client: { select: { videosAuto: true } } } } } });
    client = p?.client ?? null;
    lead = p?.lead ?? null;
  } else if (cible.leadId) {
    lead = await db.lead.findUnique({ where: { id: cible.leadId }, select: { videosAuto: true, optOut: true, client: { select: { videosAuto: true } } } });
    client = lead?.client ?? null;
  }
  if (client && !client.videosAuto) return "Vidéos automatiques désactivées pour ce client.";
  if (lead && !lead.videosAuto) return "Vidéos automatiques désactivées pour ce lead.";
  if (lead?.optOut) return "Cette personne a demandé de ne plus recevoir de messages (STOP).";
  return null;
}

/** Tâche pour l'admin, une seule par clé (`Todo.origine` VIDEOTHEQUE + `sourceRef`), tant qu'elle n'est pas faite. */
async function tacheVideo(cible: { leadId?: string | null; projectId?: string | null }, cle: string, titre: string, description: string): Promise<void> {
  const { db, orgId } = await prismaOrg();
  const deja = await db.todo.findFirst({ where: { origine: "VIDEOTHEQUE", sourceRef: cle }, select: { id: true } });
  if (deja) return;
  await db.todo.create({
    data: { organizationId: orgId, titre: titre.slice(0, 100), description, priorite: "NORMALE", statut: "A_FAIRE", origine: "VIDEOTHEQUE", sourceRef: cle, projectId: cible.projectId ?? null, leadId: cible.projectId ? null : (cible.leadId ?? null) },
  });
}

/** Type inconnu au moment d'un envoi automatique : INTERIEUR, et une tâche « vérifier avant l'envoi » (une par dossier). */
async function signalerTypeInconnu(cible: { leadId?: string | null; projectId?: string | null }): Promise<void> {
  const cle = cible.projectId ? `type-inconnu:projet:${cible.projectId}` : `type-inconnu:lead:${cible.leadId}`;
  await tacheVideo(cible, cle, "Type de projet inconnu, vérifier avant l'envoi", "Vidéothèque : aucune source ne dit si ce dossier est intérieur ou extérieur (type imposé, soumission, secteur, type de travaux du lead). La vidéo INTÉRIEUR est choisie par défaut. Régler le type sur la fiche (Vidéos → type) si c'est un projet extérieur.").catch(ignorerErreur("videotheque"));
}

// --- Envoi ------------------------------------------------------------------------------------------------------

export type ResultatEnvoiVideo =
  | { ok: true; envoiId: string; canal: CanalPrincipal; a: string; titre: string; planifie?: string }
  | { ok: false; error: string; deja?: true };

export interface DemandeEnvoiVideo {
  moment: MomentVideo;
  leadId?: string | null;
  projectId?: string | null;
  /** Type imposé (bouton « Envoyer maintenant ») ; sinon lu du dossier. */
  type?: TypeProjetVideo | null;
  origine: "AUTO" | "MANUEL";
  cleAuto?: string | null;
  userId?: string | null;
  /** Envoi manuel reporté (heures de silence) : la ligne PLANIFIE déjà créée. */
  envoiId?: string;
  /** Envoi manuel d'une AUTRE vidéo de Fichiers que celle de la case (video_envoyer, phase 2 du spec VID). */
  documentId?: string | null;
}

const estDoublon = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** Vrai entre 9 h et 20 h (heure de Québec) et hors des heures de silence des textos. */
export function enPlageEnvoi(maintenant = new Date()): boolean {
  const h = heureQuebec(maintenant);
  return h >= HEURE_DEBUT_ENVOI && h < HEURE_FIN_ENVOI && !dansHeuresSilence(maintenant, process.env.QUIET_HOURS);
}

/** Prochain 9 h (heure de Québec) : aujourd'hui avant 9 h, sinon demain. */
export function prochaineOuverture(maintenant = new Date()): Date {
  const p = partiesQuebec(maintenant);
  const auj = instantQuebec(p.annee, p.mois, p.jour, HEURE_DEBUT_ENVOI);
  if (auj.getTime() > maintenant.getTime()) return auj;
  const d = plusJours(`${p.annee}-${String(p.mois).padStart(2, "0")}-${String(p.jour).padStart(2, "0")}`, 1);
  const [a, m, j] = d.split("-").map(Number);
  return instantQuebec(a, m, j, HEURE_DEBUT_ENVOI);
}

type VideoChoisie = Pick<CaseVideo, "documentId" | "url" | "posterId" | "titre">;

/**
 * Vidéo qui part pour ce moment et ce type : la case de la vidéothèque, ou — envoi manuel seulement — un autre document
 * vidéo de Fichiers (`documentId`), avec le titre et l'image de la case si elle existe, sinon le nom du fichier.
 */
async function videoAEnvoyer(moment: MomentVideo, type: TypeProjetVideo | null, documentId: string | null): Promise<{ ok: true; type: TypeProjetVideo; video: VideoChoisie } | { ok: false; error: string }> {
  const vt = await lireVideothequeOrg();
  const t: TypeProjetVideo = type ?? "INTERIEUR";
  if (documentId) {
    const doc = await documentDuType(documentId, "video/");
    if (!doc) return { ok: false, error: "Vidéo introuvable dans les fichiers (documentId)." };
    const c = vt.cases[cleCase(moment, t)];
    const titre = c?.documentId === doc.id ? c.titre : doc.nom.replace(/\.[a-z0-9]{2,4}$/i, "").slice(0, 120) || c?.titre || TITRE_DEFAUT[moment];
    return { ok: true, type: t, video: { documentId: doc.id, url: null, posterId: c?.documentId === doc.id ? c.posterId : null, titre } };
  }
  const choix = choisirCase(vt, moment, type);
  if (!choix) return { ok: false, error: "Aucune vidéo active pour ce moment et ce type de projet (Réglages → Disponibilités → Vidéothèque)." };
  return { ok: true, type: choix.type, video: choix.case };
}

/**
 * Envoie UNE vidéo au client (canal principal). Ne lève jamais pour un refus prévisible ({ ok: false }) ; une panne
 * d'envoi (Twilio, Gmail) marque la ligne ECHEC et renvoie { ok: false } (jamais de boucle : pas de nouvel essai auto).
 */
export async function envoyerVideo(d: DemandeEnvoiVideo): Promise<ResultatEnvoiVideo> {
  const { db, orgId } = await prismaOrg();
  const existant = d.envoiId ? await db.envoiVideo.findUnique({ where: { id: d.envoiId } }) : null;
  if (d.envoiId && (!existant || existant.statut !== "PLANIFIE")) return { ok: false, error: "Envoi déjà traité ou introuvable.", deja: true };
  const cible = existant ? { leadId: existant.leadId, projectId: existant.projectId } : { leadId: d.leadId ?? null, projectId: d.projectId ?? null };
  const dossier = await chargerDossier(cible);
  if (!dossier) {
    if (existant) await db.envoiVideo.update({ where: { id: existant.id }, data: { statut: "ECHEC", erreur: "Dossier introuvable" } });
    return { ok: false, error: d.projectId ? "Projet introuvable." : "Lead introuvable." };
  }
  if (dossier.refus || !dossier.canal) {
    if (existant) await db.envoiVideo.update({ where: { id: existant.id }, data: { statut: "ECHEC", erreur: dossier.refus } });
    return { ok: false, error: dossier.refus ?? "Aucun canal." };
  }
  if (d.origine === "AUTO") {
    const bloque = await autoBloque(cible);
    if (bloque) return { ok: false, error: bloque, deja: true };
  }

  // Vidéo : celle figée sur la ligne planifiée, sinon la case du moment et du type.
  let moment: MomentVideo = d.moment;
  let type: TypeProjetVideo;
  let video: Pick<CaseVideo, "documentId" | "url" | "posterId" | "titre">;
  if (existant) {
    moment = existant.moment as MomentVideo;
    type = existant.typeProjet as TypeProjetVideo;
    video = { documentId: existant.documentId, url: existant.url, posterId: existant.posterId, titre: existant.titre };
  } else {
    const t = d.type ?? (dossier.projectId ? await typeDuProjet(dossier.projectId) : dossier.leadId ? await typeDuLead(dossier.leadId) : null);
    const choix = await videoAEnvoyer(moment, t, d.documentId ?? null);
    if (!choix.ok) return { ok: false, error: choix.error };
    if (!t && d.origine === "AUTO") await signalerTypeInconnu(cible);
    type = choix.type;
    video = choix.video;
  }
  if (video.documentId && !(await documentDuType(video.documentId, "video/"))) return { ok: false, error: "La vidéo choisie n'est plus dans les fichiers." };

  let envoiId = existant?.id ?? "";
  if (!existant) {
    try {
      const cree = await db.envoiVideo.create({
        data: {
          organizationId: orgId, moment, typeProjet: type, titre: video.titre, documentId: video.documentId, posterId: video.posterId, url: video.documentId ? null : video.url,
          leadId: dossier.leadId, projectId: dossier.projectId, canal: dossier.canal, destinataire: dossier.canal === "SMS" ? dossier.phone : dossier.email,
          origine: d.origine, cleAuto: d.cleAuto ?? null, envoyeParId: d.userId ?? null, statut: "EN_COURS",
        },
        select: { id: true },
      });
      envoiId = cree.id;
    } catch (e) {
      if (estDoublon(e)) return { ok: false, error: "Cette vidéo est déjà partie pour ce projet.", deja: true };
      throw e;
    }
  }

  try {
    const identite = await getIdentite();
    const lien = lienEnvoi(envoiId);
    const t = textesVideo(identite, moment, { prenom: dossier.prenom, titre: video.titre, lien, poster: video.posterId && video.documentId ? lienPosterEnvoi(envoiId) : null }, await lireMessagesOrg());
    const icone = `🎬 Vidéo « ${video.titre} »`;
    const envoi = { categorie: "CLIENT_RELATION", automatique: d.origine === "AUTO", leadId: dossier.leadId ?? null, source: `vidéothèque ${moment}` } as const;
    if (dossier.canal === "SMS") {
      const phone = dossier.phone as string;
      if (dossier.leadId) {
        const { sendSms } = await import("@/lib/orchestrator");
        await sendSms({ id: dossier.leadId, chatGuid: dossier.chatGuid, phone }, t.sms, envoi);
        await db.leadMessage.create({ data: { organizationId: orgId, leadId: dossier.leadId, channel: "SMS", direction: "OUTBOUND", body: t.sms, aiGenerated: false } });
      } else {
        const { startChat } = await import("@/lib/sms");
        await startChat(phone, t.sms, envoi);
      }
    } else {
      const { sendEmail } = await import("@/lib/gmail");
      await sendEmail({ to: dossier.email as string, subject: t.sujet, html: t.html, envoi });
      if (dossier.leadId) {
        await db.leadMessage.create({ data: { organizationId: orgId, leadId: dossier.leadId, channel: "EMAIL", direction: "OUTBOUND", body: `[Courriel] ${icone} (vidéo de préparation)`, aiGenerated: false } });
      }
    }
    if (dossier.projectId) {
      await db.activity.create({
        data: { organizationId: orgId, projectId: dossier.projectId, type: "NOTE", userId: d.userId ?? null, contenu: `${icone} envoyée au client par ${dossier.canal === "SMS" ? `texto (${dossier.phone})` : `courriel (${dossier.email})`}.` },
      });
    }
    await db.envoiVideo.update({ where: { id: envoiId }, data: { statut: "ENVOYE", envoyeLe: new Date(), erreur: null } });
    return { ok: true, envoiId, canal: dossier.canal, a: dossier.nom, titre: video.titre };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    journal.warn(`[videotheque] envoi ${envoiId} échoué :`, msg);
    await db.envoiVideo.update({ where: { id: envoiId }, data: { statut: "ECHEC", erreur: msg } }).catch(() => undefined);
    return { ok: false, error: `Envoi échoué : ${msg}` };
  }
}

/**
 * Envoi demandé par une personne (bouton, connecteur) : tout de suite en journée ; entre 20 h et 9 h (ou pendant les
 * heures de silence), figé sur une ligne PLANIFIE et envoyé au prochain 9 h par le job ENVOI_VIDEO.
 */
export async function envoyerVideoManuel(d: Omit<DemandeEnvoiVideo, "origine" | "cleAuto" | "envoiId">, maintenant = new Date()): Promise<ResultatEnvoiVideo> {
  if (enPlageEnvoi(maintenant)) return envoyerVideo({ ...d, origine: "MANUEL" });
  const { db, orgId } = await prismaOrg();
  const dossier = await chargerDossier({ leadId: d.leadId, projectId: d.projectId });
  if (!dossier) return { ok: false, error: d.projectId ? "Projet introuvable." : "Lead introuvable." };
  if (dossier.refus || !dossier.canal) return { ok: false, error: dossier.refus ?? "Aucun canal." };
  const t = d.type ?? (dossier.projectId ? await typeDuProjet(dossier.projectId) : dossier.leadId ? await typeDuLead(dossier.leadId) : null);
  const choix = await videoAEnvoyer(d.moment, t, d.documentId ?? null);
  if (!choix.ok) return { ok: false, error: choix.error };
  const runAt = prochaineOuverture(maintenant);
  const ligne = await db.envoiVideo.create({
    data: {
      organizationId: orgId, moment: d.moment, typeProjet: choix.type, titre: choix.video.titre, documentId: choix.video.documentId, posterId: choix.video.posterId,
      url: choix.video.documentId ? null : choix.video.url, leadId: dossier.leadId, projectId: dossier.projectId, canal: dossier.canal,
      destinataire: dossier.canal === "SMS" ? dossier.phone : dossier.email, origine: "MANUEL", envoyeParId: d.userId ?? null, statut: "PLANIFIE",
    },
    select: { id: true },
  });
  await db.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB_ENVOI_VIDEO, runAt, status: "PENDING", payload: { envoiId: ligne.id } } });
  return { ok: true, envoiId: ligne.id, canal: dossier.canal, a: dossier.nom, titre: choix.video.titre, planifie: runAt.toISOString() };
}

/** Job ENVOI_VIDEO : l'envoi manuel reporté. */
export async function traiterEnvoiVideo(job: { payload: unknown }): Promise<void> {
  const envoiId = (job.payload as { envoiId?: string })?.envoiId;
  if (!envoiId) return;
  const r = await envoyerVideo({ moment: "AVANT_RENCONTRE", origine: "MANUEL", envoiId });
  if (!r.ok && !r.deja) journal.warn(`[videotheque] envoi planifié ${envoiId} non envoyé : ${r.error}`);
}

// --- Rappel de 24 h (avant la rencontre) ------------------------------------------------------------------------

/**
 * Vidéo « avant la rencontre » à joindre au rappel : case du type du lead, ligne EnvoiVideo créée (origine RAPPEL).
 * Le rappel lui-même vérifie la première rencontre et le canal. null = rien à joindre.
 */
export async function preparerVideoRappel(leadId: string, appointmentId: string | null, canal: CanalPrincipal, destinataire: string | null): Promise<{ envoiId: string; lien: string; poster: string | null } | null> {
  // Phase 3 VID : videosAuto à non / STOP = rappel sans vidéo ; une seule vidéo par lead (un RDV déplacé ne la renvoie pas).
  if (await autoBloque({ leadId })) return null;
  const { db, orgId } = await prismaOrg();
  const cle = cleAutoLead(leadId, "AVANT_RENCONTRE");
  if (await db.envoiVideo.findFirst({ where: { cleAuto: cle, statut: { in: ["ENVOYE", "EN_COURS"] } }, select: { id: true } })) return null;
  const type = await typeDuLead(leadId);
  const choix = choisirCase(await lireVideothequeOrg(), "AVANT_RENCONTRE", type);
  if (!choix) return null;
  if (choix.case.documentId && !(await documentDuType(choix.case.documentId, "video/"))) return null;
  if (!type) await signalerTypeInconnu({ leadId });
  // Un essai précédent ÉCHOUÉ garde la clé : on la libère pour réessayer à ce rappel-ci.
  await db.envoiVideo.updateMany({ where: { cleAuto: cle, statut: { notIn: ["ENVOYE", "EN_COURS"] } }, data: { cleAuto: null } });
  let e: { id: string };
  try {
    e = await db.envoiVideo.create({
      data: {
        organizationId: orgId, moment: "AVANT_RENCONTRE", typeProjet: choix.type, titre: choix.case.titre, documentId: choix.case.documentId, posterId: choix.case.posterId,
        url: choix.case.documentId ? null : choix.case.url, leadId, appointmentId, canal, destinataire, origine: "RAPPEL", statut: "EN_COURS", cleAuto: cle,
      },
      select: { id: true },
    });
  } catch (err) {
    if (estDoublon(err)) return null;
    throw err;
  }
  return { envoiId: e.id, lien: lienEnvoi(e.id), poster: choix.case.posterId && choix.case.documentId ? lienPosterEnvoi(e.id) : null };
}

export async function marquerEnvoiRappel(envoiId: string, ok: boolean, erreur?: string): Promise<void> {
  await (await prismaOrg()).db.envoiVideo.update({ where: { id: envoiId }, data: ok ? { statut: "ENVOYE", envoyeLe: new Date() } : { statut: "ECHEC", erreur: (erreur ?? "").slice(0, 300) } });
}

// --- Passage quotidien des projets ------------------------------------------------------------------------------

const aDesCasesProjet = (vt: Videotheque) =>
  (["AVANT_TRAVAUX", "APRES_TRAVAUX"] as const).some((m) => TYPES_PROJET_VIDEO.some((t) => caseEnvoyable(vt.cases[cleCase(m, t)])));

/**
 * Planifie le passage (au plus deux par jour et par organisation : matin, puis à partir de 14 h pour un projet créé ou
 * terminé dans la matinée), jours ouvrables de 9 h à 20 h seulement.
 */
export async function planifierVideosProjets(maintenant = new Date()): Promise<boolean> {
  if (!enPlageEnvoi(maintenant)) return false;
  const { db, orgId } = await prismaOrg();
  const { calendrierOrg } = await import("@/lib/projects/start");
  const { cal } = await calendrierOrg(db);
  const jour = jourQuebec(maintenant);
  if (!cal.ouvrable(jour)) return false;
  if (!aDesCasesProjet(await lireVideothequeOrg())) return false;
  const key = `videos:${jour}:${heureQuebec(maintenant) < 14 ? "matin" : "apres-midi"}`;
  if (await db.scheduledJob.findFirst({ where: { type: TYPE_JOB_VIDEOS_PROJETS, payload: { path: ["key"], equals: key } }, select: { id: true } })) return false;
  await db.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB_VIDEOS_PROJETS, runAt: maintenant, status: "PENDING", payload: { key, jour } } });
  return true;
}

export interface BilanVideosProjets {
  avantTravaux: number;
  apresTravaux: number;
  echecs: number;
}

/** Job VIDEOS_PROJETS : envoie ce qui est dû aujourd'hui (une seule fois par projet et par moment : cleAuto). */
export async function traiterVideosProjets(maintenant = new Date()): Promise<BilanVideosProjets> {
  const bilan: BilanVideosProjets = { avantTravaux: 0, apresTravaux: 0, echecs: 0 };
  if (!enPlageEnvoi(maintenant)) return bilan;
  const { db } = await prismaOrg();
  const vt = await lireVideothequeOrg();
  if (!aDesCasesProjet(vt)) return bilan;
  const { calendrierOrg } = await import("@/lib/projects/start");
  const { cal } = await calendrierOrg(db);
  const aujourdhui = jourQuebec(maintenant);
  if (!cal.ouvrable(aujourdhui)) return bilan;

  const dejaParti = async (cle: string) => !!(await db.envoiVideo.findFirst({ where: { cleAuto: cle }, select: { id: true } }));
  const envoyer = async (projectId: string, moment: MomentVideo, type: TypeProjetVideo | null) => {
    const cle = cleAutoProjet(projectId, moment);
    if (await dejaParti(cle)) return;
    const r = await envoyerVideo({ moment, projectId, type, origine: "AUTO", cleAuto: cle });
    if (r.ok) bilan[moment === "AVANT_TRAVAUX" ? "avantTravaux" : "apresTravaux"]++;
    else if (!r.deja) {
      bilan.echecs++;
      journal.info(`[videotheque] ${moment} ${projectId} : ${r.error}`);
    }
  };

  // Avant les travaux : projets PLANIFIE dont le début (confirmé) tombe dans les prochains jours.
  if (TYPES_PROJET_VIDEO.some((t) => caseEnvoyable(vt.cases[cleCase("AVANT_TRAVAUX", t)]))) {
    const horizon = new Date(`${plusJours(aujourdhui, 60)}T00:00:00Z`);
    const debutAuj = new Date(`${aujourdhui}T00:00:00Z`);
    const projets = await db.project.findMany({ where: { status: "PLANIFIE", archivedAt: null, OR: [{ dateDebut: { gte: debutAuj, lte: horizon } }, { dateDebut: null }] }, select: { id: true, dateDebut: true }, take: 500 });
    const starts = projets.length ? await db.projectStart.findMany({ where: { projectId: { in: projets.map((p) => p.id) } }, select: { projectId: true, dateDebutPrevue: true, dateDebutStatut: true } }) : [];
    const parProjet = new Map(starts.map((s) => [s.projectId, s]));
    for (const p of projets) {
      const ps = parProjet.get(p.id);
      const debut = p.dateDebut ? versJour(p.dateDebut) : ps?.dateDebutPrevue ? versJour(ps.dateDebutPrevue) : null;
      // Date à confirmer avec le client (module 16) : on attend qu'elle soit fixée.
      if (!debut || ps?.dateDebutStatut === "A_CONFIRMER") continue;
      const jourEnvoi = cal.decaler(debut, -vt.joursAvantDebut);
      if (!avantTravauxDu(aujourdhui, jourEnvoi, debut)) continue;
      const type = await typeDuProjet(p.id);
      if (!choisirCase(vt, "AVANT_TRAVAUX", type)) continue;
      await envoyer(p.id, "AVANT_TRAVAUX", type);
    }
  }

  // Après les travaux (phase 3 VID) : passés à « Terminé » (termineLe, posé par la base) après l'activation de la case,
  // délai de N jours ouvrables, et seulement quand toutes les déficiences sont fermées (tâche à l'admin après 14 jours).
  if (TYPES_PROJET_VIDEO.some((t) => caseEnvoyable(vt.cases[cleCase("APRES_TRAVAUX", t)]))) {
    const projets = await db.project.findMany({
      where: { status: "TERMINE", archivedAt: null, termineLe: { gte: new Date(maintenant.getTime() - 60 * 86_400_000) } },
      select: { id: true, termineLe: true },
      take: 500,
    });
    for (const p of projets) {
      if (await dejaParti(cleAutoProjet(p.id, "APRES_TRAVAUX"))) continue;
      const type = await typeDuProjet(p.id);
      const choix = choisirCase(vt, "APRES_TRAVAUX", type);
      if (!choix || !p.termineLe) continue;
      const jourEnvoi = cal.decaler(jourQuebec(p.termineLe), vt.joursApresFin);
      if (!apresTravauxPret(p, choix.case.actifDepuis, aujourdhui, jourEnvoi, maintenant)) continue;
      const ouvertes = await db.punchListItem.count({ where: { projectId: p.id, statut: "A_FAIRE" } });
      if (ouvertes > 0) {
        if (maintenant.getTime() - p.termineLe.getTime() > ATTENTE_DEFICIENCES_JOURS * 86_400_000) {
          await tacheVideo({ projectId: p.id }, `apres-attente:${p.id}`, "Vidéo « après les travaux » en attente des déficiences", `Le projet est terminé depuis plus de ${ATTENTE_DEFICIENCES_JOURS} jours, mais ${ouvertes} déficience${ouvertes > 1 ? "s sont" : " est"} encore ouverte${ouvertes > 1 ? "s" : ""}. La vidéo partira quand elles seront fermées.`).catch(ignorerErreur("videotheque"));
        }
        continue;
      }
      await envoyer(p.id, "APRES_TRAVAUX", type);
    }
  }
  return bilan;
}

// --- Lectures (page publique) -----------------------------------------------------------------------------------

/** Une lecture lancée sur /rencontre/v/<id>/<sig> (contexte : organisation de l'envoi). Renvoie l'id de la lecture. */
export async function enregistrerVueEnvoi(envoiId: string, userAgent: string | null): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const appareil = appareilDe(userAgent);
  const e = await db.envoiVideo.update({ where: { id: envoiId }, data: { vues: { increment: 1 }, derniereVueLe: new Date(), appareil }, select: { id: true, leadId: true, appointmentId: true } });
  if (!e.leadId) return `e:${e.id}`;
  // Comptage existant (plan 21) : la fiche du lead lit VueVideoRencontre ; envoiVideoId dit quelle vidéo.
  const v = await db.vueVideoRencontre.create({ data: { organizationId: orgId, leadId: e.leadId, appointmentId: e.appointmentId, appareil, envoiVideoId: e.id }, select: { id: true } });
  return v.id;
}

/** Progression (0-100) : ne fait qu'avancer, sur l'envoi et sur la lecture du lead. */
export async function avancerVueEnvoi(envoiId: string, vueId: string, progression: number): Promise<void> {
  const p = Math.max(0, Math.min(100, Math.round(progression)));
  const db = (await prismaOrg()).db;
  await db.envoiVideo.updateMany({ where: { id: envoiId, progression: { lt: p } }, data: { progression: p } });
  if (!vueId.startsWith("e:")) await db.vueVideoRencontre.updateMany({ where: { id: vueId, envoiVideoId: envoiId, progression: { lt: p } }, data: { progression: p } });
}

// --- Ce qui partira / est parti, pour une fiche -----------------------------------------------------------------

export interface EnvoiLu {
  id: string;
  moment: MomentVideo;
  typeProjet: TypeProjetVideo;
  titre: string;
  canal: string;
  origine: string;
  statut: string;
  erreur: string | null;
  quand: Date;
  vues: number;
  progression: number;
  derniereVueLe: Date | null;
}

export interface PrevuMoment {
  moment: MomentVideo;
  /** Vidéo qui partirait (case du type du dossier), null = rien de réglé pour ce cas. */
  titre: string | null;
  /** Quand : texte court (« le 2026-12-04 », « au rappel de 24 h », « à la fin du projet », « déjà envoyée »). */
  quand: string;
}

export interface VideosDossier {
  type: TypeProjetVideo | null;
  /** Type retenu pour choisir la vidéo (inconnu → intérieur). */
  typeRetenu: TypeProjetVideo;
  envois: EnvoiLu[];
  prevus: PrevuMoment[];
  /** Cases envoyables (pour le choix « Envoyer maintenant »). */
  choix: { moment: MomentVideo; type: TypeProjetVideo; titre: string }[];
  /** Phase 3 VID : réglage de la fiche (videosAuto, type imposé) et blocage des envois automatiques. */
  reglage: { videosAuto: boolean; typeForce: TypeProjetVideo | null; raisonType: string; autoBloque: string | null };
}

export async function videosDuDossier(cible: { leadId?: string | null; projectId?: string | null }): Promise<VideosDossier> {
  const { db } = await prismaOrg();
  const vt = await lireVideothequeOrg();
  const type = cible.projectId ? await typeDuProjet(cible.projectId) : cible.leadId ? await typeDuLead(cible.leadId) : null;
  const typeRetenu: TypeProjetVideo = type ?? "INTERIEUR";
  const where = cible.projectId ? { projectId: cible.projectId } : { leadId: cible.leadId ?? "" };
  const lignes = await db.envoiVideo.findMany({ where, orderBy: { createdAt: "desc" }, take: 30 });
  const envois: EnvoiLu[] = lignes.map((l) => ({
    id: l.id, moment: l.moment as MomentVideo, typeProjet: l.typeProjet as TypeProjetVideo, titre: l.titre, canal: l.canal, origine: l.origine, statut: l.statut, erreur: l.erreur,
    quand: l.envoyeLe ?? l.createdAt, vues: l.vues, progression: l.progression, derniereVueLe: l.derniereVueLe,
  }));
  const parti = (m: MomentVideo) => envois.some((e) => e.moment === m && (e.statut === "ENVOYE" || e.statut === "EN_COURS" || e.statut === "PLANIFIE"));

  const prevus: PrevuMoment[] = [];
  const titreDe = (m: MomentVideo) => choisirCase(vt, m, type)?.case.titre ?? null;
  if (!cible.projectId) {
    prevus.push({ moment: "AVANT_RENCONTRE", titre: titreDe("AVANT_RENCONTRE"), quand: parti("AVANT_RENCONTRE") ? "déjà envoyée" : "avec le rappel de 24 h de la première visite" });
  } else {
    let quandAvant = "date de début à fixer";
    const p = await db.project.findUnique({ where: { id: cible.projectId }, select: { dateDebut: true, status: true } });
    const ps = await db.projectStart.findUnique({ where: { projectId: cible.projectId }, select: { dateDebutPrevue: true, dateDebutStatut: true } });
    const debut = p?.dateDebut ? versJour(p.dateDebut) : ps?.dateDebutPrevue ? versJour(ps.dateDebutPrevue) : null;
    if (parti("AVANT_TRAVAUX")) quandAvant = "déjà envoyée";
    else if (p && p.status !== "PLANIFIE") quandAvant = "ne partira plus (travaux commencés ou projet fermé)";
    else if (ps?.dateDebutStatut === "A_CONFIRMER") quandAvant = "quand la date de début sera confirmée";
    else if (debut) {
      const { calendrierOrg } = await import("@/lib/projects/start");
      const { cal } = await calendrierOrg(db);
      quandAvant = `le ${cal.decaler(debut, -vt.joursAvantDebut)} (${vt.joursAvantDebut} jour${vt.joursAvantDebut > 1 ? "s" : ""} ouvrable${vt.joursAvantDebut > 1 ? "s" : ""} avant le début du ${debut}), entre 9 h et 20 h`;
    }
    prevus.push({ moment: "AVANT_TRAVAUX", titre: titreDe("AVANT_TRAVAUX"), quand: quandAvant });
    prevus.push({
      moment: "APRES_TRAVAUX",
      titre: titreDe("APRES_TRAVAUX"),
      quand: parti("APRES_TRAVAUX")
        ? "déjà envoyée"
        : `${vt.joursApresFin} jour${vt.joursApresFin > 1 ? "s" : ""} ouvrable${vt.joursApresFin > 1 ? "s" : ""} après le passage à « Terminé », une fois les déficiences fermées, entre 9 h et 20 h`,
    });
  }
  const choix = MOMENTS_VIDEO.flatMap((m) => TYPES_PROJET_VIDEO.flatMap((t) => {
    const c = vt.cases[cleCase(m, t)];
    return caseEnvoyable(c) ? [{ moment: m, type: t, titre: c.titre }] : [];
  }));
  return { type, typeRetenu, envois, prevus, choix, reglage: await reglageDossier(cible) };
}

/** Réglage vidéo d'un dossier : projet → client du projet ; lead → le lead (et son client s'il est converti). */
export async function reglageDossier(cible: { leadId?: string | null; projectId?: string | null }): Promise<VideosDossier["reglage"]> {
  const { db } = await prismaOrg();
  let videosAuto = true;
  let typeForce: string | null = null;
  if (cible.projectId) {
    const p = await db.project.findUnique({ where: { id: cible.projectId }, select: { typeVideoForce: true, client: { select: { videosAuto: true } } } });
    videosAuto = p?.client.videosAuto ?? true;
    typeForce = p?.typeVideoForce ?? null;
  } else if (cible.leadId) {
    const l = await db.lead.findUnique({ where: { id: cible.leadId }, select: { videosAuto: true, typeVideoForce: true } });
    videosAuto = l?.videosAuto ?? true;
    typeForce = l?.typeVideoForce ?? null;
  }
  const explique = await typeExpliqueDuDossier(cible);
  return { videosAuto, typeForce: typeForce === "INTERIEUR" || typeForce === "EXTERIEUR" ? typeForce : null, raisonType: explique.raison, autoBloque: await autoBloque(cible) };
}

// --- Phase 2 du spec VID (2026-12-01) : aperçu d'envoi, historique, statistiques --------------------------------

const STATUTS_PARTIS = ["ENVOYE", "EN_COURS", "PLANIFIE"];

/** Envoi déjà parti (ou prévu) pour ce moment et ce dossier. */
export async function envoiExistant(cible: { leadId?: string | null; projectId?: string | null }, moment: MomentVideo): Promise<{ id: string; statut: string; quand: Date } | null> {
  const { db } = await prismaOrg();
  const where = cible.projectId ? { projectId: cible.projectId } : cible.leadId ? { leadId: cible.leadId } : null;
  if (!where) return null;
  const l = await db.envoiVideo.findFirst({ where: { ...where, moment, statut: { in: STATUTS_PARTIS } }, orderBy: { createdAt: "desc" }, select: { id: true, statut: true, envoyeLe: true, createdAt: true } });
  return l ? { id: l.id, statut: l.statut, quand: l.envoyeLe ?? l.createdAt } : null;
}

export interface ApercuEnvoiVideo {
  ok: true;
  /** Vrai si un envoi demandé maintenant partirait (sous réserve de l'approbation pour le connecteur). */
  partira: boolean;
  /** Raisons pour lesquelles il ne partirait pas (vide si `partira`). */
  raisons: string[];
  moment: MomentVideo;
  type: { detecte: TypeProjetVideo | null; retenu: TypeProjetVideo; raison: string; impose: boolean };
  video: { titre: string; documentId: string | null; url: string | null; posterId: string | null; caseActive: boolean; autreQueLaCase: boolean } | null;
  destinataire: { nom: string; canal: CanalPrincipal | null; adresse: string | null };
  optOut: { textos: boolean; courriels: boolean };
  dejaEnvoyee: { id: string; statut: string; quand: Date } | null;
  /** Les envois AUTOMATIQUES sont-ils bloqués pour ce dossier (videosAuto à non, STOP) ? L'envoi manuel reste permis. */
  automatiquesBloques: string | null;
  quand: string;
  message: { texto: string } | { sujet: string; courrielHtml: string } | null;
}

/**
 * Ce que ferait un envoi manuel, SANS rien envoyer : vidéo choisie (même une case inactive, pour la vérifier avant de
 * l'activer), type retenu et pourquoi, canal, destinataire, texte exact (lien remplacé par un exemple), et pourquoi il
 * ne partirait pas (opt-out, déjà envoyée, case inactive, dossier fermé…).
 */
export async function apercuEnvoiVideo(d: { moment: MomentVideo; leadId?: string | null; projectId?: string | null; type?: TypeProjetVideo | null; documentId?: string | null; forcer?: boolean }, maintenant = new Date()): Promise<ApercuEnvoiVideo | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const cible = { leadId: d.projectId ? null : (d.leadId ?? null), projectId: d.projectId ?? null };
  const dossier = await chargerDossier(cible);
  if (!dossier) return { ok: false, error: cible.projectId ? "Projet introuvable." : "Lead introuvable." };
  const raisons: string[] = [];
  if (dossier.refus) raisons.push(dossier.refus);

  // Opt-out affichés tels qu'en base (chargerDossier les applique déjà au choix du canal).
  let optTextos = false;
  let optCourriels = false;
  if (cible.projectId) {
    const p = await db.project.findUnique({ where: { id: cible.projectId }, select: { client: { select: { emailOptOut: true } }, lead: { select: { optOut: true } } } });
    optTextos = !!p?.lead?.optOut;
    optCourriels = !!p?.client.emailOptOut;
  } else if (cible.leadId) {
    const l = await db.lead.findUnique({ where: { id: cible.leadId }, select: { optOut: true } });
    optTextos = !!l?.optOut;
    optCourriels = !!l?.optOut;
  }

  const explique = await typeExpliqueDuDossier(cible);
  const retenu: TypeProjetVideo = d.type ?? explique.type ?? "INTERIEUR";
  const vt = await lireVideothequeOrg();
  const c = vt.cases[cleCase(d.moment, retenu)];
  let video: ApercuEnvoiVideo["video"] = null;
  if (d.documentId) {
    const choix = await videoAEnvoyer(d.moment, retenu, d.documentId);
    if (!choix.ok) raisons.push(choix.error);
    else video = { ...choix.video, caseActive: !!c?.actif, autreQueLaCase: c?.documentId !== d.documentId };
  } else if (c && (c.documentId || c.url)) {
    video = { titre: c.titre, documentId: c.documentId, url: c.documentId ? null : c.url, posterId: c.posterId, caseActive: c.actif, autreQueLaCase: false };
    if (!c.actif) raisons.push("La case de la vidéothèque est inactive : rien ne partirait (l'activer, ou passer un documentId).");
    if (c.documentId && !(await documentDuType(c.documentId, "video/"))) raisons.push("La vidéo de la case n'est plus dans les fichiers.");
  } else raisons.push("Aucune vidéo dans cette case de la vidéothèque.");

  const deja = await envoiExistant(cible, d.moment);
  if (deja && !d.forcer) raisons.push(`Cette vidéo est déjà ${deja.statut === "PLANIFIE" ? "prévue" : "partie"} pour ce dossier (forcer pour la renvoyer).`);

  let message: ApercuEnvoiVideo["message"] = null;
  if (video && dossier.canal) {
    try {
      const identite = await getIdentite();
      const lien = `${base()}/rencontre/v/<envoi>/<signature>`;
      const t = textesVideo(identite, d.moment, { prenom: dossier.prenom, titre: video.titre, lien, poster: video.posterId && video.documentId ? `${lien}/poster` : null }, await lireMessagesOrg());
      message = dossier.canal === "SMS" ? { texto: t.sms } : { sujet: t.sujet, courrielHtml: t.html };
    } catch (e) {
      raisons.push((e as Error).message);
    }
  }
  const quand = enPlageEnvoi(maintenant) ? "tout de suite" : `reporté au ${prochaineOuverture(maintenant).toISOString()} (aucun envoi entre 20 h et 9 h)`;
  return {
    ok: true,
    partira: raisons.length === 0,
    raisons,
    moment: d.moment,
    type: { detecte: explique.type, retenu, raison: d.type ? `imposé (${d.type})` : explique.raison, impose: !!d.type },
    video,
    destinataire: { nom: dossier.nom, canal: dossier.canal, adresse: dossier.canal === "SMS" ? dossier.phone : dossier.canal ? dossier.email : null },
    optOut: { textos: optTextos, courriels: optCourriels },
    dejaEnvoyee: deja,
    automatiquesBloques: await autoBloque(cible),
    quand,
    message,
  };
}

export async function lireHistoriqueOrg(): Promise<HistoriqueVideotheque> {
  const r = await reglagesOrg();
  return lireHistorique(await r.lire(CLE_HISTORIQUE_VIDEOTHEQUE).catch(() => null));
}

export async function ecrireHistoriqueOrg(h: HistoriqueVideotheque): Promise<void> {
  await (await reglagesOrg()).ecrire(CLE_HISTORIQUE_VIDEOTHEQUE, JSON.stringify(h));
}

/** Envois et visionnement moyen par case, sur 90 jours. */
export async function statsCasesOrg(maintenant = new Date()): Promise<Partial<Record<CleCase, StatsCase>>> {
  const { db } = await prismaOrg();
  const lignes = await db.envoiVideo.findMany({
    where: { createdAt: { gte: new Date(maintenant.getTime() - 90 * 86_400_000) } },
    select: { moment: true, typeProjet: true, statut: true, vues: true, progression: true },
  });
  const out: Partial<Record<CleCase, StatsCase>> = {};
  for (const m of MOMENTS_VIDEO)
    for (const t of TYPES_PROJET_VIDEO) out[cleCase(m, t)] = statsCase(lignes.filter((l) => l.moment === m && l.typeProjet === t));
  return out;
}

/** Durée et dimensions d'une vidéo de Fichiers (ffprobe) ; null si illisible. */
export async function infosVideoDocument(documentId: string): Promise<{ duree: number; largeur: number; hauteur: number } | null> {
  const doc = await documentDuType(documentId, "video/");
  if (!doc) return null;
  const { stockage, cleTeleversement } = await import("@/lib/storage");
  const { sonderVideo } = await import("@/lib/fichiers/video-outils");
  try {
    const local = await stockage().versFichierLocal(cleTeleversement(doc.cheminFichier));
    try {
      return await sonderVideo(local.chemin);
    } finally {
      await local.nettoyer();
    }
  } catch {
    return null;
  }
}
