import { journal } from "@/lib/journal";
/**
 * Suivi automatique des NOUVEAUX leads qui n'ont pas répondu au premier contact
 * (Jean). Crée des ScheduledJob de type SUIVI_LEAD à J+2, J+4 et J+7.
 * S'arrête net dès que le lead répond (message entrant) ou avance (soumission).
 *
 * Distinct de SUIVI_SOUMISSION (relances APRÈS l'envoi d'une soumission) :
 * ici on relance un lead silencieux AVANT toute soumission, pour le réengager.
 * `traiterSuiviLead()` est le handler partagé des deux workers (/jobs et /poll).
 */

import { lireCadences } from "@/lib/leads/cadences";
import { Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { isQuietHours, sendSms } from "@/lib/orchestrator";
import { finHeuresSilence, jourQuebecA } from "@/lib/heures-silence";
import { sendEmail } from "@/lib/gmail";
import { estContactInterne, lienCrm, texterAdmin } from "@/lib/notify-admin";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { prenomSignataire, presentation } from "@/lib/organisation/voix";
import { lireObjectifIa } from "@/lib/ia-leads/objectif-reglage";

/** Statuts où un nouveau lead n'a plus besoin de relance de réengagement. */
/** Étapes où le réengagement ne part pas : déjà en soumission, ou l'équipe a repris la main (lib/leads/etapes.ts). */
const ETAPES_SANS_RELANCE: string[] = ["SOUMISSION_A_FAIRE", "PROPOSITION_3D", "SOUMISSION", "CORRECTION_SOUMISSION", "EN_ATTENTE", "PAS_SUR", "PLUS_TARD", "A_RELANCER", "GAGNE", "EN_COURS", "FINI", "PERDU"];

const STATUTS_TERMINES = [
  "GAGNE", "PERDU", "OPT_OUT", "NON_QUALIFIE", "HANDOFF", "SOUMISSION_ENVOYEE",
];

export type CodeSansRelance = "DESABONNE" | "ARCHIVE" | "PORTE_A_PORTE" | "CLOS" | "ETAPE" | "A_REPONDU" | "RDV" | "MESSAGERIE" | "SOUMISSION" | "AUCUN_CANAL";

/**
 * Pourquoi la séquence de relances ne partirait pas (null = elle part) — code PUR (L2A-06), partagé par le job
 * (traiterSuiviLead) et le bouton « Démarrer les relances » (demarrerSuiviLead), pour que le bouton dise la vérité.
 * Les indices coûteux (réponse, RDV, Messenger, soumission, canal) sont fournis par l'appelant ; absents = faux.
 */
export function raisonSansRelance(
  lead: { optOut: boolean; archivedAt: Date | null; source: string | null; engagementStatus: string; stage: string },
  f: { aRepondu?: boolean; aUnRdv?: boolean; jaseSurMessagerie?: boolean; aUneSoumission?: boolean; aUnCanal?: boolean } = {},
): { code: CodeSansRelance; message: string } | null {
  if (lead.optOut) return { code: "DESABONNE", message: "Ce lead s'est désabonné — aucun suivi automatique." };
  if (lead.archivedAt) return { code: "ARCHIVE", message: "Ce lead est archivé — aucun suivi automatique." };
  if (lead.source === "PORTE_A_PORTE") return { code: "PORTE_A_PORTE", message: "Lead du porte-à-porte : jamais de relances automatiques (confirmation et rappel du RDV seulement)." };
  if (STATUTS_TERMINES.includes(lead.engagementStatus) || ["GAGNE", "EN_COURS", "FINI", "PERDU"].includes(lead.stage)) {
    return { code: "CLOS", message: "Ce lead est déjà clos (ou sa soumission est partie) — pas de relances de premier contact." };
  }
  if (ETAPES_SANS_RELANCE.includes(lead.stage)) {
    return { code: "ETAPE", message: "À cette étape, les relances de premier contact ne partent pas : change l'étape, ou fais une tâche ou un texto à la main." };
  }
  if (f.aRepondu) return { code: "A_REPONDU", message: "Ce client a déjà répondu : fais une tâche ou un texto à la main." };
  if (f.aUnRdv || lead.stage === "RDV_BOOKE" || ["RDV_PRIS", "QUALIFIE"].includes(lead.engagementStatus)) {
    return { code: "RDV", message: "Ce client a un rendez-vous au dossier : les relances ne partiraient pas." };
  }
  if (f.jaseSurMessagerie) return { code: "MESSAGERIE", message: "Ce client jase sur Messenger / Instagram : une seule conversation à la fois, réponds-lui là." };
  if (f.aUneSoumission) return { code: "SOUMISSION", message: "Une soumission existe déjà : ce sont les suivis de soumission qui prennent le relais." };
  if (f.aUnCanal === false) return { code: "AUCUN_CANAL", message: "Aucun courriel ni téléphone au dossier : aucune relance ne peut partir." };
  return null;
}

/**
 * Raison (message en clair) pour laquelle « Démarrer les relances » ne servirait à rien, null sinon. Un lead dont
 * les suivis ont été arrêtés à la main (HANDOFF) peut redémarrer : demarrerSuiviLead le remet en CONTACTE_AUTO.
 */
export async function pourquoiPasDeRelance(leadId: string): Promise<string | null> {
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: { id: true, phone: true, chatGuid: true, optOut: true, archivedAt: true, source: true, engagementStatus: true, stage: true },
  });
  if (!lead) return "Lead introuvable.";
  const enCours = { ...lead, engagementStatus: lead.engagementStatus === "HANDOFF" ? "CONTACTE_AUTO" : lead.engagementStatus };
  const base = raisonSansRelance(enCours);
  if (base) return base.message;
  const contact = await db.contact.findFirst({ where: { leadId, email: { not: null } }, orderBy: { ordre: "asc" }, select: { email: true } });
  const r = raisonSansRelance(enCours, {
    aRepondu: Boolean(await db.leadMessage.findFirst({ where: { leadId, direction: "INBOUND" }, select: { id: true } })),
    aUnRdv: await aUnRendezVous(leadId),
    aUneSoumission: Boolean(await db.soumission.findFirst({ where: { leadId }, select: { id: true } })),
    // planifierSuivisLead ne crée rien sans courriel ni téléphone.
    aUnCanal: Boolean(contact?.email || lead.phone),
  });
  if (r) return r.message;
  if (await jaseSurMessagerie(leadId, lead.phone)) return raisonSansRelance(enCours, { jaseSurMessagerie: true })?.message ?? null;
  return null;
}

