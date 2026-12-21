import { journal } from "@/lib/journal";
/**
 * Planification des suivis automatiques après envoi d'une soumission.
 * Crée des ScheduledJob de type SUIVI_SOUMISSION à J+2 (courriel), J+5 (texto) et J+10 (courriel), un canal à la fois
 * (phase 2 de la refonte des relances, 2026-12-05 ; décisions selon les ouvertures : lib/soumissions/relance-decision.ts).
 * traiterSuiviSoumission() est le handler partagé des deux workers
 * (/api/worker/jobs et /api/worker/poll) pour l'envoi de ces suivis.
 */

import { lireCadences } from "@/lib/leads/cadences";
import { getIdentite } from "@/lib/organisation/parametres";
import { Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { isQuietHours, sendSms } from "@/lib/orchestrator";
import { finHeuresSilence, jourQuebecA } from "@/lib/heures-silence";
import { sendEmail } from "@/lib/gmail";
import { estContactInterne, lienCrm, texterAdmin } from "@/lib/notify-admin";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { annulerSuivisLead, htmlRelance } from "@/lib/actions/lead-followup";
import { CANAL_SUIVI_SOUMISSION, decisionSuiviSoumission, vuesPourRelance, type CanalRelance } from "@/lib/soumissions/relance-decision";
import { surOuvertureSoumission } from "@/lib/soumissions/a-signer";

/**
 * `quoteId` : la soumission relancée. Un lead peut avoir plusieurs soumissions (projets différents) : chaque
 * soumission a ses propres relances (les jobs d'avant, sans quoteId, valent pour tout le lead).
 */
export async function planifierSuivisSoumission(leadId: string, quoteId?: string): Promise<void> {
  // Délais réglables par organisation (phase 4 : lib/leads/cadences.ts) ; les clés « 2j / 5j / 10j » restent les noms d'étape.
  const offsets = (await lireCadences(await getOrgId())).soumission;
  const steps = ["2j", "5j", "10j"];
  const now = new Date();

  for (let i = 0; i < offsets.length; i++) {
    const runAt = jourQuebecA(now, offsets[i], 10); // 10 h le matin, heure de Québec

    await (await prismaOrg()).db.scheduledJob.create({
      data: {
        organizationId: await getOrgId(),
        type: "SUIVI_SOUMISSION",
        runAt,
        status: "PENDING",
        payload: { leadId, ...(quoteId ? { quoteId } : {}), step: steps[i], canal: CANAL_SUIVI_SOUMISSION[steps[i]] ?? "courriel" } as unknown as Prisma.InputJsonValue,
      },
    });
  }
}

/**
 * Marque un devis lié à un lead comme soumission envoyée :
 * Soumission créée/màj, lead → SOUMISSION_ENVOYEE, suivis J+2/5/10 planifiés.
 */
export async function marquerSoumissionEnvoyee(quoteId: string): Promise<void> {
  const quote = await (await prismaOrg()).db.quote.findUnique({ where: { id: quoteId } });
  if (!quote?.leadId) return;
  const leadId = quote.leadId;

  await annulerSuivisRestants(leadId, quoteId); // pas de doublons si renvoyée (les relances des autres soumissions restent)
  await annulerSuivisLead(leadId); // le réengagement laisse place au suivi de soumission
  const existante = await (await prismaOrg()).db.soumission.findFirst({ where: { quoteId } });
  if (existante) {
    await (await prismaOrg()).db.soumission.update({
      where: { id: existante.id },
      data: { statut: "ENVOYEE", montant: quote.total, envoyeeAt: new Date() },
    });
  } else {
    await (await prismaOrg()).db.soumission.create({
      data: { organizationId: await getOrgId(), leadId, quoteId, statut: "ENVOYEE", montant: quote.total, envoyeeAt: new Date() },
    });
  }
  // Machine à états IA + étape Kanban : le lead bascule à « Soumission ». Sauf s'il a déjà un projet signé (gagné, en
  // cours, fini) : une 2e soumission pour un autre projet ne ramène pas le chantier en arrière dans le tableau.
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, select: { stage: true } });
  if (!lead || !ETAPES_AVEC_PROJET.includes(lead.stage)) {
    await (await prismaOrg()).db.lead.update({
      where: { id: leadId },
      data: { engagementStatus: "SOUMISSION_ENVOYEE", stage: "SOUMISSION" },
    });
  }
  await planifierSuivisSoumission(leadId, quoteId);
}

