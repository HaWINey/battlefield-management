/**
 * Lot 7.3 — demande d'avis au paiement. Quand un projet passe à « payé », RIEN n'est envoyé au client : une tâche
 * « Demander un avis à <client> » est créée pour le responsable du projet (sinon pour la personne qui a marqué payé),
 * UNE SEULE FOIS par projet (clé stable `sourceRef`, même si on décoche puis recoche « payé »). L'envoi reste le geste
 * humain existant (bouton « Demander un avis », action projets.sendReviewRequest). Pas de rappel de garantie (à venir).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { verifyProjectToken, publicSuiviUrl } from "@/lib/public-link";
import { plusJours, jourQuebec } from "./calendrier";
import { getIdentite } from "@/lib/organisation/parametres";
import { accentDocuments } from "@/lib/marque/marque";
import { startChat } from "@/lib/sms";
import { sendEmail } from "@/lib/gmail";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { dansHeuresSilence, heureQuebec } from "@/lib/heures-silence";
import { formatDateQuebec } from "@/lib/utils";

export const REF_TACHE_AVIS = "todo:avis-client";
export const ORIGINE_TACHE_AVIS = "AVIS_CLIENT";

/** Crée la tâche si elle n'existe pas déjà ; renvoie son id (existante ou nouvelle), null si le projet est introuvable. */
export async function tacheDemandeAvis(projectId: string, parUserId: string | null, maintenant = new Date()): Promise<{ id: string; creee: boolean } | null> {
  const { db, orgId } = await prismaOrg();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`avis:${orgId}:${projectId}`}))`;
    const deja = await tx.todo.findFirst({ where: { projectId, sourceRef: REF_TACHE_AVIS }, select: { id: true } });
    if (deja) return { id: deja.id, creee: false };
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { name: true, responsableId: true, client: { select: { name: true } } } });
    if (!p) return null;
    const pour = p.responsableId ?? parUserId;
    const t = await tx.todo.create({
      data: {
        organizationId: orgId,
        projectId,
        titre: `Demander un avis à ${p.client.name}`.slice(0, 200),
        description: `Projet « ${p.name} » payé : demander un avis Google au client (bouton « Demander un avis » de la fiche du projet). Rien n'a été envoyé automatiquement.`,
        // Dans 2 jours : le temps que le client profite du résultat.
        echeance: new Date(`${plusJours(jourQuebec(maintenant), 2)}T12:00:00.000Z`),
        priorite: "NORMALE",
        statut: "A_FAIRE",
        origine: ORIGINE_TACHE_AVIS,
        sourceRef: REF_TACHE_AVIS,
        ...(pour ? { assignedToId: pour, assignations: { create: [{ organizationId: orgId, userId: pour }] } } : {}),
        createdById: parUserId,
      },
      select: { id: true },
    });
    return { id: t.id, creee: true };
  });
}

// ── Photos avant / après proposées au client pour son avis ────────────────────────────────────────────────────────


export type MomentAvis = "AVANT" | "APRES";
export const estMomentAvis = (v: unknown): v is MomentAvis => v === "AVANT" || v === "APRES";

/** Page publique où le client retrouve ses photos avant / après et le bouton de l'avis Google. */
export const publicAvisUrl = (projectId: string): string => `${publicSuiviUrl(projectId)}/avis`;

/** Photos du projet avec leur choix pour l'avis (côté CRM). */
export async function photosPourAvis(projectId: string) {
  const { db } = await prismaOrg();
  const docs = await db.document.findMany({ where: { projectId, type: { startsWith: "image/" } }, orderBy: [{ prisLe: "asc" }, { createdAt: "asc" }], select: { id: true, nom: true, prisLe: true, createdAt: true, photoAvis: true }, take: 300 });
  return docs.map((d) => ({ id: d.id, nom: d.nom, date: jourQuebec(d.prisLe ?? d.createdAt), moment: estMomentAvis(d.photoAvis) ? d.photoAvis : null }));
}

/** Choisit (AVANT / APRES) ou retire (null) une photo pour l'avis. Seulement une IMAGE rattachée à un projet ; 12 au plus. */
export async function choisirPhotoAvis(documentId: string, moment: MomentAvis | null): Promise<{ ok: true; projectId: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const d = await db.document.findUnique({ where: { id: documentId }, select: { projectId: true, type: true } });
  if (!d?.projectId) return { ok: false, error: "Photo introuvable ou non rattachée à un projet." };
  if (!d.type?.startsWith("image/")) return { ok: false, error: "Seules les photos peuvent être proposées pour un avis." };
  if (moment && (await db.document.count({ where: { projectId: d.projectId, photoAvis: { not: null }, id: { not: documentId } } })) >= 12) return { ok: false, error: "12 photos au plus pour un avis : retires-en une d'abord." };
  await db.document.update({ where: { id: documentId }, data: { photoAvis: moment } });
  return { ok: true, projectId: d.projectId };
}