/** Canal d'une étape de la séquence. Un seul canal par message (décision de l'admin, 2026-11-21 : « c'est trop »). */
export type CanalSuivi = "courriel" | "texto";

export interface EtapeSuivi {
  step: "bascule" | "2j" | "4j" | "7j";
  canal: CanalSuivi;
}

/**
 * Séquence de premier contact d'un nouveau lead, UN canal à la fois (L'admin, 2026-11-21) :
 * courriel d'abord ; pas de réponse après 2 h → texto (« bascule ») ; puis J+4 par courriel et J+7 par texto.
 * `premier` = canal du premier message déjà envoyé à l'arrivée du lead (null : relances redémarrées à la main ou
 * visualiseur, sans premier message → J+2 texto, J+4 courriel, J+7 texto). Un canal absent est remplacé par l'autre.
 * Les leads Messenger/Instagram sont gérés par ChatbotX (aucun texto ni courriel automatique).
 */
export function sequenceSuivi(o: { courriel: boolean; texto: boolean; premier: CanalSuivi | null }): EtapeSuivi[] {
  if (!o.courriel && !o.texto) return [];
  const pref = (c: CanalSuivi): CanalSuivi => (c === "courriel" ? (o.courriel ? "courriel" : "texto") : o.texto ? "texto" : "courriel");
  const etapes: EtapeSuivi[] = [];
  if (o.premier === "courriel" && o.texto) etapes.push({ step: "bascule", canal: "texto" });
  if (o.premier === null) etapes.push({ step: "2j", canal: pref("texto") });
  etapes.push({ step: "4j", canal: pref("courriel") }, { step: "7j", canal: pref("texto") });
  return etapes;
}

/** Délai avant le 2e canal (minutes) — défaut 2 h. */
export function delaiBasculeMinutes(): number {
  const n = Number(process.env.LEAD_BASCULE_MINUTES ?? 120);
  return Number.isFinite(n) && n > 0 ? n : 120;
}

