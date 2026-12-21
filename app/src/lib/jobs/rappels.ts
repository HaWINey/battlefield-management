/**
 * Handlers des jobs « messages au client » : SMS différé, rappel de RDV, notification de chantier.
 * Autrefois dupliqués (et divergents) entre /api/worker/poll et /api/worker/jobs.
 */
import { ignorerErreur, journal } from "@/lib/journal";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { sendEmail } from "@/lib/gmail";
import { sendSms, formatHeureFR } from "@/lib/orchestrator";
import { startChat, type ContexteEnvoi } from "@/lib/sms";
import { refusEnvoi } from "@/lib/envoi/garde";
import { composeNotifChantier } from "@/lib/chantier-notifs";
import { formatDateFR } from "@/lib/utils";
import { dateToujoursPrevue } from "./rappels-rdv";
import { estTypeAppel } from "./rappels-delais";
import { getIdentite } from "@/lib/organisation/parametres";
import { marquerEnvoiRappel, preparerVideoRappel } from "@/lib/videotheque/serveur";
import type { Identite } from "@/lib/organisation/identite";
import { canalPrincipal, estPremiereRencontre, type CanalPrincipal } from "@/lib/rencontre/video";

type JobMin = { id: string; payload: unknown };

/** « dans environ 2 heures », « demain »… */
export function labelTempsRestant(rdvDate: Date, maintenant = new Date()): string {
  const diffMin = Math.round((rdvDate.getTime() - maintenant.getTime()) / 60000);
  if (diffMin <= 0) return "maintenant";
  if (diffMin < 60) return `dans environ ${diffMin} minutes`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `dans environ ${diffH} heure${diffH > 1 ? "s" : ""}`;
  const diffJ = Math.round(diffH / 24);
  if (diffJ === 1) return "demain";
  return `dans ${diffJ} jours`;
}

/**
 * SMS différé (heures de silence). Le message est déjà journalisé dans LeadMessage au moment
 * de la planification : ici on ne fait qu'envoyer. Une erreur remonte → nouvel essai différé.
 */
export async function handleSendSms(job: JobMin): Promise<void> {
  const payload = job.payload as { leadId: string; body: string };
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: payload.leadId } });
  if (!lead || lead.optOut) return;
  await sendSms(lead, payload.body, { categorie: "CLIENT_RELATION", automatique: true, leadId: lead.id, source: "texto différé (heures de silence)" });
}

/** Plan 21 : lien de la vidéo « Préparer notre première rencontre » (et son image, pour le courriel). */
export interface VideoRappel {
  lien: string;
  poster?: string | null;
}

/** Textes du rappel de RDV (les mêmes pour un lead et pour un client). `video` : seulement pour une visite. */
export function textesRappelRdv(identite: Pick<Identite, "nom">, nom: string, rdvDate: Date, maintenant = new Date(), appel = false, video: VideoRappel | null = null) {
  const dateStr = formatDateFR(rdvDate);
  const heureStr = formatHeureFR(rdvDate);
  const quand = labelTempsRestant(rdvDate, maintenant);
  if (appel) {
    // Appel téléphonique : on appelle le client, rien à « rencontrer ».
    return {
      dateStr,
      heureStr,
      smsBody: `Rappel : notre appel avec ${identite.nom} est ${quand}, le ${dateStr} à ${heureStr}. On vous appelle à ce numéro. À bientôt !`,
      emailHtml:
        `<p>Bonjour ${nom},</p>` +
        `<p>Nous vous rappelons notre appel téléphonique avec <strong>${identite.nom}</strong>, ` +
        `prévu <strong>${quand}</strong>, le <strong>${dateStr} à ${heureStr}</strong>. Nous vous appellerons au numéro que vous nous avez donné.</p>` +
        `<p>Si vous avez des questions, n'hésitez pas à nous contacter.</p>` +
        `<p>À bientôt,<br/>L'équipe ${identite.nom}</p>`,
      sujet: `Rappel de notre appel — ${dateStr} à ${heureStr}`,
    };
  }
  const smsBody =
    `Rappel : votre rendez-vous avec ${identite.nom} est ${quand}, ` +
    `le ${dateStr} à ${heureStr}. ` +
    (video ? `Pour bien préparer notre rencontre, voici une courte vidéo : ${video.lien} ` : "") +
    `Au plaisir de vous rencontrer !`;
  const blocVideo = video
    ? `<p>Pour bien préparer notre rencontre, nous vous avons préparé une courte vidéo :</p>` +
      (video.poster
        ? `<p><a href="${video.lien}"><img src="${video.poster}" alt="Voir la vidéo" width="240" style="border-radius:12px;max-width:100%"/></a></p>`
        : "") +
      `<p><a href="${video.lien}">Regarder la vidéo</a></p>`
    : "";
  const emailHtml =
    `<p>Bonjour ${nom},</p>` +
    `<p>Nous vous rappelons que votre rendez-vous avec <strong>${identite.nom}</strong> ` +
    `est prévu <strong>${quand}</strong>, le <strong>${dateStr} à ${heureStr}</strong>.</p>` +
    blocVideo +
    `<p>Si vous avez des questions, n'hésitez pas à nous contacter.</p>` +
    `<p>Au plaisir de vous rencontrer,<br/>L'équipe ${identite.nom}</p>`;
  return { dateStr, heureStr, smsBody, emailHtml, sujet: `Rappel de votre RDV — ${dateStr} à ${heureStr}` };
}