export interface DonneesAvis { prenom: string; nomProjet: string; avant: string[]; apres: string[]; lienGoogle: string | null }

/** Données de la page publique d'avis : jeton du projet exigé (même 404 pour toute cause de refus). */
export async function ouvrirAvisPublic(projectId: string, sig: string): Promise<DonneesAvis | null> {
  if (!verifyProjectToken(projectId, sig)) return null;
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { name: true, client: { select: { name: true } } } });
  if (!p) return null;
  const docs = await db.document.findMany({ where: { projectId, photoAvis: { not: null }, type: { startsWith: "image/" } }, orderBy: [{ prisLe: "asc" }, { createdAt: "asc" }], select: { id: true, photoAvis: true } });
  return {
    prenom: p.client.name.trim().split(/\s+/)[0] ?? "", nomProjet: p.name,
    avant: docs.filter((d) => d.photoAvis === "AVANT").map((d) => d.id), apres: docs.filter((d) => d.photoAvis === "APRES").map((d) => d.id),
    lienGoogle: process.env.GOOGLE_REVIEW_URL || null,
  };
}

/** Photo servie par la route publique d'avis : jeton du projet ET image de CE projet choisie pour l'avis. null sinon. */
export async function photoAvisPublique(projectId: string, sig: string, documentId: string): Promise<{ id: string; cheminFichier: string; photoAvis: string | null } | null> {
  if (!verifyProjectToken(projectId, sig) || !documentId) return null;
  const { db } = await prismaOrg();
  return db.document.findFirst({ where: { id: documentId, projectId, photoAvis: { not: null }, type: { startsWith: "image/" } }, select: { id: true, cheminFichier: true, photoAvis: true } });
}

// ── Envoi de la demande d'avis Google (bouton « Demander un avis », action projets.sendReviewRequest) ─────────────
// L2B-05, garde-fous seulement : la décision de garder ou non la demande d'avis (PLAN §4-5) n'est pas prise, donc rien
// n'est retiré et AUCUN envoi automatique n'est ajouté (pas de report au matin : on refuse et on dit quand réessayer).

/** Début du texte de l'activité notée à l'envoi : sert aussi à savoir si la demande est déjà partie. */
export const MARQUE_ACTIVITE_AVIS = "⭐ Demande d'avis Google envoyée";
/** Plage d'envoi, heure de Québec : de 9 h à 20 h (rien après 20 h), et jamais dans les heures de silence (QUIET_HOURS). */
export const HEURE_DEBUT_AVIS = 9;
export const HEURE_FIN_AVIS = 20;

/** Message de refus si l'instant est hors de la plage d'envoi (null : on peut envoyer). PUR. */
export function horsHeuresAvis(maintenant: Date, silence: string | undefined): string | null {
  const h = heureQuebec(maintenant);
  if (h >= HEURE_DEBUT_AVIS && h < HEURE_FIN_AVIS && !dansHeuresSilence(maintenant, silence)) return null;
  return `Il est ${h} h à Québec : la demande d'avis part seulement entre ${HEURE_DEBUT_AVIS} h et ${HEURE_FIN_AVIS} h. Rien n'a été envoyé ; réessaie demain matin.`;
}

const echapper = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Échec d'un canal en clair : un refus de la garde d'envoi (désabonné, prix…) est montré tel quel, jamais tronqué. */
function echec(canal: "texto" | "courriel", e: unknown): string {
  return estEnvoiRefuse(e) ? `${canal} : ${(e as Error).message}` : `${canal} : ${(e as Error).message.slice(0, 120)}`;
}

export type ResultatDemandeAvis = { ok: true; avertissement?: string } | { ok: false; error: string };

/**
 * Envoie la demande d'avis (texto + courriel avec le lien) au client du projet, après confirmation à l'écran.
 * Refus : déjà envoyée pour ce projet (avec la date), hors de 9 h – 20 h / heures de silence, aucune coordonnée.
 */