/**
 * Planifie la séquence (voir sequenceSuivi). `opts.premier` : canal du premier message envoyé à l'arrivée ;
 * `opts.messageBascule` : texte du 1er texto à envoyer si le lead n'a pas répondu au courriel.
 */
export async function planifierSuivisLead(leadId: string, opts: { premier?: CanalSuivi | null; messageBascule?: string } = {}): Promise<void> {
  const { db } = await prismaOrg();
  // Porte-à-porte (plan 18 §7 règle 4) : jamais de séquence automatique — confirmation et rappel du RDV seulement.
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { source: true, phone: true } });
  if (!lead || lead.source === "PORTE_A_PORTE") return;
  const contact = await db.contact.findFirst({ where: { leadId, email: { not: null } }, orderBy: { ordre: "asc" }, select: { email: true } });
  const etapes = sequenceSuivi({ courriel: Boolean(contact?.email), texto: Boolean(lead.phone), premier: opts.premier ?? null });

  // Délais réglables par organisation (phase 4 : lib/leads/cadences.ts) ; les clés « 2j / 4j / 7j » restent les noms d'étape.
  const [j2, j4, j7] = (await lireCadences(await getOrgId())).lead;
  const jours: Record<string, number> = { "2j": j2, "4j": j4, "7j": j7 };
  const now = new Date();

  for (const e of etapes) {
    let runAt: Date;
    if (e.step === "bascule") {
      runAt = new Date(now.getTime() + delaiBasculeMinutes() * 60_000);
      // Tombe dans les heures de silence → au matin (le handler le vérifie aussi).
      if (isQuietHours(runAt, process.env.QUIET_HOURS)) runAt = finHeuresSilence(runAt, process.env.QUIET_HOURS);
    } else {
      runAt = jourQuebecA(now, jours[e.step], 10); // 10 h, heure de Québec
    }
    await db.scheduledJob.create({
      data: {
        organizationId: await getOrgId(),
        type: "SUIVI_LEAD",
        runAt,
        status: "PENDING",
        payload: {
          leadId,
          step: e.step,
          canal: e.canal,
          ...(e.step === "bascule" && opts.messageBascule ? { message: opts.messageBascule } : {}),
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }
}

/** Annule les relances de réengagement en attente d'un lead (pas de doublons). */
export async function annulerSuivisLead(leadId: string): Promise<void> {
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: {
      type: "SUIVI_LEAD",
      status: "PENDING",
      payload: { path: ["leadId"], equals: leadId },
    },
    data: { status: "CANCELLED" },
  });
}

/**
 * Textes d'une relance de lead silencieux (texto + courriel) — jamais de prix (convention), signé Jean.
 * null : étape inconnue. Leads du visualiseur du site : chaque texto rappelle comment se désabonner
 * (consentement exprès aux communications).
 */
export function relanceLead(
  identite: Pick<Identite, "nom" | "representant" | "marque">,
  step: string,
  prenom: string,
  typeProjet: string,
  visualiseur = false,
  appel = false,
): { texto: string; sujet: string; html: string } | null {
  const gabarits: Record<string, string> = {
    "2j": `Bonjour ${prenom}! 😊 ${presentation(identite)} Je voulais m'assurer que mon message ne s'était pas perdu — vous avez toujours ${typeProjet} en tête? Ça me ferait plaisir de vous aider.`,
    "4j": `Bonjour ${prenom}, je reste disponible pour discuter de ${typeProjet}. Même une courte description m'aide à bien vous conseiller et à planifier ${appel ? "un court appel avec vous" : "une visite gratuite"}. Qu'est-ce que vous aimeriez réaliser?`,
    "7j": `Dernier petit suivi de ma part ${prenom}! 🌿 Si le moment n'est pas idéal, aucun souci — écrivez-moi quand vous serez prêt et on regardera ça ensemble. Bonne journée!`,
  };
  const gabarit = gabarits[step];
  if (!gabarit) return null;
  const signataire = prenomSignataire(identite);
  const texto = visualiseur ? `${gabarit} Répondez STOP pour ne plus recevoir de messages.` : gabarit;
  return {
    texto,
    sujet: `Suivi de votre demande — ${identite.nom}`,
    html: `<p>${texto}</p><p>Au plaisir,<br/>${signataire ? `${signataire} — ${identite.nom}` : identite.nom}</p>`,
  };
}

/** Courriel d'une relance dont le texte a été écrit à la main (échappé : il vient d'un formulaire). */
export function htmlRelance(identite: Pick<Identite, "nom" | "representant" | "marque">, texte: string): string {
  const signataire = prenomSignataire(identite);
  const sur = texte.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br/>");
  return `<p>${sur}</p><p>Au plaisir,<br/>${signataire ? `${signataire} — ${identite.nom}` : identite.nom}</p>`;
}

export type IssueSuiviLead = "envoye" | "annule" | "saute" | "reporte";

/**
 * Traite un job SUIVI_LEAD échu. Handler partagé des deux workers.
 * - "envoye"  : relance envoyée et journalisée — l'appelant clôt le job (DONE).
 * - "annule"  : le lead a répondu (message entrant) → relances restantes annulées.
 * - "saute"   : lead opt-out / terminé / déjà en soumission — l'appelant clôt le job.
 * - "reporte" : heures de silence → job replanifié (PENDING) — NE PAS clore.
 */
async function aUnRendezVous(leadId: string): Promise<boolean> {
  try {
    return Boolean(await (await prismaOrg()).db.appointment.findFirst({ where: { leadId, statut: { not: "ANNULE" } }, select: { id: true } }));
  } catch {
    return false;
  }
}

async function jaseSurMessagerie(leadId: string, phone: string | null): Promise<boolean> {
  try {
    const c = await (await prismaOrg()).db.contact.findFirst({ where: { leadId, email: { not: null } }, orderBy: { ordre: "asc" }, select: { email: true } });
    // Import paresseux : le fil de ChatbotX tire l'intégration et les réglages, inutiles au reste du module.
    const { clientActifSurMessagerie } = await import("@/lib/chatbot/conversation-sociale");
    return (await clientActifSurMessagerie(phone, c?.email ?? null)) === true;
  } catch {
    return false;
  }
}

export async function traiterSuiviLead(job: { id: string; payload: unknown }): Promise<IssueSuiviLead> {
  const payload = job.payload as { leadId: string; step: string; canal?: CanalSuivi; message?: string };
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: payload.leadId } });
  // Porte-à-porte (plan 18 §7 règle 4) : hors des séquences automatiques, même si un job a été planifié par erreur.
  // Lead archivé (supprimé de la liste) : plus aucune relance (L1-01). Règles communes avec le bouton (L2A-06).
  // Un RDV au dossier (étape ou statut) n'est pas « sauté » : il annule les relances restantes, plus bas.
  const fermeture = lead ? raisonSansRelance(lead) : null;
  if (!lead || (fermeture && fermeture.code !== "RDV")) {
    return "saute";
  }

  // Le lead a répondu depuis le premier contact → la conversation est lancée,
  // on arrête les relances automatiques et on prévient l'admin.
  const inbound = await (await prismaOrg()).db.leadMessage.findFirst({
    where: { leadId: lead.id, direction: "INBOUND" },
    select: { id: true },
  });
  if (inbound) {
    await annulerSuivisLead(lead.id);
    return "annule";
  }

  // Rendez-vous déjà pris (Messenger, téléphone, en ligne) ou lead qualifié ailleurs : plus de relance (2026-11-22 :
  // trois clientes avaient réservé dans Messenger et ont reçu « quel genre de projet vous avez en tête? »).
  if (raisonSansRelance(lead, { aUnRdv: await aUnRendezVous(lead.id) })?.code === "RDV") {
    await annulerSuivisLead(lead.id);
    return "annule";
  }

  // Le client jase déjà avec Exemple en message privé (Messenger / Instagram) : une seule conversation à la fois.
  if (await jaseSurMessagerie(lead.id, lead.phone)) {
    await annulerSuivisLead(lead.id);
    await import("@/lib/leads/pieces-client").then((m) => m.planifierRangementMessagerie(lead.id)).catch(() => undefined);
    await (await prismaOrg()).db.activity
      .create({ data: { organizationId: await getOrgId(), type: "NOTE", leadId: lead.id, contenu: "Le client jase sur Messenger / Instagram : relances automatiques par courriel et texto arrêtées." } })
      .catch(() => undefined);
    return "annule";
  }

  // Une soumission a été envoyée entre-temps → SUIVI_SOUMISSION prend le relais.
  const soumission = await (await prismaOrg()).db.soumission.findFirst({ where: { leadId: lead.id }, select: { id: true } });
  if (soumission) {
    await annulerSuivisLead(lead.id);
    return "saute";
  }

  // Heures de silence : reporter à la fin de la plage plutôt qu'envoyer.
  if (isQuietHours(new Date(), process.env.QUIET_HOURS)) {
    const runAt = finHeuresSilence(new Date(), process.env.QUIET_HOURS);
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt } });
    return "reporte";
  }

  // Séquence à un canal (depuis 2026-11-21). Les jobs planifiés avant n'ont pas de canal : double envoi, comme avant.
  if (payload.canal) return envoyerEtapeUnCanal(lead, { step: payload.step, canal: payload.canal, message: payload.message });

  const qd = (lead.qualificationData as Record<string, unknown>) ?? {};
  const prenom = (qd.prenom as string) || lead.title.split(" ")[0] || "";
  const typeProjet = (qd.type_projet as string) || "votre projet";

  const relance = relanceLead(await getIdentite(), payload.step, prenom, typeProjet, qd.origine === "visualiseur-ia", (await lireObjectifIa()) === "appel");
  if (!relance) return "saute";
  const body = relance.texto;

  // Double canal : texto ET courriel si disponibles. Relance « envoyée » dès qu'un
  // canal passe ; si les deux échouent, on remonte l'erreur (job reste PENDING).
  const contact = await (await prismaOrg()).db.contact.findFirst({
    where: { leadId: lead.id, email: { not: null } },
    orderBy: { ordre: "asc" },
    select: { email: true },
  });
  const email = contact?.email ?? null;
  // Fiche d'essai faite avec le numéro ou le courriel de l'admin / Jean : aucune relance « client » vers eux.
  if (estContactInterne(lead.phone, email)) {
    await annulerSuivisLead(lead.id);
    return "saute";
  }

  let smsErreur: string | null = null;
  let emailErreur: string | null = null;
  let smsRefuse = false;
  let emailRefuse = false;

  try {
    await sendSms(lead, body, { categorie: "CLIENT_RELATION", automatique: true, leadId: lead.id, source: `relance lead ${payload.step}` });
  } catch (e) {
    smsErreur = (e as Error).message;
    smsRefuse = estEnvoiRefuse(e);
    if (!smsRefuse) journal.error(`[suivi-lead] échec texto (lead ${lead.id}):`, smsErreur);
  }
  // L2A-10 : texto parti → une erreur du journal n'est pas un échec d'envoi.
  if (smsErreur === null) await journaliserEnvoi(lead.id, "SMS", body);

  if (email) {
    try {
      await sendEmail({
        to: email,
        subject: relance.sujet,
        html: relance.html,
        envoi: { categorie: "CLIENT_RELATION", automatique: true, leadId: lead.id, source: `relance lead ${payload.step}` },
      });
    } catch (e) {
      emailErreur = (e as Error).message;
      emailRefuse = estEnvoiRefuse(e);
      if (!emailRefuse) journal.error(`[suivi-lead] échec courriel (lead ${lead.id}):`, emailErreur);
    }
    if (emailErreur === null) await journaliserEnvoi(lead.id, "EMAIL", `[Courriel] ${body}`);
  }

  const smsOk = smsErreur === null;
  const emailOk = email !== null && emailErreur === null;

  // Refus de la garde d'envoi (L1-01) sur chaque canal tenté : définitif (pas de réessai ni d'alerte), relances arrêtées.
  if (!smsOk && !emailOk && smsRefuse && (!email || emailRefuse)) {
    return refusDefinitifLead(lead.id, payload.step, [smsErreur, emailErreur]);
  }
  if (!smsOk && !emailOk) {
    await texterAdmin(
      `⚠️ Relance ${payload.step} impossible pour ${lead.title} — texto : ${smsErreur ?? "n/a"}${email ? ` · courriel : ${emailErreur}` : " · aucun courriel au dossier"}. Le job sera réessayé. ${lienCrm(`/leads/${lead.id}`)}`,
      { equipe: false, cle: `relance-echec:${lead.id}`, delaiMs: 24 * 3600_000 },
    );
    throw new Error(`Relance non livrée (texto : ${smsErreur ?? "n/a"} · courriel : ${emailErreur ?? "aucun au dossier"})`);
  }
  if (!smsOk && emailOk && !smsRefuse) {
    await texterAdmin(
      `⚠️ Canal texto en panne — la relance ${payload.step} de ${lead.title} est partie par courriel seulement (${smsErreur?.slice(0, 120)}).`,
      { equipe: false, cle: "canal-texto-panne" },
    );
  }
  await (await prismaOrg()).db.lead
    .update({ where: { id: lead.id }, data: { lastContactedAt: new Date() } })
    .catch((e: Error) => journal.error(`[suivi-lead] relance envoyée, date de contact non notée (lead ${lead.id}) :`, e.message));
  return "envoye";
}

