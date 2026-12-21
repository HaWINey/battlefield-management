import { journal } from "@/lib/journal";
/**
 * Suivi automatique des partenaires (designers, courtiers… — modèle Referrer) :
 * courriel de présentation puis relances (J0/J+3/J+7/J+14 par défaut), avec un
 * texto à J0 et J+7 (ETAPES_TEXTO). Réponses (courriel/texto) : lib/partenaires/reponses.ts. S'arrête net dès que le partenaire clique « Ça m'intéresse »
 * (page publique /partenaire/…), se désabonne, ou qu'on l'arrête à la main.
 *
 * Même patron que SUIVI_LEAD : un ScheduledJob SUIVI_PARTENAIRE par étape,
 * `traiterSuiviPartenaire()` = handler partagé des deux workers (/jobs et /poll).
 * Les courriels ne partent que les jours ouvrables, 9 h – 17 h, heure de Québec
 * (le conteneur est en UTC : on ne se fie PAS à getHours()).
 */

import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { sendEmail } from "@/lib/gmail";
import {
  ETAPES_PARTENAIRE,
  courrielPartenaire,
  destinataire,
  expediteurDepuis,
  nomExpediteur,
  textoPartenaire,
  type EtapePartenaire,
  type IdentiteExpediteur,
} from "@/lib/partenaires/gabarits";
import { lienDesabonnement, lienInteret } from "@/lib/partenaires/liens";
import { enregistrerSortant } from "@/lib/partenaires/reponses";
import { sendText, toE164 } from "@/lib/sms";
import { alerterBug } from "@/lib/notify-admin";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { getIdentite } from "@/lib/organisation/parametres";

export const TYPE_JOB_PARTENAIRE = "SUIVI_PARTENAIRE";
const FUSEAU = "America/Toronto"; // même heure que Québec
const HEURE_DEBUT = 9;
const HEURE_FIN = 17;
/** Écart entre deux premiers courriels d'un démarrage en lot (étalement). */
const ECART_LOT_MS = 3 * 60_000;
/** Après ce nombre d'échecs d'envoi, l'étape est abandonnée (pas de boucle infinie). */
const TENTATIVES_MAX = 3;

/** Statuts où le suivi n'a plus lieu d'être. */
const STATUTS_FINIS = ["INTERESSE", "ACTIF", "INACTIF"];

export interface PayloadSuiviPartenaire {
  referrerId: string;
  etape: EtapePartenaire;
  tentatives?: number;
}

const adressePostale = () => (process.env.ADRESSE_POSTALE_OPERATRICE ?? "").trim();

/** Expéditeur des courriels partenaires / sous-traitants / fournisseurs : paramètres de l'entreprise + pied LCAP. */
export async function identiteExpediteur(): Promise<IdentiteExpediteur> {
  const identite = await getIdentite();
  return expediteurDepuis(identite, {
    adressePostale: adressePostale(),
    courriel: process.env.GMAIL_FROM ?? identite.courriel,
    texto: process.env.TWILIO_FROM_NUMBER?.trim() || undefined,
  });
}

/** La LCAP exige une adresse postale dans tout message commercial. */
export function adressePostaleManquante(): boolean {
  return adressePostale().length === 0;
}

function decalagesJours(): number[] {
  const brut = (process.env.PARTENAIRE_FOLLOWUP_OFFSETS_DAYS ?? "0,3,7,14").split(",").map(Number);
  return ETAPES_PARTENAIRE.map((_, i) => (Number.isFinite(brut[i]) && brut[i] >= 0 ? brut[i] : [0, 3, 7, 14][i]));
}

// ── Heure de Québec ──────────────────────────────────────────────────────────

function partiesLocales(d: Date): { jourSemaine: number; heure: number } {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: FUSEAU,
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(d);
  const jours = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    jourSemaine: jours.indexOf(p.find((x) => x.type === "weekday")?.value ?? "Mon"),
    heure: Number(p.find((x) => x.type === "hour")?.value ?? 12),
  };
}

export function dansPlageEnvoi(d: Date): boolean {
  const { jourSemaine, heure } = partiesLocales(d);
  return jourSemaine >= 1 && jourSemaine <= 5 && heure >= HEURE_DEBUT && heure < HEURE_FIN;
}

/** Prochain début de plage (jour ouvrable, 9 h heure de Québec) — avance par heure. */
export function prochainePlage(d: Date): Date {
  const t = new Date(d);
  t.setUTCMinutes(0, 0, 0);
  for (let i = 0; i < 24 * 8; i++) {
    t.setUTCHours(t.getUTCHours() + 1);
    if (dansPlageEnvoi(t)) return t;
  }
  return t;
}

// ── Planification ────────────────────────────────────────────────────────────