/**
 * Rappel de RDV (texto + courriel). Le rappel vise LE rendez-vous du job (appointmentId) :
 * s'il a été annulé ou supprimé, rien n'est envoyé (jamais de repli sur un autre RDV).
 * Chaque canal est isolé : un courriel en échec ne fait pas renvoyer le texto.
 */
export async function handleRappelRdv(job: JobMin): Promise<void> {
  const payload = job.payload as { leadId: string; appointmentId?: string; prevuA?: string; video?: boolean };
  const lead = await (await prismaOrg()).db.lead.findUnique({
    where: { id: payload.leadId },
    include: {
      contacts: { orderBy: { ordre: "asc" }, take: 1 },
      appointments: { orderBy: { dateHeure: "desc" } },
    },
  });
  // L1-01 : un lead désabonné des TEXTOS reçoit quand même son rappel par courriel (transactionnel) ; voir plus bas.
  // Lead archivé : plus aucun envoi automatique (ses rappels sont aussi annulés à l'archivage).
  if (!lead || lead.archivedAt) return;
  if (["GAGNE", "PERDU"].includes(lead.stage)) return;

  let rdvDate: Date | null = null;
  let appel = false;
  if (payload.appointmentId) {
    const appt = lead.appointments.find((a) => a.id === payload.appointmentId);
    if (!appt || appt.statut === "ANNULE") return;
    // Rendez-vous déplacé : un autre job porte la nouvelle date.
    if (payload.prevuA && !dateToujoursPrevue(appt.dateHeure, payload.prevuA)) return;
    rdvDate = appt.dateHeure;
    appel = estTypeAppel(appt.type);
  } else if (payload.prevuA) {
    // RDV sans Appointment (formulaire du lead, RDV déplacé dans Planification) : le rappel suit Lead.rdvAt.
    if (!dateToujoursPrevue(lead.rdvAt, payload.prevuA)) return;
    rdvDate = lead.rdvAt;
  } else {
    rdvDate = lead.appointments.find((a) => a.statut === "CONFIRME")?.dateHeure ?? lead.rdvAt;
  }
  if (!rdvDate) return;

  const nom = lead.contacts[0]?.nom ?? lead.title;
  const email = lead.contacts[0]?.email ?? null;
  const phone = lead.phone ?? lead.contacts[0]?.telephone ?? null;
  const identite = await getIdentite();
  const { dateStr, heureStr, smsBody: smsSimple, emailHtml: emailSimple, sujet } = textesRappelRdv(identite, nom, rdvDate, new Date(), appel);
  let smsBody = smsSimple;
  let emailHtml = emailSimple;
  // Plan 21 : vidéo de préparation, première visite seulement, sur le canal principal du client seulement.
  const video = payload.video && !appel ? await videoPourRappel(lead.id, rdvDate, payload.appointmentId, phone, email) : null;
  if (video) {
    const avec = textesRappelRdv(identite, nom, rdvDate, new Date(), false, video);
    if (video.canal === "SMS") smsBody = avec.smsBody;
    else emailHtml = avec.emailHtml;
  }

  // Vidéothèque : l'envoi de la vidéo est tracé (EnvoiVideo) selon le sort du canal qui la porte.
  const marquerVideo = (canal: CanalPrincipal, ok: boolean, erreur?: string) => {
    if (video?.envoiId && video.canal === canal) return marquerEnvoiRappel(video.envoiId, ok, erreur).catch(ignorerErreur("videotheque"));
  };

  const envoi: ContexteEnvoi = { categorie: "CLIENT_TRANSACTION", automatique: true, leadId: lead.id, source: `rappel RDV${payload.appointmentId ? "" : " (fiche)"}` };
  // Numéro désabonné des textos (STOP) : pas de texto ; le courriel part s'il y a une adresse, sinon tâche pour l'admin.
  const smsDesabonne = phone ? await texteDesabonne(lead.chatGuid ?? phone, smsBody, envoi) : false;
  if (smsDesabonne) {
    journal.info(`[jobs] rappel RDV — texto non envoyé (numéro désabonné), lead ${lead.id}`);
    await marquerVideo("SMS", false, "numéro désabonné des textos");
    if (!email) await tacheRappelNonEnvoye({ leadId: lead.id }, `rappel-rdv-desabonne:${job.id}`, lead.title, dateStr, heureStr);
  }

  if (phone && !smsDesabonne) {
    try {
      await sendSms({ id: lead.id, chatGuid: lead.chatGuid, phone }, smsBody, envoi);
      await (await prismaOrg()).db.leadMessage.create({
        data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: smsBody, aiGenerated: false },
      });
      await marquerVideo("SMS", true);
    } catch (e) {
      journal.error("[jobs] rappel RDV — texto échoué :", e);
      await marquerVideo("SMS", false, (e as Error)?.message);
    }
  }

  if (email) {
    try {
      await sendEmail({ to: email, subject: sujet, html: emailHtml, envoi });
      await (await prismaOrg()).db.leadMessage.create({
        data: { organizationId: await getOrgId(), leadId: lead.id, channel: "EMAIL", direction: "OUTBOUND", body: `[Courriel] Rappel ${appel ? "appel" : "RDV"} — ${dateStr} à ${heureStr}${video?.canal === "EMAIL" ? " (avec la vidéo de préparation)" : ""}`, aiGenerated: false },
      });
      await marquerVideo("EMAIL", true);
    } catch (e) {
      journal.error("[jobs] rappel RDV — courriel échoué :", e);
      await marquerVideo("EMAIL", false, (e as Error)?.message);
    }
  }

  if (!phone && !email) {
    journal.error(`[jobs] rappel RDV : aucun moyen de contact pour le lead ${lead.id} (${lead.title})`);
  }
}