export async function envoyerDemandeAvis(projectId: string, par: AuditUser, maintenant = new Date()): Promise<ResultatDemandeAvis> {
  const lienAvis = process.env.GOOGLE_REVIEW_URL;
  if (!lienAvis) {
    return { ok: false, error: "GOOGLE_REVIEW_URL manquant dans .env — collez-y le lien « Laisser un avis » de votre fiche Google." };
  }
  const { db, orgId } = await prismaOrg();
  const project = await db.project.findUnique({ where: { id: projectId }, include: { client: true } });
  if (!project) return { ok: false, error: "Projet introuvable" };

  // Une seule demande par projet : déjà envoyée → refus avec la date (pas de double envoi, même par un 2e bouton).
  const deja = await db.activity.findFirst({
    where: { projectId, contenu: { startsWith: MARQUE_ACTIVITE_AVIS } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (deja) return { ok: false, error: `Demande d'avis déjà envoyée pour ce projet le ${formatDateQuebec(deja.createdAt)} : elle n'est pas renvoyée.` };
  const hors = horsHeuresAvis(maintenant, process.env.QUIET_HOURS);
  if (hors) return { ok: false, error: hors };

  const prenom = project.client.name.split(" ")[0];
  const { nom: entreprise, marque } = await getIdentite();
  // Photos avant / après choisies pour l'avis : le client reçoit SA page (photos à enregistrer + bouton Google).
  const nbPhotosAvis = await db.document.count({ where: { projectId, photoAvis: { not: null }, type: { startsWith: "image/" } } });
  const lienClient = nbPhotosAvis > 0 ? publicAvisUrl(projectId) : lienAvis;
  const motPhotos = nbPhotosAvis > 0 ? " Vos photos avant / après vous y attendent, prêtes à ajouter à votre avis." : "";
  // Bouton à la couleur de la marque (Exemple : #db2777, inchangé).
  const couleurBouton = accentDocuments(marque);
  const smsBody =
    `Bonjour ${prenom}! Merci de votre confiance pour vos travaux (${project.name}) — ça a été un plaisir. ` +
    `Si vous êtes satisfait, un petit avis Google nous aiderait énormément : ${lienClient}${motPhotos} ` +
    `Merci beaucoup! — ${entreprise}`;

  let smsOk = false;
  let emailOk = false;
  const erreurs: string[] = [];
  if (project.client.phone) {
    try {
      await startChat(project.client.phone, smsBody, { categorie: "CLIENT_RELATION", source: "demande d'avis Google" });
      smsOk = true;
    } catch (e) {
      erreurs.push(echec("texto", e));
    }
  }
  if (project.client.email) {
    try {
      await sendEmail({
        to: project.client.email,
        subject: "Merci de votre confiance — un petit avis? ⭐",
        html:
          `<p>Bonjour ${echapper(project.client.name)},</p>` +
          `<p>Merci de votre confiance pour vos travaux (<strong>${echapper(project.name)}</strong>) — ça a été un plaisir de travailler avec vous.</p>` +
          `<p>Si vous êtes satisfait du résultat, un avis Google nous aiderait énormément à faire connaître notre travail.${motPhotos}</p>` +
          `<p><a href="${echapper(lienClient)}" style="display:inline-block;background:${couleurBouton};color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">⭐ Laisser un avis Google</a></p>` +
          `<p style="font-size:12px;color:#6b7280">Ou copiez ce lien : ${echapper(lienClient)}</p>` +
          `<p>Merci beaucoup,<br/>L'équipe ${echapper(entreprise)}</p>`,
        envoi: { categorie: "CLIENT_RELATION", source: "demande d'avis Google" },
      });
      emailOk = true;
    } catch (e) {
      erreurs.push(echec("courriel", e));
    }
  }
  if (!smsOk && !emailOk) {
    return {
      ok: false,
      error: erreurs.length ? `Rien n'a été envoyé — ${erreurs.join(" · ")}` : "Aucune coordonnée (téléphone/courriel) au dossier du client.",
    };
  }
  await db.activity.create({
    data: {
      organizationId: orgId,
      projectId,
      clientId: project.clientId,
      type: "NOTE",
      contenu: `${MARQUE_ACTIVITE_AVIS} au client (${[smsOk && "texto", emailOk && "courriel"].filter(Boolean).join(" + ")}).`,
    },
  });
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user: par, summary: "Demande d'avis Google envoyée au client" });
  return { ok: true, avertissement: erreurs.length ? `Envoyé partiellement — ${erreurs.join(" · ")}` : undefined };
}