/** Étapes d'un lead qui a déjà un projet signé. */
const ETAPES_AVEC_PROJET: string[] = ["GAGNE", "EN_COURS", "FINI"];

/**
 * Sans `quoteId` : toutes les relances de soumission du lead (lead perdu, converti, client qui répond).
 * Avec `quoteId` : seulement celles de CETTE soumission (et celles d'avant, sans soumission précise) — les relances
 * d'une autre soumission du même lead continuent.
 */
export async function annulerSuivisRestants(leadId: string, quoteId?: string): Promise<void> {
  if (quoteId) {
    const jobs = await (await prismaOrg()).db.scheduledJob.findMany({
      where: { type: "SUIVI_SOUMISSION", status: "PENDING", payload: { path: ["leadId"], equals: leadId } },
      select: { id: true, payload: true },
    });
    const ids = jobs.filter((j) => { const q = (j.payload as { quoteId?: string } | null)?.quoteId; return !q || q === quoteId; }).map((j) => j.id);
    if (ids.length) await (await prismaOrg()).db.scheduledJob.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "CANCELLED" } });
    return;
  }
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: {
      type: "SUIVI_SOUMISSION",
      status: "PENDING",
      payload: { path: ["leadId"], equals: leadId },
    },
    data: { status: "CANCELLED" },
  });
}

/** Texte d'une relance de soumission (gabarit) ; null : étape inconnue. Jamais de prix (convention). */
export function texteSuiviSoumission(step: string, prenom: string, typeProjet: string, entreprise: string): string | null {
  const gabarits: Record<string, string> = {
    "2j": `Bonjour ${prenom}, avez-vous eu la chance de regarder la soumission pour votre projet de ${typeProjet}? Je reste disponible pour vos questions.`,
    "5j": `Bonjour ${prenom}, je fais un suivi sur votre soumission. Y a-t-il des points à clarifier ou à ajuster?`,
    "2j-recue": `Bonjour ${prenom}, je voulais m'assurer que vous avez bien reçu votre soumission pour votre projet de ${typeProjet}. Le lien pour la consulter est dans le courriel que je vous ai envoyé (pensez à regarder vos courriels indésirables). Voulez-vous que je vous la renvoie?`,
    "10j": `Dernier suivi de ${entreprise} concernant votre soumission. Si c'est toujours d'actualité, faites-moi signe et on planifie les travaux. Bonne journée!`,
  };
  return gabarits[step] ?? null;
}

export type IssueSuivi = "envoye" | "annule" | "saute" | "reporte";

/**
 * Traite un job SUIVI_SOUMISSION échu. Handler partagé des deux workers.
 * - "envoye"  : suivi envoyé et journalisé — l'appelant clôt le job (DONE).
 * - "annule"  : le lead a répondu depuis l'envoi → suivis restants annulés,
 *               L'admin notifié — l'appelant clôt le job.
 * - "saute"   : lead/soumission plus admissible — l'appelant clôt le job.
 * - "reporte" : heures de silence — le job a déjà été replanifié (PENDING,
 *               runAt à la fin de la plage) — l'appelant NE clôt PAS le job.
 */
/** + Pas sûr / Plus tard / À relancer : l'équipe a repris la main (lib/leads/etapes.ts).
 *  + Correction soumission : on ne relance pas une soumission que le client a demandé de corriger ;
 *    le renvoi de la soumission corrigée remet le lead à SOUMISSION et replanifie les suivis. */
const ETAPES_TRANCHEES: string[] = ["GAGNE", "EN_COURS", "FINI", "PERDU", "PAS_SUR", "PLUS_TARD", "A_RELANCER", "CORRECTION_SOUMISSION", "SOUMISSION_A_FAIRE", "PROPOSITION_3D"];

