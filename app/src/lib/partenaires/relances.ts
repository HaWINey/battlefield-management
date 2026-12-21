/**
 * Relances partenaires (L'admin, 2026-11-16 : « pourquoi des rappels sont pas envoyés à ceux non signés,
 * et ceux d'aujourd'hui, est-ce qu'il y a un follow? »). Un seul job RELANCE_PARTENAIRE, deux motifs :
 *
 *   - "entente"      : entente ENVOYEE pas signée → rappel léger à J+5 puis J+12 (n = 1, 2), puis plus rien.
 *                      Planifié par envoyerEntente() à la création de l'entente.
 *   - "conversation" : le partenaire a dit qu'il regarderait / reviendrait (« je regarde ce soir ») et ne
 *                      revient pas → UN petit suivi 3 jours plus tard. Planifié par l'IA (agent.ts, champ
 *                      "relancer") ; jamais pour une fin polie (« je garde ton nom », « je te reviens au besoin »).
 *
 * Jamais de boucle : chaque relance est un job unique. Conversation : une réponse du partenaire après `depuis`
 * l'annule. Entente : s'il a écrit dans les 3 derniers jours, le rappel attend 3 jours après son message. Rien ne part si l'IA est coupée pour lui, s'il est désabonné ou inactif, si
 * l'entente est signée ou annulée. Absence / appel prévu (rappelContactAt ou appelPrevuAt dans le futur) :
 * reportée au lendemain. Envoi en semaine, 10 h, heure de Québec (jamais le soir). Sur le canal de sa
 * conversation, au « je » comme l'IA partenaire, courriel ordinaire dans son fil.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal as journalApp, ignorerErreur } from "@/lib/journal";
import { sendEmail, filCourriel } from "@/lib/gmail";
import { sendText, toE164 } from "@/lib/sms";
import { jourQuebecA } from "@/lib/heures-silence";
import { partiesQuebec, instantQuebec } from "@/lib/fuseau-quebec";
import { nomExpediteur, signataire, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import { contientUnPrix } from "@/lib/marketing/publication";

export const TYPE_JOB_RELANCE = "RELANCE_PARTENAIRE";
export type MotifRelance = "entente" | "conversation";
export interface PayloadRelance {
  referrerId: string;
  motif: MotifRelance;
  n: number;
  /** Instant de référence : toute réponse du partenaire après ce moment annule la relance. */
  depuis: string;
  ententeId?: string;
}

/** Délais (jours) des relances d'entente, à partir de l'envoi. */
export const JOURS_RELANCE_ENTENTE = [5, 12] as const;
export const JOURS_RELANCE_CONVERSATION = 3;
const HEURE_ENVOI = 10;

/** Prochain jour de semaine à 10 h (Québec), au moins `jours` jours après `base`. */
export function momentRelance(base: Date, jours: number): Date {
  let d = jourQuebecA(base, jours, HEURE_ENVOI);
  for (let i = 0; i < 3; i++) {
    const p = partiesQuebec(d);
    const js = new Date(Date.UTC(p.annee, p.mois - 1, p.jour)).getUTCDay(); // 0 = dimanche
    if (js !== 0 && js !== 6) break;
    d = jourQuebecA(d, 1, HEURE_ENVOI);
  }
  return d;
}

/** Le partenaire nous tutoie-t-il? (on lui répond sur le même ton, comme l'IA) */
export function tutoie(entrants: string[]): boolean {
  return entrants.some((t) => /(^|[\s,.!?«(])(tu|toi|t'es|t'as|ton|tes)(?=[\s,.!?»)]|$)/i.test(t.replace(/[’]/g, "'")));
}

/** Texte de la relance (sans salutation : ajoutée par le courriel ou le texto). Pur, testé. */
export function texteRelance(o: { motif: MotifRelance; n: number; tu: boolean; lien?: string | null }): string {
  const { tu, lien } = o;
  if (o.motif === "conversation") {
    return tu
      ? "Petit suivi de mon dernier message : as-tu eu la chance d'y jeter un œil? Pas de presse, je suis là si tu as des questions."
      : "Petit suivi de mon dernier message : avez-vous eu la chance d'y jeter un œil? Pas de presse, je suis là si vous avez des questions.";
  }
  const signe = lien ? ` Elle se signe en ligne en 2 minutes : ${lien}` : "";
  if (o.n <= 1) {
    return tu
      ? `Petit suivi pour l'entente de référencement : as-tu eu le temps d'y jeter un œil? Si tu as une question, je suis là.${signe}`
      : `Petit suivi pour l'entente de référencement : avez-vous eu le temps d'y jeter un œil? Si vous avez une question, je suis là.${signe}`;
  }
  return tu
    ? `Dernier petit rappel pour l'entente de référencement, après je te laisse tranquille. Si le moment n'est pas bon, aucun souci, dis-le-moi simplement.${signe}`
    : `Dernier petit rappel pour l'entente de référencement, après je vous laisse tranquille. Si le moment n'est pas bon, aucun souci, dites-le-moi simplement.${signe}`;
}