/**
 * Journal d'un message DÉJÀ parti (L2A-10) : une erreur ici est seulement journalisée. Sinon le message part une
 * 2e fois (autre canal tenté, ou réessai du job par le répartiteur).
 */
async function journaliserEnvoi(leadId: string, channel: "SMS" | "EMAIL", body: string, providerId: string | null = null): Promise<void> {
  try {
    const { db, orgId } = await prismaOrg();
    await db.leadMessage.create({ data: { organizationId: orgId, leadId, channel, direction: "OUTBOUND", body, aiGenerated: false, providerId } });
  } catch (e) {
    journal.error(`[suivi-lead] ${channel === "SMS" ? "texto" : "courriel"} envoyé au lead ${leadId} mais non journalisé :`, (e as Error).message);
  }
}

type LeadSuivi = { id: string; title: string; phone: string | null; chatGuid: string | null; createdAt: Date; qualificationData: unknown };

/**
 * Une étape de la séquence : UN message, sur le canal prévu. Canal absent ou en panne → l'autre canal (sauf la
 * bascule : le courriel est déjà parti, on réessaie le texto plus tard). Avant d'écrire, on regarde dans Gmail si le
 * lead a répondu au courriel (ces réponses ne sont pas dans LeadMessage) : si oui, la séquence s'arrête.
 */