export async function traiterSuiviSoumission(job: { id: string; payload: unknown }): Promise<IssueSuivi> {
  const payload = job.payload as { leadId: string; quoteId?: string; step: string; message?: string; canal?: CanalRelance };
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: payload.leadId } });
  if (!lead || lead.optOut) return "saute";
  // Relance d'une soumission précise : c'est ELLE qui décide (une autre soumission signée du même lead, pour un autre
  // projet, n'arrête pas celle-ci). Rattachée à un projet = lead converti à la main : plus de relance.
  const visee = payload.quoteId
    ? await (await prismaOrg()).db.quote.findUnique({ where: { id: payload.quoteId }, select: { status: true, projectId: true } })
    : null;
  if (payload.quoteId && (!visee || visee.status !== "ENVOYE" || visee.projectId)) return "saute";
  const autreProjetSigne = !!visee && ETAPES_AVEC_PROJET.includes(lead.stage);
  if (["PERDU", "OPT_OUT", "NON_QUALIFIE", "HANDOFF"].includes(lead.engagementStatus)) return "saute";
  if (lead.engagementStatus === "GAGNE" && !autreProjetSigne) return "saute";
  // Étape du lead tranchée (converti en projet, en cours, fini, perdu) ou lead archivé : plus de relance.
  // engagementStatus reste souvent à SOUMISSION_ENVOYEE après une conversion (cas Claudine Essai :
  // « Dernier suivi » envoyé le 2026-11-16 alors que le projet existait depuis le 11).
  if ((ETAPES_TRANCHEES.includes(lead.stage) && !autreProjetSigne) || lead.archivedAt) return "saute";

  // Soumission tranchée (acceptée ou refusée) → plus de relance. (Relance d'avant, sans soumission précise : la
  // dernière soumission du lead.)
  if (!visee) {
    const derniereQuote = await (await prismaOrg()).db.quote.findFirst({
      where: { leadId: lead.id },
      orderBy: { updatedAt: "desc" },
      select: { status: true },
    });
    if (derniereQuote && ["ACCEPTE", "REFUSE"].includes(derniereQuote.status)) return "saute";
  }

  // CRITÈRE Phase 5 : le lead a répondu depuis l'envoi de la soumission →
  // la conversation a repris, on annule les suivis restants et on avise l'admin.
  const [dernierInbound, soumission] = await Promise.all([
    (await prismaOrg()).db.leadMessage.findFirst({
      where: { leadId: lead.id, direction: "INBOUND" },
      orderBy: { createdAt: "desc" },
      select: { direction: true, createdAt: true },
    }),
    (await prismaOrg()).db.soumission.findFirst({
      where: { leadId: lead.id, statut: "ENVOYEE", ...(payload.quoteId ? { quoteId: payload.quoteId } : {}) },
      orderBy: { envoyeeAt: "desc" },
      select: { envoyeeAt: true },
    }),
  ]);
  if (
    dernierInbound &&
    (!soumission?.envoyeeAt || dernierInbound.createdAt > soumission.envoyeeAt)
  ) {
    await annulerSuivisRestants(lead.id);
    return "annule";
  }

  // Heures de silence : reporter à la fin de la plage plutôt qu'envoyer.
  if (isQuietHours(new Date(), process.env.QUIET_HOURS)) {
    const runAt = finHeuresSilence(new Date(), process.env.QUIET_HOURS);
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt } });
    return "reporte";
  }

  const qd = (lead.qualificationData as Record<string, unknown>) ?? {};
  const prenom = (qd.prenom as string) ?? lead.title.split(" ")[0];
  const typeProjet = (qd.type_projet as string) ?? "construction";
  const identite = await getIdentite();
  const { db, orgId } = await prismaOrg();

  const contact = await db.contact.findFirst({ where: { leadId: lead.id, email: { not: null } }, orderBy: { ordre: "asc" }, select: { email: true } });
  const email = contact?.email ?? null;
  // Fiche d'essai faite avec le numéro ou le courriel de l'admin / Jean : aucune relance « client » vers eux.
  if (estContactInterne(lead.phone, email)) {
    await annulerSuivisRestants(lead.id);
    return "saute";
  }

  // Le client a répondu au courriel de la soumission (ces réponses ne sont pas dans LeadMessage) : on arrête.
  if (email && soumission?.envoyeeAt) {
    try {
      const { aEcritDepuis } = await import("@/lib/gmail");
      if (await aEcritDepuis(email, soumission.envoyeeAt.getTime())) {
        await annulerSuivisRestants(lead.id, payload.quoteId);
        await db.activity
          .create({ data: { organizationId: orgId, type: "NOTE", leadId: lead.id, contenu: "Le client a répondu par courriel après la soumission : relances automatiques arrêtées." } })
          .catch(() => undefined);
        await texterAdmin(`📧 ${lead.title} a répondu par courriel à sa soumission : relances arrêtées, à toi de lui répondre. ${lienCrm(`/leads/${lead.id}`)}`, {
          equipe: false,
          cle: `reponse-courriel:${lead.id}`,
          delaiMs: 24 * 3600_000,
        }).catch(() => undefined);
        return "annule";
      }
    } catch (err) {
      // Gmail indisponible : on n'empêche pas la relance (les textos entrants restent détectés).
      journal.warn(`[suivi] vérification des réponses courriel impossible (lead ${lead.id}) :`, (err as Error).message);
    }
  }

  // Un canal à la fois, et les ouvertures du lien décident (lib/soumissions/relance-decision.ts).
  const decision = decisionSuiviSoumission(payload.step, payload.canal, await vuesPourRelance(lead.id, payload.quoteId));
  if (decision.action === "appeler") {
    // Soumission ouverte plusieurs fois : un appel vaut mieux qu'un message générique (tâche « appeler », une seule fois).
    if (payload.quoteId) await surOuvertureSoumission(orgId, payload.quoteId).catch((e: Error) => journal.warn("[suivi] tâche d'appel :", e.message));
    await db.activity
      .create({ data: { organizationId: orgId, type: "NOTE", leadId: lead.id, contenu: `Relance ${payload.step} remplacée par un appel : la soumission a été ouverte ${decision.vues} fois cette semaine.` } })
      .catch(() => undefined);
    return "saute";
  }

  // Texte modifié à la main dans le plan de suivi de la fiche (2026-12-05) : il remplace le gabarit.
  const body = payload.message?.trim() || texteSuiviSoumission(decision.variante, prenom, typeProjet, identite.nom);
  if (!body) return "saute";
  const sujet = `Suivi de votre soumission — ${identite.nom}`;

  const disponibles: Record<CanalRelance, boolean> = { texto: Boolean(lead.phone || lead.chatGuid), courriel: Boolean(email) };
  const autre: CanalRelance = decision.canal === "texto" ? "courriel" : "texto";
  const ordre = [decision.canal, autre].filter((c) => disponibles[c]);
  if (ordre.length === 0) return "saute";

  const envoi = { categorie: "CLIENT_RELATION", automatique: true, leadId: lead.id, source: `relance soumission ${payload.step}` } as const;
  const erreurs: string[] = [];
  let refus = 0;
  for (const canal of ordre) {
    try {
      if (canal === "texto") {
        const providerId = await sendSms(lead, body, envoi);
        await db.leadMessage.create({ data: { organizationId: orgId, leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body, aiGenerated: false, providerId: providerId ?? null } });
      } else {
        await sendEmail({ to: email!, subject: sujet, html: htmlRelance(identite, body), envoi });
        await db.leadMessage.create({ data: { organizationId: orgId, leadId: lead.id, channel: "EMAIL", direction: "OUTBOUND", body: `[Courriel] ${body}`, aiGenerated: false } });
      }
      if (canal !== decision.canal && refus === 0) {
        await texterAdmin(`⚠️ Relance soumission ${payload.step} de ${lead.title} : ${decision.canal} ${erreurs.length ? `en échec (${erreurs[0]?.slice(0, 120)})` : "absent"}, partie par ${canal}.`, {
          equipe: false,
          cle: `canal-panne:${decision.canal}`,
        }).catch(() => undefined);
      }
      return "envoye";
    } catch (err) {
      erreurs.push(`${canal} : ${(err as Error).message}`);
      if (estEnvoiRefuse(err)) refus++;
      else journal.error(`[suivi] échec ${canal} (lead ${lead.id}, étape ${payload.step}) :`, (err as Error).message);
    }
  }
  if (refus === erreurs.length) {
    // Refus de la garde d'envoi (L1-01) sur chaque canal tenté : définitif, sans réessai ni alerte ; relances arrêtées.
    journal.warn(`[suivi] relance soumission ${payload.step} refusée par la garde d'envoi (lead ${lead.id}) : ${erreurs.join(" · ")} — relances arrêtées`);
    await annulerSuivisRestants(lead.id);
    return "saute";
  }
  await texterAdmin(`⚠️ Suivi ${payload.step} impossible pour ${lead.title} — ${erreurs.join(" · ")}. Le job sera réessayé. ${lienCrm(`/leads/${lead.id}`)}`, {
    equipe: false,
    cle: `relance-echec:${lead.id}`,
    delaiMs: 24 * 3600_000,
  });
  throw new Error(`Suivi non livré (${erreurs.join(" · ")})`);
}