async function journal(referrerId: string, summary: string) {
  await (await prismaOrg()).db.auditLog
    .create({ data: { organizationId: await getOrgId(), entityType: "REFERENCEMENT", entityId: referrerId, action: "UPDATE", userId: null, userName: "Relances partenaires", summary: `Relance — ${summary}`.slice(0, 1000) } })
    .catch(ignorerErreur("partenaires/relances"));
}

/** Relances d'une entente qui vient d'être envoyée (J+5 et J+12). Remplace celles déjà prévues. */
export async function planifierRelancesEntente(referrerId: string, ententeId: string, envoyeeAt: Date, opts: { premiere?: Date } = {}): Promise<void> {
  const db = (await prismaOrg()).db;
  await db.scheduledJob.updateMany({
    where: { type: TYPE_JOB_RELANCE, status: "PENDING", AND: [{ payload: { path: ["referrerId"], equals: referrerId } }, { payload: { path: ["motif"], equals: "entente" } }] },
    data: { status: "CANCELLED" },
  });
  const orgId = await getOrgId();
  const premiere = opts.premiere ?? momentRelance(envoyeeAt, JOURS_RELANCE_ENTENTE[0]);
  const seconde = opts.premiere ? momentRelance(premiere, JOURS_RELANCE_ENTENTE[1] - JOURS_RELANCE_ENTENTE[0]) : momentRelance(envoyeeAt, JOURS_RELANCE_ENTENTE[1]);
  await db.scheduledJob.createMany({
    data: [premiere, seconde].map((runAt, i) => ({
      organizationId: orgId,
      type: TYPE_JOB_RELANCE,
      runAt,
      status: "PENDING",
      payload: { referrerId, motif: "entente", n: i + 1, depuis: envoyeeAt.toISOString(), ententeId } satisfies PayloadRelance as never,
    })),
  });
}

/** Un petit suivi de conversation dans 3 jours (remplace celui déjà prévu). */
export async function planifierRelanceConversation(referrerId: string, maintenant = new Date(), jours = JOURS_RELANCE_CONVERSATION): Promise<void> {
  const db = (await prismaOrg()).db;
  await db.scheduledJob.updateMany({
    where: { type: TYPE_JOB_RELANCE, status: "PENDING", AND: [{ payload: { path: ["referrerId"], equals: referrerId } }, { payload: { path: ["motif"], equals: "conversation" } }] },
    data: { status: "CANCELLED" },
  });
  await db.scheduledJob.create({
    data: {
      organizationId: await getOrgId(),
      type: TYPE_JOB_RELANCE,
      runAt: momentRelance(maintenant, jours),
      status: "PENDING",
      payload: { referrerId, motif: "conversation", n: 1, depuis: maintenant.toISOString() } satisfies PayloadRelance as never,
    },
  });
}

const expediteur = async (): Promise<IdentiteExpediteur> => (await import("@/lib/actions/partenaire-followup")).identiteExpediteur();

export type IssueRelance = "envoye" | "rien" | "reporte";