async function envoyerEtapeUnCanal(lead: LeadSuivi, e: { step: string; canal: CanalSuivi; message?: string }): Promise<IssueSuiviLead> {
  const { db, orgId } = await prismaOrg();
  const contact = await db.contact.findFirst({ where: { leadId: lead.id, email: { not: null } }, orderBy: { ordre: "asc" }, select: { email: true } });
  const email = contact?.email ?? null;
  if (estContactInterne(lead.phone, email)) {
    await annulerSuivisLead(lead.id);
    return "saute";
  }

  if (email) {
    try {
      const { aEcritDepuis } = await import("@/lib/gmail");
      if (await aEcritDepuis(email, lead.createdAt.getTime())) {
        await annulerSuivisLead(lead.id);
        await db.activity
          .create({ data: { organizationId: orgId, type: "NOTE", leadId: lead.id, contenu: "Le client a répondu par courriel : relances automatiques arrêtées (aucun texto envoyé)." } })
          .catch(() => undefined);
        await texterAdmin(`📧 ${lead.title} a répondu par courriel : relances automatiques arrêtées, à toi de lui répondre. ${lienCrm(`/leads/${lead.id}`)}`, {
          equipe: false,
          cle: `reponse-courriel:${lead.id}`,
          delaiMs: 24 * 3600_000,
        }).catch(() => undefined);
        return "annule";
      }
    } catch (err) {
      // Gmail indisponible : on n'empêche pas la relance (le texto entrant reste détecté).
      journal.warn(`[suivi-lead] vérification des réponses courriel impossible (lead ${lead.id}) :`, (err as Error).message);
    }
  }

  const qd = (lead.qualificationData as Record<string, unknown>) ?? {};
  const prenom = (qd.prenom as string) || lead.title.split(" ")[0] || "";
  const typeProjet = (qd.type_projet as string) || "votre projet";
  const identite = await getIdentite();
  const visualiseur = qd.origine === "visualiseur-ia";

  let texto: string;
  let sujet = `Suivi de votre demande — ${identite.nom}`;
  let html: string | null = null;
  if (e.step === "bascule") {
    texto = e.message?.trim() || relanceLead(identite, "2j", prenom, typeProjet, visualiseur)!.texto;
  } else if (e.message?.trim()) {
    // Texte modifié à la main dans le plan de suivi de la fiche (2026-12-05) : même sujet et signature que le gabarit.
    texto = e.message.trim();
    html = htmlRelance(identite, texto);
  } else {
    const r = relanceLead(identite, e.step, prenom, typeProjet, visualiseur, (await lireObjectifIa()) === "appel");
    if (!r) return "saute";
    texto = r.texto;
    sujet = r.sujet;
    html = r.html;
  }

  const disponibles: Record<CanalSuivi, boolean> = { texto: Boolean(lead.phone || lead.chatGuid), courriel: Boolean(email) && html !== null };
  const autre: CanalSuivi = e.canal === "texto" ? "courriel" : "texto";
  const ordre = (e.step === "bascule" ? [e.canal] : [e.canal, autre]).filter((c) => disponibles[c]);
  if (ordre.length === 0) return "saute";

  const erreurs: string[] = [];
  let refus = 0;
  for (const canal of ordre) {
    let providerId: string | undefined;
    try {
      if (canal === "texto") {
        providerId = await sendSms(lead, texto, { categorie: "CLIENT_RELATION", automatique: true, leadId: lead.id, source: `relance lead ${e.step}` });
      } else {
        await sendEmail({ to: email!, subject: sujet, html: html!, envoi: { categorie: "CLIENT_RELATION", automatique: true, leadId: lead.id, source: `relance lead ${e.step}` } });
      }
    } catch (err) {
      erreurs.push(`${canal} : ${(err as Error).message}`);
      if (estEnvoiRefuse(err)) refus++;
      else journal.error(`[suivi-lead] échec ${canal} (lead ${lead.id}, étape ${e.step}) :`, (err as Error).message);
      continue;
    }
    // L2A-10 : le message est PARTI. À partir d'ici, aucune erreur ne doit faire tenter l'autre canal ni réessayer le job.
    if (canal === "texto") await journaliserEnvoi(lead.id, "SMS", texto, providerId ?? null);
    else await journaliserEnvoi(lead.id, "EMAIL", `[Courriel] ${texto}`);
    if (canal !== e.canal && refus === 0) {
      await texterAdmin(`⚠️ Relance ${e.step} de ${lead.title} : ${e.canal} en échec, partie par ${canal} (${erreurs[0]?.slice(0, 120)}).`, { equipe: false, cle: `canal-panne:${e.canal}` }).catch(() => undefined);
    }
    await db.lead
      .update({ where: { id: lead.id }, data: { lastContactedAt: new Date() } })
      .catch((err: Error) => journal.error(`[suivi-lead] relance envoyée, date de contact non notée (lead ${lead.id}) :`, err.message));
    return "envoye";
  }
  if (refus === erreurs.length) return refusDefinitifLead(lead.id, e.step, erreurs);
  await texterAdmin(`⚠️ Relance ${e.step} impossible pour ${lead.title} — ${erreurs.join(" · ")}. Le job sera réessayé. ${lienCrm(`/leads/${lead.id}`)}`, {
    equipe: false,
    cle: `relance-echec:${lead.id}`,
    delaiMs: 24 * 3600_000,
  });
  throw new Error(`Relance non livrée (${erreurs.join(" · ")})`);
}

/**
 * Refus de la garde d'envoi (L1-01 : numéro ou adresse désabonné, prix, lead archivé) sur chaque canal tenté :
 * DÉFINITIF. Pas de réessai, pas d'alerte ; trace au journal et état le plus prudent : relances du lead arrêtées.
 */
async function refusDefinitifLead(leadId: string, step: string, raisons: (string | null)[]): Promise<"saute"> {
  journal.warn(`[suivi-lead] relance ${step} refusée par la garde d'envoi (lead ${leadId}) : ${raisons.filter(Boolean).join(" · ")} — relances arrêtées`);
  await annulerSuivisLead(leadId);
  return "saute";
}