/**
 * Le numéro est-il désabonné des textos (STOP) ? Lu tout de suite, quel que soit le mode de la garde : un rappel ne
 * part jamais par texto à un numéro désabonné (avant L1-01, le lead optOut ne recevait rien du tout). Lecture en échec :
 * faux (la garde de sendText revérifie à l'envoi).
 */
async function texteDesabonne(destinataire: string, texte: string, envoi: ContexteEnvoi): Promise<boolean> {
  try {
    return (await refusEnvoi("SMS", destinataire, texte, envoi)) === "DESABONNE";
  } catch (e) {
    journal.warn("[jobs] rappel RDV — désabonnement illisible, la garde d'envoi tranchera :", (e as Error)?.message);
    return false;
  }
}

/** Rappel impossible (numéro désabonné, aucune adresse) : tâche pour l'admin, une par job. Au mieux. */
async function tacheRappelNonEnvoye(cible: { leadId?: string; clientId?: string }, cle: string, nom: string, dateStr: string, heureStr: string): Promise<void> {
  try {
    const { db, orgId } = await prismaOrg();
    if (await db.todo.findFirst({ where: { origine: "RAPPEL_RDV", sourceRef: cle }, select: { id: true } })) return;
    await db.todo.create({
      data: {
        organizationId: orgId,
        titre: `📞 Rappeler le RDV à ${nom}`.slice(0, 100),
        description: `Rappel du rendez-vous du ${dateStr} à ${heureStr} non envoyé : le numéro s'est désabonné des textos (STOP) et la fiche n'a aucune adresse courriel. Le rappeler par téléphone si besoin.`,
        priorite: "HAUTE",
        statut: "A_FAIRE",
        origine: "RAPPEL_RDV",
        sourceRef: cle,
        leadId: cible.leadId ?? null,
        clientId: cible.clientId ?? null,
      },
    });
  } catch (e) {
    journal.warn("[jobs] rappel RDV — tâche « rappel non envoyé » non créée :", (e as Error)?.message);
  }
}

/**
 * Vidéo à joindre à ce rappel : première rencontre du lead, canal principal joignable, et vidéo de la vidéothèque pour
 * le moment « avant la rencontre » et le TYPE du lead (intérieur / terrassement ; inconnu → intérieur). Case vide ou
 * inactive = rappel sans vidéo. Toujours « au mieux » : un pépin ici n'empêche jamais le rappel lui-même.
 */
async function videoPourRappel(leadId: string, rdvDate: Date, appointmentId: string | undefined, phone: string | null, email: string | null): Promise<(VideoRappel & { canal: CanalPrincipal; envoiId: string }) | null> {
  try {
    if (!(await estPremiereRencontre(leadId, rdvDate, appointmentId))) return null;
    const canal = await canalPrincipal(leadId, phone, email);
    if (!canal) return null;
    const v = await preparerVideoRappel(leadId, appointmentId ?? null, canal, canal === "SMS" ? phone : email);
    if (!v) return null;
    return { lien: v.lien, poster: v.poster, canal, envoiId: v.envoiId };
  } catch (e) {
    journal.warn("[jobs] rappel RDV — vidéo de préparation ignorée :", (e as Error).message);
    return null;
  }
}