/** Suivi en cours ? (au moins une étape en attente) */
export async function suiviEnCours(referrerId: string): Promise<boolean> {
  const n = await (await prismaOrg()).db.scheduledJob.count({
    where: { type: TYPE_JOB_PARTENAIRE, status: "PENDING", payload: { path: ["referrerId"], equals: referrerId } },
  });
  return n > 0;
}

/**
 * Planifie les 4 courriels. `rang` étale les démarrages en lot (3 min d'écart
 * entre partenaires) pour ne pas envoyer une rafale d'un coup.
 */
export async function planifierSuivisPartenaire(referrerId: string, rang = 0, maintenant = new Date()): Promise<void> {
  const depart = new Date(maintenant.getTime() + rang * ECART_LOT_MS);
  const decalages = decalagesJours();
  const { db, orgId: organizationId } = await prismaOrg();
  await db.scheduledJob.createMany({
    data: ETAPES_PARTENAIRE.map((etape, i) => ({
      organizationId,
      type: TYPE_JOB_PARTENAIRE,
      runAt: new Date(depart.getTime() + decalages[i] * 86_400_000),
      status: "PENDING",
      payload: { referrerId, etape } satisfies PayloadSuiviPartenaire as unknown as Prisma.InputJsonValue,
    })),
  });
}

export async function annulerSuivisPartenaire(referrerId: string): Promise<number> {
  const { count } = await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: TYPE_JOB_PARTENAIRE, status: "PENDING", payload: { path: ["referrerId"], equals: referrerId } },
    data: { status: "CANCELLED" },
  });
  return count;
}

// ── Traitement d'un job échu ─────────────────────────────────────────────────

export type IssueSuiviPartenaire = "envoye" | "saute" | "reporte" | "abandonne";

async function journaliser(referrerId: string, summary: string, changes?: Prisma.InputJsonValue) {
  try {
    await (await prismaOrg()).db.auditLog.create({
      data: { organizationId: await getOrgId(), entityType: "REFERENCEMENT", entityId: referrerId, action: "UPDATE", userId: null, userName: "Suivi automatique", summary, changes },
    });
  } catch (e) {
    journal.error("[suivi-partenaire] journal:", (e as Error).message);
  }
}

/**
 * - "envoye"    : courriel parti — l'appelant clôt le job (DONE).
 * - "saute"     : partenaire supprimé / désabonné / intéressé / sans courriel, ou envoi refusé par la garde
 *                 (EnvoiRefuse : définitif, relances du partenaire arrêtées, sans réessai ni alerte) — clore.
 * - "reporte"   : hors plage (soir, fin de semaine) ou échec à réessayer — job
 *                 replanifié et remis PENDING (/poll l'a déjà marqué DONE), NE PAS clore.
 * - "abandonne" : échecs répétés — étape annulée (CANCELLED), NE PAS clore.
 */
