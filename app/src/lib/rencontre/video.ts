/**
 * Plan 21 (2026-11-23) : vidéo « Préparer notre première rencontre ».
 *
 * Le rappel de 24 h avant la PREMIÈRE visite d'un lead porte un lien vers la page publique /rencontre/[leadId]/[sig],
 * sur le canal principal du client seulement (texto ou courriel). Chaque lecture lancée est comptée
 * (VueVideoRencontre) : la fiche du lead montre combien de fois et jusqu'où le client l'a regardée.
 *
 * Réglages de l'organisation (Réglages → Disponibilités) : `rencontre:video` (id du Document vidéo, vide = rien n'est
 * envoyé) et `rencontre:poster` (id d'une image, facultatif : image du courriel et de la page).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { reglagesOrg } from "@/lib/reglages";
import { estTypeAppel } from "@/lib/jobs/rappels-delais";
import { urlApp } from "@/lib/config/url-app";

export const CLE_VIDEO = "rencontre:video";
export const CLE_POSTER = "rencontre:poster";

export interface ReglageVideo {
  videoId: string | null;
  posterId: string | null;
}

export async function lireReglageVideo(): Promise<ReglageVideo> {
  const r = await reglagesOrg();
  const [v, p] = await Promise.all([r.lire(CLE_VIDEO).catch(() => null), r.lire(CLE_POSTER).catch(() => null)]);
  return { videoId: v || null, posterId: p || null };
}

export async function ecrireReglageVideo(reglage: ReglageVideo): Promise<void> {
  const r = await reglagesOrg();
  await r.ecrire(CLE_VIDEO, reglage.videoId ?? "");
  await r.ecrire(CLE_POSTER, reglage.posterId ?? "");
}

/** Vidéo et image de l'organisation active, seulement si les documents existent encore (et sont du bon type). */
export async function documentsVideo(): Promise<{ video: { id: string; cheminFichier: string; type: string | null; nom: string } | null; poster: { id: string; cheminFichier: string; type: string | null; nom: string } | null }> {
  const { videoId, posterId } = await lireReglageVideo();
  const db = (await prismaOrg()).db;
  const sel = { id: true, cheminFichier: true, type: true, nom: true } as const;
  const [video, poster] = await Promise.all([
    videoId ? db.document.findUnique({ where: { id: videoId }, select: sel }) : null,
    posterId ? db.document.findUnique({ where: { id: posterId }, select: sel }) : null,
  ]);
  return {
    video: video && (video.type ?? "").startsWith("video/") ? video : null,
    poster: poster && (poster.type ?? "").startsWith("image/") ? poster : null,
  };
}

// --- Lien signé -------------------------------------------------------------------------------------------------

function signer(leadId: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`rencontre:${leadId}`).digest("hex").slice(0, 24);
}

export function lienVideoValide(leadId: string, sig: string): boolean {
  const attendu = Buffer.from(signer(leadId));
  const recu = Buffer.from(sig ?? "");
  return Boolean(process.env.AUTH_SECRET) && attendu.length === recu.length && timingSafeEqual(attendu, recu);
}

function base(): string {
  return urlApp();
}

/** Page publique de la vidéo pour ce lead. */
export function lienVideoRencontre(leadId: string): string {
  return `${base()}/rencontre/${leadId}/${signer(leadId)}`;
}

/** Image (poster) servie publiquement pour ce lead — pour le courriel. */
export function lienPosterRencontre(leadId: string): string {
  return `${base()}/api/public/rencontre/${leadId}/${signer(leadId)}/poster`;
}

// --- Qui reçoit la vidéo ----------------------------------------------------------------------------------------

export type CanalPrincipal = "SMS" | "EMAIL";

/**
 * Canal principal du client : celui sur lequel il nous a écrit en dernier (texto ou courriel), s'il est encore joignable
 * par ce canal ; sinon le texto s'il a un numéro, sinon le courriel. Messenger/Instagram : jamais (Meta n'y permet pas
 * un message automatique hors de la fenêtre de 24 h) → on retombe sur le texto ou le courriel.
 */