/**
 * Rappel d'un RDV fixé sur une fiche CLIENT (Client.rdvAt) : texto + courriel, comme pour un lead.
 * Rien n'est envoyé si le RDV a été déplacé ou retiré depuis (un autre job porte la nouvelle date).
 */
export async function handleRappelRdvClient(job: JobMin): Promise<void> {
  const payload = job.payload as { clientId: string; prevuA?: string };
  const client = await (await prismaOrg()).db.client.findUnique({
    where: { id: payload.clientId },
    include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } },
  });
  if (!client || !dateToujoursPrevue(client.rdvAt, payload.prevuA)) return;
  const rdvDate = client.rdvAt as Date;

  const nom = client.contacts[0]?.nom ?? client.name;
  const email = client.emailOptOut ? null : (client.email ?? client.contacts[0]?.email ?? null);
  const phone = client.phone ?? client.contacts[0]?.telephone ?? null;
  const { smsBody, emailHtml, sujet, dateStr, heureStr } = textesRappelRdv(await getIdentite(), nom, rdvDate);
  const envoyes: string[] = [];
  const envoi: ContexteEnvoi = { categorie: "CLIENT_TRANSACTION", automatique: true, source: "rappel RDV client" };
  // Numéro désabonné des textos (STOP) : pas de texto ; le courriel part s'il y a une adresse, sinon tâche pour l'admin.
  const smsDesabonne = phone ? await texteDesabonne(phone, smsBody, envoi) : false;
  if (smsDesabonne) {
    journal.info(`[jobs] rappel RDV client — texto non envoyé (numéro désabonné), client ${client.id}`);
    if (!email) await tacheRappelNonEnvoye({ clientId: client.id }, `rappel-rdv-desabonne:${job.id}`, client.name, dateStr, heureStr);
  }

  if (phone && !smsDesabonne) {
    try {
      await startChat(phone, smsBody, envoi);
      envoyes.push(`texto (${phone})`);
    } catch (e) {
      journal.error("[jobs] rappel RDV client — texto échoué :", e);
    }
  }
  if (email) {
    try {
      await sendEmail({ to: email, subject: sujet, html: emailHtml, envoi });
      envoyes.push(`courriel (${email})`);
    } catch (e) {
      journal.error("[jobs] rappel RDV client — courriel échoué :", e);
    }
  }
  if (envoyes.length) {
    await (await prismaOrg()).db.activity.create({
      data: { organizationId: await getOrgId(), clientId: client.id, type: "NOTE", contenu: `📲 Rappel de RDV envoyé par ${envoyes.join(" et ")} : ${smsBody}` },
    });
  } else if (!phone && !email) {
    journal.error(`[jobs] rappel RDV client : aucun moyen de contact pour ${client.id} (${client.name})`);
  }
}

/** Texto au client la veille d'une journée de chantier (planifié par lib/chantier-notifs.ts). */
export async function handleNotifChantier(job: JobMin): Promise<void> {
  const p = job.payload as { phone?: string; projectId?: string; nomClient?: string; heure?: string; taches?: string[]; date?: string };
  if (!p.phone) return;
  // Relu au moment d'envoyer : si les travaux ont été déplacés (ou le projet mis en pause) entre-temps, rien ne part.
  if (p.projectId && p.date && /^\d{4}-\d{2}-\d{2}$/.test(p.date)) {
    const debutJour = new Date(`${p.date}T00:00:00.000Z`);
    const finJour = new Date(`${p.date}T23:59:59.999Z`);
    const encore = await (await prismaOrg()).db.scheduleTask.count({
      where: { projectId: p.projectId, dateDebut: { lte: finJour }, dateFin: { gte: debutJour }, project: { notifClient: true, status: { in: ["PLANIFIE", "EN_COURS"] } } },
    });
    if (!encore) {
      journal.info(`[jobs] avis de chantier annulé : plus de travaux le ${p.date} (projet ${p.projectId})`);
      return;
    }
  }
  const body = composeNotifChantier(await getIdentite(), p);
  await startChat(p.phone, body, { categorie: "CLIENT_TRANSACTION", automatique: true, source: "avis de chantier (veille)" });
  if (p.projectId) {
    await (await prismaOrg()).db.activity.create({
      data: { organizationId: await getOrgId(), projectId: p.projectId, type: "NOTE", contenu: `📲 Texto au client (${p.phone}) : ${body}` },
    });
  }
}