export async function traiterSuiviPartenaire(
  job: { id: string; payload: unknown },
  maintenant = new Date(),
): Promise<IssueSuiviPartenaire> {
  const payload = job.payload as PayloadSuiviPartenaire;
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: payload.referrerId } });

  if (!r || r.emailOptOut || (!r.email && !r.phone) || STATUTS_FINIS.includes(r.statut) || r.derniereReponseAt) {
    if (r) await annulerSuivisPartenaire(r.id);
    return "saute";
  }
  const identite = await identiteExpediteur();
  const texto = r.phone ? textoPartenaire({ etape: payload.etape, ...destinataire(r), type: r.type, identite }) : null;
  // Fiche sans courriel : seules les étapes avec texto partent.
  if (!r.email && !texto) return "saute";
  if (adressePostaleManquante()) {
    // Garde-fou LCAP : on n'envoie rien sans adresse postale (réessai dans 1 h).
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt: new Date(maintenant.getTime() + 3_600_000) } });
    return "reporte";
  }
  if (!dansPlageEnvoi(maintenant)) {
    // Début de plage + jusqu'à 60 min d'étalement pour éviter une rafale à 9 h pile.
    const runAt = new Date(prochainePlage(maintenant).getTime() + Math.floor(Math.random() * 60) * 60_000);
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt } });
    return "reporte";
  }

  const { sujet, html } = courrielPartenaire({
    etape: payload.etape,
    ...destinataire(r),
    type: r.type,
    lienInteret: lienInteret(r.id),
    lienDesabonnement: lienDesabonnement(r.id),
    identite,
  });

  try {
    if (r.email) await sendEmail({ to: r.email, subject: sujet, html, fromName: nomExpediteur(identite), envoi: { categorie: "PARTENAIRE", automatique: true, source: "suivi automatique partenaire" } });
  } catch (e) {
    if (estEnvoiRefuse(e)) return refusDefinitif(r.id, payload.etape, "courriel", e.message);
    const tentatives = (payload.tentatives ?? 0) + 1;
    const message = (e as Error).message.slice(0, 300);
    journal.error(`[suivi-partenaire] échec courriel (${r.id}, ${payload.etape}, essai ${tentatives}):`, message);
    if (tentatives >= TENTATIVES_MAX) {
      await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "CANCELLED" } });
      await journaliser(r.id, `Suivi automatique — courriel ${payload.etape} abandonné après ${tentatives} échecs`, { erreur: message });
      await alerterBug("courriel-partenaire", `Un courriel du suivi partenaires n'a pas pu partir après ${tentatives} essais (${r.nom}). Erreur : ${message.slice(0, 120)}`);
      return "abandonne";
    }
    await (await prismaOrg()).db.scheduledJob.update({
      where: { id: job.id },
      data: {
        status: "PENDING",
        runAt: new Date(maintenant.getTime() + 30 * 60_000),
        payload: { ...payload, tentatives } as unknown as Prisma.InputJsonValue,
      },
    });
    return "reporte";
  }

  if (r.email) await enregistrerSortant({ referrerId: r.id, canal: "EMAIL", sujet, corps: texteVisible(html) });

  // Texto en plus (best-effort : un échec n'empêche pas le courriel déjà parti).
  let textoOk = false;
  if (texto && r.phone) {
    try {
      const { providerId } = await sendText(toE164(r.phone), texto, { categorie: "PARTENAIRE", automatique: true, source: "suivi automatique partenaire" });
      await enregistrerSortant({ referrerId: r.id, canal: "SMS", corps: texto, providerId: providerId ? `sortant:${providerId}` : null });
      textoOk = true;
    } catch (e) {
      const erreur = (e as Error).message.slice(0, 300);
      if (estEnvoiRefuse(e)) {
        // Le courriel est parti ; le texto est refusé (numéro désabonné, prix) : relances arrêtées, sans alerte.
        await refusDefinitif(r.id, payload.etape, "texto", erreur);
      } else {
        await journaliser(r.id, `Suivi automatique — texto ${payload.etape} non envoyé au ${r.phone}`, { erreur });
      }
      // Numéro fixe / invalide = normal (dans le résumé du matin). Autre chose = Twilio en panne → alerte.
      if (!estEnvoiRefuse(e) && !numeroNonTextable(erreur)) {
        await alerterBug("texto-partenaire", `Les textos du suivi partenaires ne partent plus (${r.nom}). Erreur : ${erreur.slice(0, 120)}`);
      }
    }
  }

  await (await prismaOrg()).db.referrer.update({
    where: { id: r.id },
    data: { dernierContactAt: maintenant, ...(r.statut === "NOUVEAU" ? { statut: "CONTACTE" } : {}) },
  });
  const rangEtape = ETAPES_PARTENAIRE.indexOf(payload.etape) + 1;
  const canaux = [r.email ? `courriel à ${r.email}` : null, textoOk ? `texto au ${r.phone}` : null].filter(Boolean).join(" + ");
  await journaliser(r.id, `Suivi automatique — message ${rangEtape}/${ETAPES_PARTENAIRE.length} envoyé (${canaux || "rien"})`, { etape: payload.etape, sujet });
  return "envoye";
}

/**
 * Refus de la garde d'envoi (L1-01) : DÉFINITIF. Pas de réessai, pas d'alerterBug ; trace au journal et sur la fiche,
 * et l'état le plus prudent : toutes les relances encore prévues pour ce partenaire sont annulées.
 */
async function refusDefinitif(referrerId: string, etape: EtapePartenaire, canal: "courriel" | "texto", raison: string): Promise<"saute"> {
  journal.warn(`[suivi-partenaire] ${canal} ${etape} refusé par la garde d'envoi (${referrerId}) : ${raison}`);
  const annules = await annulerSuivisPartenaire(referrerId);
  await journaliser(referrerId, `Suivi automatique — ${canal} ${etape} refusé, relances arrêtées`, { raison, relancesAnnulees: annules });
  return "saute";
}

/** Texte lisible d'un courriel HTML (pour l'historique sur la fiche). */
function texteVisible(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/i, "")
    .replace(/<div style="display:none[^"]*">[\s\S]*?<\/div>/, "")
    .replace(/<(br|\/p|\/tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
}

/** Échec Twilio « normal » : ligne fixe, numéro invalide ou désabonné (STOP). */
export function numeroNonTextable(erreur: string): boolean {
  return /21211|21214|21407|21408|21610|21612|21614|not a valid|invalid .*number|landline|not a mobile|unsubscribed|cannot be reached/i.test(erreur);
}
