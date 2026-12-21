/**
 * Rappels de paiement d'un projet : un job RAPPEL_PAIEMENT se replanifie
 * toutes les semaines jusqu'à ce que le projet soit marqué payé (ou que les
 * rappels soient désactivés). Handler partagé des deux workers
 * (/api/worker/jobs et /api/worker/poll) — même patron que les suivis :
 * « reporte » = le job a été replanifié, l'appelant NE le clôt PAS.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { isQuietHours } from "@/lib/orchestrator";
import { finHeuresSilence, jourQuebecA } from "@/lib/heures-silence";
import { startChat } from "@/lib/sms";
import { sendEmail } from "@/lib/gmail";
import { IntegrationAbsente } from "@/lib/organisation/integrations";
import { estBoiteAbsente } from "@/lib/courriel/boite";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { getIdentite } from "@/lib/organisation/parametres";
import { accentDocuments } from "@/lib/marque/marque";
import { publicInvoiceUrl } from "@/lib/public-link";

const INTERVALLE_JOURS = 7;

export async function planifierRappelsPaiement(projectId: string): Promise<void> {
  await annulerRappelsPaiement(projectId); // pas de doublons
  const runAt = jourQuebecA(new Date(), INTERVALLE_JOURS, 10); // 10 h, heure de Québec
  await (await prismaOrg()).db.scheduledJob.create({
    data: {
      organizationId: await getOrgId(),
      type: "RAPPEL_PAIEMENT",
      runAt,
      status: "PENDING",
      payload: { projectId } as unknown as Prisma.InputJsonValue,
    },
  });
}

export async function annulerRappelsPaiement(projectId: string): Promise<void> {
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: {
      type: "RAPPEL_PAIEMENT",
      status: "PENDING",
      payload: { path: ["projectId"], equals: projectId },
    },
    data: { status: "CANCELLED" },
  });
}

export type IssueRappelPaiement = "saute" | "reporte";

export async function traiterRappelPaiement(job: {
  id: string;
  payload: unknown;
}): Promise<IssueRappelPaiement> {
  const { projectId } = job.payload as { projectId: string };
  const project = await prismaPourOrg(prisma, await getOrgId()).project.findUnique({
    where: { id: projectId },
    include: { client: true },
  });
  if (!project || project.paye || !project.rappelsPaiement || project.status === "ANNULE") {
    return "saute";
  }

  // Heures de silence : reporter à la fin de la plage.
  if (isQuietHours(new Date(), process.env.QUIET_HOURS)) {
    const runAt = finHeuresSilence(new Date(), process.env.QUIET_HOURS);
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt } });
    return "reporte";
  }

  // Facture ouverte du projet → lien public (les montants restent dans le PDF).
  const invoice = await prismaPourOrg(prisma, await getOrgId()).invoice.findFirst({
    where: { projectId, statut: { in: ["ENVOYEE", "EN_RETARD"] } },
    orderBy: { date: "desc" },
    select: { id: true, numero: true },
  });
  const lien = invoice ? publicInvoiceUrl(invoice.id) : null;

  const prenom = project.client.name.split(" ")[0];
  const { nom: entreprise, marque } = await getIdentite();
  // Bouton à la couleur de la marque (Exemple : #db2777, inchangé).
  const couleurBouton = accentDocuments(marque);
  const smsBody =
    `Bonjour ${prenom}! Petit rappel amical de ${entreprise} concernant le paiement de vos travaux (${project.name}).` +
    (lien ? ` Vous pouvez consulter votre facture ici : ${lien}` : "") +
    ` Si le paiement est déjà fait, merci d'ignorer ce message. 😊`;

  let smsOk = false;
  let emailOk = false;
  const erreurs: string[] = [];
  /** Erreurs de CONFIGURATION de l'entreprise (boîte ou Twilio absents) ou envoi refusé par la garde : un réessai n'y changera rien. */
  const configuration: Error[] = [];
  const estConfig = (e: unknown) => e instanceof IntegrationAbsente || estBoiteAbsente(e) || estEnvoiRefuse(e);
  const envoi = { categorie: "CLIENT_TRANSACTION", automatique: true, source: "rappel de paiement" } as const;

  if (project.client.phone) {
    try {
      await startChat(project.client.phone, smsBody, envoi);
      smsOk = true;
    } catch (e) {
      erreurs.push(`texto : ${(e as Error).message.slice(0, 120)}`);
      if (estConfig(e)) configuration.push(e as Error);
    }
  }
  if (project.client.email) {
    try {
      await sendEmail({
        to: project.client.email,
        subject: `Rappel de paiement — ${project.name}`,
        html:
          `<p>Bonjour ${project.client.name},</p>` +
          `<p>Petit rappel amical concernant le paiement de vos travaux (<strong>${project.name}</strong>).</p>` +
          (lien
            ? `<p><a href="${lien}" style="display:inline-block;background:${couleurBouton};color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">Consulter ma facture</a></p>` +
              `<p style="font-size:12px;color:#6b7280">Ou copiez ce lien : ${lien}</p>`
            : "") +
          `<p>Si le paiement est déjà fait, merci d'ignorer ce courriel. Pour toute question, répondez simplement — ça nous fera plaisir d'en discuter.</p>` +
          `<p>Merci de votre confiance,<br/>L'équipe ${entreprise}</p>`,
        envoi,
      });
      emailOk = true;
    } catch (e) {
      erreurs.push(`courriel : ${(e as Error).message.slice(0, 120)}`);
      if (estConfig(e)) configuration.push(e as Error);
    }
  }

  if (!smsOk && !emailOk) {
    // Toutes les causes sont de la configuration : l'erreur d'origine remonte (échec définitif, aucune alerte de bogue).
    if (configuration.length && configuration.length === erreurs.length) throw configuration[configuration.length - 1];
    // Rien n'est parti → on remonte l'erreur, le job reste PENDING (réessai).
    throw new Error(
      `Rappel de paiement non livré (${erreurs.join(" · ") || "aucune coordonnée au dossier"})`,
    );
  }

  await (await prismaOrg()).db.activity.create({
    data: {
      organizationId: await getOrgId(),
      projectId,
      clientId: project.clientId,
      type: "NOTE",
      contenu: `💰 Rappel de paiement envoyé au client (${[smsOk && "texto", emailOk && "courriel"].filter(Boolean).join(" + ")})${invoice ? ` — facture ${invoice.numero}` : ""}.`,
    },
  });

  // Prochain rappel dans une semaine (jusqu'à « payé »).
  const runAt = jourQuebecA(new Date(), INTERVALLE_JOURS, 10); // 10 h, heure de Québec
  await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt } });
  return "reporte";
}