export function choisirCanalPrincipal(dernierEntrant: string | null | undefined, phone: string | null, email: string | null): CanalPrincipal | null {
  if (dernierEntrant === "SMS" && phone) return "SMS";
  if (dernierEntrant === "EMAIL" && email) return "EMAIL";
  if (phone) return "SMS";
  if (email) return "EMAIL";
  return null;
}

export async function canalPrincipal(leadId: string, phone: string | null, email: string | null): Promise<CanalPrincipal | null> {
  const dernier = await (await prismaOrg()).db.leadMessage.findFirst({
    where: { leadId, direction: "INBOUND", channel: { in: ["SMS", "EMAIL"] } },
    orderBy: { createdAt: "desc" },
    select: { channel: true },
  });
  return choisirCanalPrincipal(dernier?.channel, phone, email);
}

/**
 * Première rencontre : aucun autre rendez-vous (non annulé, autre qu'un appel) avant celui-ci, et le lead n'est pas
 * relié à un client qui a déjà un projet.
 */
export async function estPremiereRencontre(leadId: string, rdvDate: Date, appointmentId?: string | null): Promise<boolean> {
  const db = (await prismaOrg()).db;
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { clientId: true } });
  if (!lead) return false;
  const avant = await db.appointment.findMany({
    where: { leadId, statut: { not: "ANNULE" }, dateHeure: { lt: rdvDate }, ...(appointmentId ? { id: { not: appointmentId } } : {}) },
    select: { type: true },
  });
  if (avant.some((a) => !estTypeAppel(a.type))) return false;
  if (lead.clientId) {
    const projets = await db.project.count({ where: { clientId: lead.clientId } });
    if (projets > 0) return false;
  }
  return true;
}

// --- Lectures ---------------------------------------------------------------------------------------------------

export function appareilDe(userAgent: string | null): string {
  const ua = userAgent ?? "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iPhone";
  if (/Android/i.test(ua)) return "Android";
  return "ordinateur";
}

/** Une lecture lancée sur la page publique (contexte : organisation du lead). */
export async function enregistrerVue(leadId: string, userAgent: string | null): Promise<string> {
  const db = (await prismaOrg()).db;
  const rdv = await db.appointment.findFirst({ where: { leadId, statut: "CONFIRME", dateHeure: { gt: new Date() } }, orderBy: { dateHeure: "asc" }, select: { id: true } });
  const vue = await db.vueVideoRencontre.create({
    data: { organizationId: await getOrgId(), leadId, appointmentId: rdv?.id ?? null, appareil: appareilDe(userAgent) },
    select: { id: true },
  });
  return vue.id;
}

/** Progression (0-100) : ne fait qu'avancer. */
export async function avancerVue(leadId: string, vueId: string, progression: number): Promise<void> {
  const p = Math.max(0, Math.min(100, Math.round(progression)));
  await (await prismaOrg()).db.vueVideoRencontre.updateMany({ where: { id: vueId, leadId, progression: { lt: p } }, data: { progression: p } });
}

export interface ResumeVues {
  nombre: number;
  derniere: Date | null;
  /** % le plus loin atteint, toutes lectures confondues. */
  meilleure: number;
  /** `video` : titre de la vidéo vue (vidéothèque) ; null = lien d'avant la vidéothèque (« Préparer notre première rencontre »). */
  vues: { date: Date; progression: number; appareil: string | null; video: string | null }[];
}

export async function resumeVues(leadId: string): Promise<ResumeVues> {
  const db = (await prismaOrg()).db;
  const vues = await db.vueVideoRencontre.findMany({ where: { leadId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, progression: true, appareil: true, envoiVideoId: true } });
  const ids = [...new Set(vues.map((v) => v.envoiVideoId).filter((x): x is string => !!x))];
  const envois = ids.length ? await db.envoiVideo.findMany({ where: { id: { in: ids } }, select: { id: true, titre: true } }) : [];
  const titre = new Map(envois.map((e) => [e.id, e.titre]));
  return {
    nombre: vues.length,
    derniere: vues[0]?.createdAt ?? null,
    meilleure: vues.reduce((m, v) => Math.max(m, v.progression), 0),
    vues: vues.map((v) => ({ date: v.createdAt, progression: v.progression, appareil: v.appareil, video: v.envoiVideoId ? titre.get(v.envoiVideoId) ?? null : null })),
  };
}