/** Handler du job RELANCE_PARTENAIRE. Une erreur d'envoi remonte → nouvel essai différé par le répartiteur. */
export async function traiterRelancePartenaire(job: { id: string; payload: unknown }, maintenant = new Date()): Promise<IssueRelance> {
  const p = job.payload as PayloadRelance;
  const db = (await prismaOrg()).db;
  const r = await db.referrer.findUnique({ where: { id: p.referrerId } });
  if (!r || r.statut === "INACTIF") return "rien";
  const { iaCoupeePour, canalConversation, courrielHtml, prenomDe } = await import("@/lib/partenaires/agent");
  if (await iaCoupeePour(r.id)) return "rien"; // L'admin a repris la conversation à la main

  // Absence (retour prévu) ou appel à venir : on attend le lendemain.
  const attente = [r.rappelContactAt, r.appelPrevuAt].filter((d): d is Date => !!d && d > maintenant).sort((a, b) => b.getTime() - a.getTime())[0];
  if (attente) {
    await db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt: momentRelance(attente, 1) } });
    return "reporte";
  }
  // Pas le soir ni la fin de semaine (job en retard après une panne, par exemple).
  const q = partiesQuebec(maintenant);
  const js = new Date(Date.UTC(q.annee, q.mois - 1, q.jour)).getUTCDay();
  if (js === 0 || js === 6 || q.heure < 9 || q.heure >= 17) {
    const demain = q.heure < 9 && js !== 0 && js !== 6 ? instantQuebec(q.annee, q.mois, q.jour, HEURE_ENVOI) : momentRelance(maintenant, 1);
    await db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt: demain } });
    return "reporte";
  }

  const hist = await db.referrerMessage.findMany({ where: { referrerId: r.id }, orderBy: { createdAt: "asc" }, take: 200 });
  const depuis = new Date(p.depuis);
  const dernierEntrant = [...hist].reverse().find((m) => m.sens === "ENTRANT");
  if (p.motif === "conversation") {
    if (dernierEntrant && dernierEntrant.createdAt > depuis) return "rien"; // il a répondu : la conversation suit son cours
  } else if (dernierEntrant && dernierEntrant.createdAt.getTime() > maintenant.getTime() - JOURS_RELANCE_CONVERSATION * 86_400_000) {
    // Entente : on jase encore avec lui → le rappel attend 3 jours après son dernier message (jamais annulé pour ça).
    await db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt: momentRelance(dernierEntrant.createdAt, JOURS_RELANCE_CONVERSATION) } });
    return "reporte";
  }
  // Une relance déjà partie depuis `depuis` pour ce motif et ce rang (job en double) : rien.
  const dejaRelance = await db.auditLog.count({ where: { entityType: "REFERENCEMENT", entityId: r.id, summary: { startsWith: `Relance — ${p.motif} ${p.n}/` }, createdAt: { gt: depuis } } });
  if (dejaRelance) return "rien";

  const { lienSignatureEntente } = await import("@/lib/partenaires/entente");
  let lien: string | null = null;
  if (p.motif === "entente") {
    const ent = p.ententeId ? await db.ententePartenaire.findUnique({ where: { id: p.ententeId }, select: { id: true, statut: true } }) : null;
    if (!ent || ent.statut !== "ENVOYEE") return "rien";
    lien = lienSignatureEntente(ent.id);
  } else {
    // Une entente en attente a ses propres relances : pas de double message.
    const signeeOuEnvoyee = await db.ententePartenaire.findFirst({ where: { referrerId: r.id, statut: { in: ["ENVOYEE", "SIGNEE"] } }, select: { statut: true } });
    if (signeeOuEnvoyee) return "rien";
  }

  const voulu = canalConversation(hist) ?? (r.email ? "EMAIL" : "SMS");
  const canal = voulu === "SMS" ? (r.phone ? "SMS" : r.email && !r.emailOptOut ? "EMAIL" : null) : r.email && !r.emailOptOut ? "EMAIL" : r.phone ? "SMS" : null;
  if (!canal) return "rien";
  const tu = tutoie(hist.filter((m) => m.sens === "ENTRANT").map((m) => m.corps));
  const texte = texteRelance({ motif: p.motif, n: p.n, tu, lien });
  if (contientUnPrix(texte)) return "rien";
  const identite = await expediteur();
  const prenom = prenomDe(r.nom);

  if (canal === "SMS") {
    const corps = `${prenom ? `${tu ? "Salut" : "Bonjour"} ${prenom}, p` : "P"}${texte.slice(1)} — ${signataire(identite).prenom}`;
    await sendText(toE164(r.phone!), corps, { categorie: "PARTENAIRE", automatique: true, source: "relance partenaire" });
    await db.referrerMessage.create({ data: { organizationId: await getOrgId(), referrerId: r.id, canal: "SMS", sens: "SORTANT", corps } });
  } else {
    // Dans le fil de son dernier courriel s'il y en a un, sinon nouveau sujet.
    const entrantCourriel = [...hist].reverse().find((m) => m.sens === "ENTRANT" && m.canal === "EMAIL" && m.providerId?.startsWith("gmail:"));
    const fil = entrantCourriel ? await filCourriel(entrantCourriel.providerId!.slice(6)).catch(() => null) : null;
    const base = fil?.sujet || (p.motif === "entente" ? `Notre entente de référencement — ${identite.entreprise.nom}` : identite.entreprise.nom);
    const sujet = /^re\s*:/i.test(base) ? base : `Re: ${base}`;
    await sendEmail({
      to: r.email!,
      subject: sujet,
      html: courrielHtml(prenom, texte, identite),
      text: texte,
      fromName: nomExpediteur(identite),
      threadId: fil?.threadId ?? undefined,
      inReplyTo: fil?.messageId ?? undefined,
      envoi: { categorie: "PARTENAIRE", automatique: true, source: "relance partenaire" },
    });
    await db.referrerMessage.create({ data: { organizationId: await getOrgId(), referrerId: r.id, canal: "EMAIL", sens: "SORTANT", sujet, corps: texte } });
  }
  await db.referrer.update({ where: { id: r.id }, data: { dernierContactAt: maintenant } }).catch(ignorerErreur("partenaires/relances"));
  await journal(r.id, `${p.motif} ${p.n}/${p.motif === "entente" ? JOURS_RELANCE_ENTENTE.length : 1} envoyée par ${canal === "SMS" ? "texto" : "courriel"}`);
  journalApp.info(`[relance-partenaire] ${p.motif} ${p.n} → ${r.nom} (${canal})`);
  return "envoye";
}
