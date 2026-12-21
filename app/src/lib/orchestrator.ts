import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import { ignorerErreur, journal } from "@/lib/journal";
import { siMessageNouveau } from "@/lib/leads/message-unique";
/**
 * Orchestrateur de conversation autonome — Lead Engine.
 * Gère le cycle complet : opt-out → IA → routing next_action → envoi/planification.
 */

import { Prisma, type LeadStage } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { appelerIaAvecRetry } from "@/lib/lead-ai";
import { buildSystemPrompt, buildMessages, type AiResponse } from "@/lib/lead-prompt";
import { sendText, startChat } from "@/lib/sms";
import type { ContexteEnvoi } from "@/lib/envoi/garde";
import { prochainEnvoiPermis, textoPermisMaintenant } from "@/lib/heures-silence";
import { lienCrm, texterAdmin } from "@/lib/notify-admin";
import { contientUnPrix } from "@/lib/marketing/publication";
import { analyserDesabonnement } from "@/lib/envoi/mots-desabonnement";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { proposeSlots, type Slot } from "@/lib/availability";
import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";
import { formatDateFR } from "@/lib/utils";
import { getIdentite } from "@/lib/organisation/parametres";
import { consigneTon } from "@/lib/marque/marque";
import { reglagesOrg } from "@/lib/reglages";
import { lireObjectifIa } from "@/lib/ia-leads/objectif-reglage";
import { typeRdvTexto, type ObjectifIa } from "@/lib/ia-leads/objectif";
import { resumeConversationSociale } from "@/lib/chatbot/conversation-sociale";

// ─── Géocoding (Photon / OSM) ────────────────────────────────────────────────

interface GeoResult {
  address: string;
  city: string;
  postalCode: string;
  lat: number;
  lng: number;
}

async function geocodeAddress(query: string): Promise<GeoResult | null> {
  if (!query || query.length < 5) return null;
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=3&lang=fr&lat=46.8&lon=-71.2`;
    const res = await fetch(url, {
      headers: { "User-Agent": "BattlefieldCRM/1.0" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json() as { features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: Record<string, string> }> };
    const hit = (data.features ?? []).find((f) => f.properties?.countrycode === "CA" && f.geometry?.coordinates);
    if (!hit) return null;
    const p = hit.properties!;
    const [lng, lat] = hit.geometry!.coordinates!;
    const street = [p.housenumber, p.street ?? p.name].filter(Boolean).join(" ");
    return {
      address: street || p.name || query,
      city: p.city ?? p.county ?? "",
      postalCode: p.postcode ?? "",
      lat,
      lng,
    };
  } catch {
    return null;
  }
}

// ─── Helpers réutilisés ───────────────────────────────────────────────────────

/**
 * Détecte une demande de désinscription CERTAINE (CASL) : message entier « STOP », « Arrêt »… ou phrase explicite
 * (« arrêtez de m'écrire »). Un « stop » au milieu d'une phrase n'en est plus une (L1-02, lib/envoi/mots-desabonnement.ts).
 */
export function isOptOut(text: string): boolean {
  return analyserDesabonnement(text) === "DESABONNEMENT";
}

/**
 * Heures de silence des textos automatiques : vrai entre 20 h et 8 h (heure de Québec, toujours — L2A-39 « rien après
 * 20 h ») et dans la plage QUIET_HOURS (format « 21-09 »), qui ne peut qu'élargir le silence. Voir lib/heures-silence.ts.
 * Utilisée aussi par les relances des leads et des soumissions et par les rappels de paiement.
 */
export function isQuietHours(now: Date, spec: string | undefined): boolean {
  return !textoPermisMaintenant(now, spec);
}

/**
 * Crée une tâche de notification pour l'admin. Les HAUTE reçoivent une échéance à
 * 24 h ET sont textées à l'admin (NOTIFY_ADMIN_PHONE) pour intervention immédiate.
 */
async function notifyAdmin(leadId: string, description: string, priorite: "NORMALE" | "HAUTE") {
  await creerTacheSuiviLead({
    organizationId: await getOrgId(),
    titre: description.slice(0, 100),
    description,
    priorite: priorite === "HAUTE" ? "HAUTE" : "NORMALE",
    statut: "A_FAIRE",
    ...(priorite === "HAUTE" ? { echeance: new Date(Date.now() + 24 * 3600_000) } : {}),
    leadId,
  });
  if (priorite === "HAUTE") await texterAdmin(`${description} ${lienCrm(`/leads/${leadId}`)}`);
}

/** Résumé de l'état du dossier (soumissions, RDV) injecté dans le prompt d'Jean. */
async function buildEtatDossier(leadId: string): Promise<string> {
  const [quotes, rdv] = await Promise.all([
    (await prismaOrg()).db.quote.findMany({
      where: { leadId },
      select: { numero: true, status: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 3,
    }),
    (await prismaOrg()).db.appointment.findMany({
      where: { leadId },
      select: { dateHeure: true, statut: true, type: true },
      orderBy: { dateHeure: "desc" },
      take: 3,
    }),
  ]);

  const lignes: string[] = [];
  for (const q of quotes) {
    const statutFr: Record<string, string> = {
      BROUILLON: "en préparation",
      ENVOYE: "ENVOYÉE au client (en attente de signature)",
      ACCEPTE: "ACCEPTÉE par le client",
      REFUSE: "REFUSÉE par le client",
      EXPIRE: "expirée",
    };
    lignes.push(`Soumission ${q.numero} : ${statutFr[q.status] ?? q.status} (dernière maj ${q.updatedAt.toISOString().slice(0, 10)})`);
  }
  const maintenant = new Date();
  for (const a of rdv) {
    const quand = `${formatDateFR(a.dateHeure)} à ${formatHeureFR(a.dateHeure)}`;
    lignes.push(
      a.dateHeure > maintenant
        ? `Rendez-vous ${a.statut} à venir : ${quand}`
        : `Rendez-vous passé (${quand}) — la visite a déjà eu lieu`,
    );
  }
  return lignes.join("\n");
}

/** Mappe le lead_status IA vers engagementStatus DB. */
function mapStatus(aiStatus: string, currentStatus: string): string {
  switch (aiStatus) {
    case "QUALIFIE":
      return "QUALIFIE";
    case "NON_QUALIFIE":
      return "NON_QUALIFIE";
    case "EN_CONVERSATION":
    default:
      // Ne pas rétrograder un lead déjà qualifié
      if (currentStatus === "QUALIFIE") return "QUALIFIE";
      return "EN_CONVERSATION";
  }
}

/**
 * Formate un créneau en français québécois, EN HEURE DE QUÉBEC. Ex: "mardi 8 juillet à 14h00".
 * Le conteneur tourne en UTC : l'ancienne version (getDay/getHours) affichait « jeudi 12 à 01h00 »
 * pour mercredi 11 à 20 h. Corrigé le 2026-11-12 (dossier Robert Essai).
 */
const JOURS_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
function formatSlotFR(slot: Slot): string {
  const q = partiesQuebec(slot.start);
  const mois = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const dow = new Date(Date.UTC(q.annee, q.mois - 1, q.jour)).getUTCDay();
  return `${JOURS_FR[dow]} ${q.jour} ${mois[q.mois - 1]} à ${String(q.heure).padStart(2, "0")}h${String(q.minute).padStart(2, "0")}`;
}

// ─── Préférences d'horaire du client ─────────────────────────────────────────

/** Forme normalisée stockée dans qualificationData.preferences_rdv. */
export interface PreferencesRdv {
  jours: number[];
  joursExclus: number[];
  moments: ("matin" | "apres-midi" | "soir")[];
  datesExclues: string[];
  aPartirDe: string | null;
  /** Combinaisons précises jour + moment (null = indifférent). */
  plages: { jour: number | null; moment: PreferencesRdv["moments"][number] | null }[];
}

/** Les visites proposées par texto doivent être FINIES à 20 h (demande de l'admin, 2026-11-12). */
const FIN_MAX_TEXTO_MIN = 20 * 60;
/** Après 2 séries de créneaux refusées, on passe à un humain au lieu d'insister. */
const MAX_SERIES_CRENEAUX = 3;
/** Jusqu'où chercher un créneau par texto : 6 mois (L'admin, 2026-11-22 ; avant 21 jours). */
const HORIZON_JOURS_TEXTO = 183;

function sansAccents(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
function jourVersNum(t: string): number | null {
  const i = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"].indexOf(sansAccents(t).slice(0, 3));
  return i >= 0 ? i : null;
}
function momentNormalise(t: string): PreferencesRdv["moments"][number] | null {
  const m = sansAccents(t);
  if (m.startsWith("mat") || m === "am") return "matin";
  if (m.startsWith("apr") || m === "pm" || m.includes("midi")) return "apres-midi";
  if (m.startsWith("soi")) return "soir";
  return null;
}
const estDate = (t: unknown): t is string => typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t);

/** Fusionne les préférences déjà connues avec celles extraites par l'IA (jamais d'oubli d'une exclusion). */
export function fusionnerPreferences(
  existantes: Partial<PreferencesRdv> | null | undefined,
  ia: AiResponse["preferences_rdv"],
): PreferencesRdv {
  const base: PreferencesRdv = {
    jours: existantes?.jours ?? [],
    joursExclus: existantes?.joursExclus ?? [],
    moments: existantes?.moments ?? [],
    datesExclues: existantes?.datesExclues ?? [],
    aPartirDe: existantes?.aPartirDe ?? null,
    plages: existantes?.plages ?? [],
  };
  if (!ia) return base;
  const plages = (ia.plages ?? [])
    .map((p) => ({ jour: p.jour ? jourVersNum(p.jour) : null, moment: p.moment ? momentNormalise(p.moment) : null }))
    .filter((p) => p.jour !== null || p.moment !== null);
  const nums = (l: string[] | null) => (l ?? []).map(jourVersNum).filter((n): n is number => n !== null);
  const jours = nums(ia.jours);
  const moments = (ia.moments ?? []).map(momentNormalise).filter((m): m is PreferencesRdv["moments"][number] => m !== null);
  return {
    jours: jours.length ? [...new Set(jours)] : base.jours,
    joursExclus: [...new Set([...base.joursExclus, ...nums(ia.jours_exclus)])],
    moments: moments.length ? [...new Set(moments)] : base.moments,
    datesExclues: [...new Set([...base.datesExclues, ...(ia.dates_exclues ?? []).filter(estDate)])],
    aPartirDe: estDate(ia.a_partir_de) ? ia.a_partir_de : base.aPartirDe,
    plages: plages.length ? plages : base.plages,
  };
}

function resumePreferences(p: PreferencesRdv): string {
  const morceaux: string[] = [];
  if (p.plages.length) morceaux.push(`plages : ${p.plages.map((x) => [x.jour !== null ? JOURS_FR[x.jour] : "tout jour", x.moment ?? "toute heure"].join(" ")).join(", ")}`);
  if (p.jours.length) morceaux.push(`jours : ${p.jours.map((j) => JOURS_FR[j]).join(", ")}`);
  if (p.moments.length) morceaux.push(`moments : ${p.moments.join(", ")}`);
  if (p.joursExclus.length) morceaux.push(`pas le ${p.joursExclus.map((j) => JOURS_FR[j]).join(", ")}`);
  if (p.datesExclues.length) morceaux.push(`dates exclues : ${p.datesExclues.join(", ")}`);
  if (p.aPartirDe) morceaux.push(`à partir du ${p.aPartirDe}`);
  return morceaux.join(" ; ") || "aucune préférence exprimée";
}

/**
 * Un créneau par jour, à des heures différentes d'un jour à l'autre (17 h, puis 18 h, puis 19 h…)
 * pour donner un vrai choix au client.
 */
export function varierCreneaux(candidats: Slot[], n: number): Slot[] {
  const parJour = new Map<string, Slot[]>();
  for (const c of candidats) {
    const q = partiesQuebec(c.start);
    const cle = `${q.annee}-${q.mois}-${q.jour}`;
    parJour.set(cle, [...(parJour.get(cle) ?? []), c]);
  }
  const choisis: Slot[] = [];
  let k = 0;
  for (const liste of parJour.values()) {
    if (choisis.length >= n) break;
    choisis.push(liste[Math.min(k * 2, liste.length - 1)]); // pas de 30 min → +1 h par jour
    k++;
  }
  // Moins de jours que de créneaux voulus : compléter avec d'autres heures, sans doublon.
  for (const c of candidats) {
    if (choisis.length >= n) break;
    if (!choisis.includes(c)) choisis.push(c);
  }
  return choisis.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Demain (heure de Québec), « AAAA-MM-JJ » : jamais de visite proposée le jour même. */
function demainQuebec(): string {
  const q = partiesQuebec(new Date());
  const d = new Date(Date.UTC(q.annee, q.mois - 1, q.jour + 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Formate l'heure en français. */
function formatHeureFR(d: Date): string {
  const parts = new Intl.DateTimeFormat("fr-CA", {
    hour: "2-digit", minute: "2-digit", hour12: false,
    timeZone: "America/Toronto",
  }).formatToParts(d);
  const h = parts.find(p => p.type === "hour")?.value ?? "00";
  const m = parts.find(p => p.type === "minute")?.value ?? "00";
  return `${h}h${m}`;
}

// ─── Envoi SMS (avec gestion quiet hours et semi-auto) ────────────────────────

/**
 * Texto à un lead (conversation existante, sinon son téléphone). `envoi` = catégorie pour la garde (L1-01) ; le leadId
 * y est ajouté s'il manque. Obligatoire (test lib/envoi/inventaire.test.ts).
 */
async function sendSms(lead: { chatGuid: string | null; phone: string | null; id: string }, body: string, envoi: ContexteEnvoi): Promise<string | undefined> {
  const ctx: ContexteEnvoi = { ...envoi, leadId: envoi.leadId ?? lead.id };
  let providerId: string | undefined;
  if (lead.chatGuid) {
    ({ providerId } = await sendText(lead.chatGuid, body, ctx));
  } else if (lead.phone) {
    const r = await startChat(lead.phone, body, ctx);
    providerId = r.providerId;
    if (r.chatGuid) {
      await (await prismaOrg()).db.lead.update({ where: { id: lead.id }, data: { chatGuid: r.chatGuid } });
    }
  }
  return providerId;
}

const MESSAGE_HANDOFF_REPETITION =
  "Je m'excuse, je tourne en rond! Je vais vous appeler dans les prochaines 24 heures pour qu'on règle ça directement. 😊";

async function persistAndSend(
  lead: { id: string; chatGuid: string | null; phone: string | null; title: string; messages?: { direction: string; body: string }[] },
  aiResp: AiResponse,
  opts?: { mergeFields?: AiResponse["fields"] },
): Promise<{ repetition: boolean }> {
  // Garde-fou absolu, décidé par le CODE (plan de sécurité 2026-11-15) : jamais de prix dans un texto.
  // Montant en $ détecté → rien n'est envoyé ni planifié, tâche HAUTE + texto à l'admin, reprise humaine.
  if (contientUnPrix(aiResp.reply)) {
    await notifyAdmin(lead.id, `🛑 Texto IA NON envoyé (il contenait un montant en $) — reprise humaine — ${lead.title} : « ${aiResp.reply.slice(0, 300)} »`, "HAUTE");
    return { repetition: true };
  }
  // Garde-fou absolu : jamais deux fois le même texto au même client (2026-11-12).
  const derniersEnvois = (lead.messages ?? []).filter((m) => m.direction === "OUTBOUND").slice(-4).map((m) => m.body.trim());
  if (derniersEnvois.includes(aiResp.reply.trim())) {
    await notifyAdmin(lead.id, `🔁 L'IA allait renvoyer le même message — reprise humaine — appeler ${lead.title}`, "HAUTE");
    if (derniersEnvois.includes(MESSAGE_HANDOFF_REPETITION)) return { repetition: true };
    aiResp.reply = MESSAGE_HANDOFF_REPETITION;
    aiResp.next_action = "HANDOFF";
    await persistAndSend({ ...lead, messages: [] }, aiResp, opts);
    return { repetition: true };
  }
  const autoMode = (process.env.AUTO_MODE ?? "semi").toLowerCase();
  const quiet = isQuietHours(new Date(), process.env.QUIET_HOURS);

  // Mode semi-auto : créer une tâche au lieu d'envoyer
  if (autoMode !== "full") {
    await (await prismaOrg()).db.leadMessage.create({
      data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: aiResp.reply, aiGenerated: true },
    });
    await notifyAdmin(lead.id, `✍️ Réponse IA à valider — ${lead.title} : « ${aiResp.reply} »`, "NORMALE");
    return { repetition: false };
  }

  // Heures de silence : planifier l'envoi
  if (quiet) {
    // Prochain moment permis (fin du silence, jamais avant 8 h)
    const runAt = prochainEnvoiPermis(new Date(), process.env.QUIET_HOURS);

    await (await prismaOrg()).db.leadMessage.create({
      data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: aiResp.reply, aiGenerated: true },
    });
    await (await prismaOrg()).db.scheduledJob.create({
      data: {
        organizationId: await getOrgId(),
        type: "SEND_SMS",
        runAt,
        status: "PENDING",
        payload: { leadId: lead.id, body: aiResp.reply } as unknown as Prisma.InputJsonValue,
      },
    });
    return { repetition: false };
  }

  // Envoi immédiat
  try {
    const providerId = await sendSms(lead, aiResp.reply, { categorie: "CLIENT_RELATION", automatique: true, leadId: lead.id, source: "réponse IA (Alex)" });
    await siMessageNouveau(
      (await prismaOrg()).db.leadMessage.create({
        data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: aiResp.reply, aiGenerated: true, providerId: providerId ?? null },
      }),
      `réponse IA ${providerId}`,
    );
  } catch (e) {
    // Journaliser le message même si l'envoi échoue
    await (await prismaOrg()).db.leadMessage.create({
      data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: aiResp.reply, aiGenerated: true },
    });
    // Refus de la garde d'envoi (L1-01) : définitif, journal seulement (pas une panne à signaler).
    if (estEnvoiRefuse(e)) journal.warn(`[orchestrator] réponse IA refusée par la garde d'envoi (lead ${lead.id}) : ${e.message}`);
    else await notifyAdmin(lead.id, `⚠️ Échec d'envoi SMS — ${lead.title} : ${(e as Error).message}`, "HAUTE");
  }
  return { repetition: false };
}

// ─── Confirmation de booking ──────────────────────────────────────────────────

/** Parse un créneau texte FR en Date. Exporté pour les tests (Phase 3). */
export async function parseCreneauChoisi(text: string | null): Promise<Date | null> {
  if (!text) return null;
  // Date ISO SANS fuseau (« 2026-07-20T14:00 ») : c'est une heure de Québec, pas l'heure du serveur.
  const sansFuseau = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  if (sansFuseau) return instantQuebec(Number(sansFuseau[1]), Number(sansFuseau[2]), Number(sansFuseau[3]), Number(sansFuseau[4]), Number(sansFuseau[5]));
  // Date ISO avec fuseau : parsing direct
  const iso = Date.parse(text);
  if (!isNaN(iso)) return new Date(iso);

  // Chercher des indices numériques dans le texte FR
  const mois: Record<string, number> = {
    janvier: 0, février: 1, mars: 2, avril: 3, mai: 4, juin: 5,
    juillet: 6, août: 7, septembre: 8, octobre: 9, novembre: 10, décembre: 11,
  };

  // Pattern: "jour N mois à HHhMM"
  // Accepte « 10h00 » et « 10 h 00 » (forme produite par formatSlotFr).
  const match = text.match(/(\d{1,2})\s+(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\s+(?:à\s+)?(\d{1,2})\s*h\s*(\d{2})?/i);
  if (match) {
    const day = parseInt(match[1]);
    const month = mois[match[2].toLowerCase()];
    const hour = parseInt(match[3]);
    const minute = parseInt(match[4] ?? "0");
    // L'heure du créneau est une heure de QUÉBEC (le conteneur tourne en UTC : new Date(a, m, j, h)
    // décalait le rendez-vous de 4 à 5 h). Corrigé le 2026-11-10, comme proposeSlots.
    const year = partiesQuebec(new Date()).annee;
    const d = instantQuebec(year, month + 1, day, hour, minute);
    // Si la date est passée, essayer l'année prochaine
    return d < new Date() ? instantQuebec(year + 1, month + 1, day, hour, minute) : d;
  }

  return null;
}

async function handleConfirmBooking(
  lead: { id: string; chatGuid: string | null; phone: string | null; title: string; qualificationData: unknown; stage: LeadStage; assignedToId: string | null; messages?: { direction: string; body: string }[] },
  aiResp: AiResponse,
  objectif: ObjectifIa = "visite",
): Promise<boolean> {
  const dateRdv = await parseCreneauChoisi(aiResp.creneau_choisi);
  if (!dateRdv) {
    // Fallback : on envoie quand même la réponse mais sans créer le RDV
    await persistAndSend(lead, aiResp);
    await notifyAdmin(lead.id, `⚠️ Créneau non parseable pour ${lead.title} : « ${aiResp.creneau_choisi} » — créer le RDV manuellement`, "HAUTE");
    return true;
  }

  const fields = (lead.qualificationData as Record<string, unknown>) ?? {};
  const proposes = Array.isArray(fields.creneaux_proposes) ? (fields.creneaux_proposes as string[]).map((t) => Date.parse(t)) : [];
  if (proposes.length > 0 && !proposes.includes(dateRdv.getTime())) {
    // L'IA (ou le client) a retenu un moment que le système n'a jamais offert : on ne réserve rien.
    aiResp.reply = "Merci! Je veux m'assurer de ne pas vous donner un moment qui ne marche pas : je vais vous appeler dans les prochaines 24 heures pour confirmer le tout. 😊";
    aiResp.next_action = "HANDOFF";
    await persistAndSend(lead, aiResp);
    await notifyAdmin(lead.id, `⚠️ Créneau « ${aiResp.creneau_choisi} » jamais proposé — appeler ${lead.title} pour fixer le RDV`, "HAUTE");
    return false;
  }
  const adresse = (aiResp.fields.adresse ?? fields.adresse ?? "") as string;
  // Visite ou appel : celui des créneaux proposés (gardé dans type_rdv), sinon l'objectif réglé.
  const typeRdv = typeRdvTexto(objectif, fields.type_rdv ?? aiResp.type_rdv);
  const estAppel = typeRdv === "appel";

  // Rendez-vous par la fonction commune (L2A-12) : créneau revérifié (01-B12 : un créneau pris entre la proposition et
  // la réponse du client n'est plus réservé deux fois), un seul RDV à venir par lead, « RDV booké » seulement si le
  // lead n'est pas déjà plus avancé, événement Google, rappels aux délais du type.
  const typeProjet = (fields.type_projet as string) ?? "construction";
  const { prendreRdv } = await import("@/lib/leads/rdv");
  const r = await prendreRdv({
    leadId: lead.id,
    quand: dateRdv,
    type: typeRdv,
    adresse: adresse || null,
    source: "ia_textos",
    acteur: { par: "l'IA des textos" },
    creneau: "exiger_libre",
    siDejaUnRdv: "refuser",
    detailGoogle: `Projet : ${typeProjet}\nLead : ${lead.title}`,
  });
  if (!r.ok) {
    // Même sortie que le créneau jamais proposé : rien n'est réservé, un humain rappelle le client.
    aiResp.reply = "Merci! Je veux m'assurer de ne pas vous donner un moment qui ne marche pas : je vais vous appeler dans les prochaines 24 heures pour confirmer le tout. 😊";
    aiResp.next_action = "HANDOFF";
    await persistAndSend(lead, aiResp);
    const raison =
      r.code === "DEJA_UN_RDV" && r.rdvExistant
        ? `a déjà un RDV le ${formatDateFR(r.rdvExistant.quand)} à ${formatHeureFR(r.rdvExistant.quand)}, et l'IA voulait en prendre un autre (« ${aiResp.creneau_choisi ?? ""} »)`
        : `créneau « ${aiResp.creneau_choisi ?? ""} » refusé : ${r.error}`;
    await notifyAdmin(lead.id, `⚠️ ${lead.title} ${raison} — appeler pour fixer le RDV`, "HAUTE");
    return false;
  }

  // Envoyer la confirmation
  await persistAndSend(lead, aiResp);

  // Notifier l'admin
  await notifyAdmin(
    lead.id,
    `✅ ${estAppel ? "Appel" : "RDV"} confirmé — ${lead.title} — ${formatDateFR(dateRdv)} à ${formatHeureFR(dateRdv)}`,
    "HAUTE",
  );

  // Invalider le cache de la planification pour que le RDV apparaisse
  try { revalidatePath("/planification"); } catch { /* appelé hors contexte request */ }
  return true;
}

// ─── Opt-out ──────────────────────────────────────────────────────────────────

async function handleOptOut(lead: { id: string; chatGuid: string | null; phone: string | null; title: string }, motRecu?: string): Promise<void> {
  const adieu = `C'est noté, vous ne recevrez plus de messages de ${(await getIdentite()).nom}. Bonne journée!`;
  await (await prismaOrg()).db.lead.update({
    where: { id: lead.id },
    data: { optOut: true, engagementStatus: "OPT_OUT" },
  });
  // L1-01 : désabonnement du NUMÉRO (table DesabonnementContact) → tous les dossiers de ce numéro passent optOut et
  // leurs envois automatiques (relances texto ET courriel, textos planifiés) sont annulés. Au mieux : le lead
  // lui-même est déjà désabonné ci-dessus ; un échec ici est signalé (journal.error) sans bloquer l'adieu.
  // Le numéro qui a écrit (chatGuid, mis à jour à la réception) et le téléphone de la fiche s'il est différent.
  const numeros = [...new Set([lead.chatGuid, lead.phone].map((n) => (n ?? "").replace(/\D/g, "").slice(-10)).filter((n) => n.length === 10))];
  for (const numero of numeros) {
    await import("@/lib/envoi/desabonnements")
      .then((m) => m.desabonnerNumero(numero, { source: `mot : ${(motRecu ?? "").trim().slice(0, 40) || "?"}`, motRecu: motRecu ?? null, leadId: lead.id }))
      .catch((e) => journal.error("[orchestrator] désabonnement du numéro non inscrit (seul ce lead est désabonné)", e));
  }
  // Porte-à-porte (plan 18 §7 règle 4) : « ne plus me contacter » = la porte passe à « Ne pas cogner » (au mieux).
  await import("@/lib/pap/lead")
    .then(async (m) => m.nePlusCognerPourLead(await getOrgId(), lead.id))
    .catch((e) => journal.warn("[orchestrator] porte « Ne pas cogner » non posée", e));
  // Seul texto permis après un STOP (catégorie CONFIRMATION_DESABONNEMENT, une fois, dans les 15 min).
  const envoiAdieu: ContexteEnvoi = { categorie: "CONFIRMATION_DESABONNEMENT", leadId: lead.id, automatique: true, source: "adieu après STOP" };
  try {
    if (lead.chatGuid) await sendText(lead.chatGuid, adieu, envoiAdieu);
    else if (lead.phone) await startChat(lead.phone, adieu, envoiAdieu);
  } catch { /* L'envoi de confirmation peut échouer sans bloquer l'opt-out (Twilio 21610 : STOP déjà connu chez Twilio) */ }
  await (await prismaOrg()).db.leadMessage.create({
    data: { organizationId: await getOrgId(), leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: adieu, aiGenerated: false },
  });
}

/** Fil Messenger / Instagram du lead pour Jean, au mieux (jamais bloquant). */
async function conversationSocialeDuLead(leadId: string, phone: string | null): Promise<string | null> {
  try {
    const c = await (await prismaOrg()).db.contact.findFirst({ where: { leadId, email: { not: null } }, orderBy: { ordre: "asc" }, select: { email: true } });
    return await resumeConversationSociale(phone, c?.email ?? null);
  } catch {
    return null;
  }
}

// ─── Orchestrateur principal ──────────────────────────────────────────────────

export interface OrchestratorResult {
  ok: boolean;
  action: string;
  engagementStatus?: string;
  error?: string;
}

/**
 * Traite le dernier message entrant d'un lead :
 * opt-out → guard MAX_TURNS → IA → switch next_action → envoi/planification → persistance.
 */
/** Filet du poll : reprend un texto reçu resté sans réponse, mais seulement après 2 min (le webhook répond déjà). */
export const DELAI_FILET_MS = 2 * 60_000;
export function filetPeutReprendre(dernier: { direction: string; createdAt: Date } | null | undefined, maintenant = new Date()): boolean {
  return dernier?.direction === "INBOUND" && maintenant.getTime() - dernier.createdAt.getTime() >= DELAI_FILET_MS;
}

export async function handleInboundMessage(leadId: string): Promise<OrchestratorResult> {
  const lead = await chargerLead(leadId);
  if (!lead) return { ok: false, action: "no_lead", error: "Lead introuvable" };

  // 1. Opt-out déterministe
  if (lead.optOut) return { ok: true, action: "already_opted_out" };
  const lastMsg = lead.messages.at(-1);
  // 1a. Un seul répondant par message reçu (2026-11-17, doublon chez Martine) : le webhook Twilio et le
  // filet du poll pouvaient traiter le même texto en même temps → deux réponses identiques. La réservation
  // est une insertion unique en base : le second arrivé abandonne sans rien envoyer.
  if (!lastMsg || lastMsg.direction !== "INBOUND") return { ok: true, action: "deja_repondu" };
  const cleReservation = `orchestrateur:repondu:${lastMsg.id ?? `${leadId}:${new Date(lastMsg.createdAt).getTime()}`}`;
  if (!(await (await reglagesOrg()).creerSiAbsent(cleReservation, new Date().toISOString()))) {
    return { ok: true, action: "deja_repondu" };
  }

  try {
    return await repondre(lead, lastMsg);
  } catch (e) {
    // Échec imprévu : on libère la réservation pour que le filet du poll puisse reprendre ce texto.
    await (await reglagesOrg()).supprimer(cleReservation).catch(ignorerErreur("orchestrateur"));
    throw e;
  }
}

type LeadAvecMessages = NonNullable<Awaited<ReturnType<typeof chargerLead>>>;
async function chargerLead(leadId: string) {
  return (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, include: { messages: { orderBy: { createdAt: "asc" } } } });
}

async function repondre(lead: LeadAvecMessages, lastMsg: LeadAvecMessages["messages"][number]): Promise<OrchestratorResult> {
  const leadId = lead.id;
  if (isOptOut(lastMsg?.body ?? "")) {
    await handleOptOut(lead, lastMsg?.body ?? "");
    return { ok: true, action: "opt_out", engagementStatus: "OPT_OUT" };
  }

  // 2. MAX_TURNS guard
  const MAX_TURNS = parseInt(process.env.MAX_TURNS ?? "12");
  const outboundCount = lead.messages.filter((m) => m.direction === "OUTBOUND").length;
  if (outboundCount >= MAX_TURNS) {
    await notifyAdmin(lead.id, `⚠️ MAX_TURNS atteint — reprise humaine — ${lead.title}`, "HAUTE");
    await (await prismaOrg()).db.lead.update({ where: { id: leadId }, data: { engagementStatus: "HANDOFF" } });
    return { ok: true, action: "max_turns", engagementStatus: "HANDOFF" };
  }

  // 3. Appel IA (avec retry) — avec l'état du dossier (soumissions, RDV) pour
  // qu'Jean ne repropose pas une étape déjà faite.
  const { bbCursorMs: _ignore, ...rawFields } = (lead.qualificationData as Record<string, unknown> | null) ?? {};
  const fields = rawFields;
  const etatDossier = await buildEtatDossier(leadId);
  const identiteOrg = await getIdentite();
  // Objectif réglé (Réglages → Disponibilités) : visite, appel, ou au choix du client.
  const objectif = await lireObjectifIa();
  // Conversation Messenger / Instagram du même client (agent de ChatbotX) : Jean ne redemande rien (2026-11-22).
  const conversationSociale = await conversationSocialeDuLead(leadId, lead.phone);
  const indicatif = /^\+1(\d{3})/.exec(lead.phone ?? "")?.[1] ?? null;
  const systemPrompt =
    buildSystemPrompt(identiteOrg, fields, "", etatDossier, objectif, { conversationSociale, indicatif }) + consigneTon(identiteOrg.marque);
  const messages = buildMessages(lead.messages);

  let aiResp = await appelerIaAvecRetry({ system: systemPrompt, messages });
  if (!aiResp) {
    await notifyAdmin(lead.id, `⚠️ Réponse IA illisible — reprise humaine — ${lead.title}`, "HAUTE");
    await (await prismaOrg()).db.lead.update({ where: { id: leadId }, data: { engagementStatus: "HANDOFF" } });
    return { ok: false, action: "bad_json", engagementStatus: "HANDOFF" };
  }

  // 3b. Pendant l'appel IA (quelques secondes), le client a pu réécrire ou quelqu'un a pu répondre :
  // cette réponse est alors périmée. Le nouveau texto a son propre traitement, avec tout le fil.
  const depuis = await (await prismaOrg()).db.leadMessage.findFirst({
    where: { leadId, createdAt: { gt: lastMsg.createdAt }, OR: [{ direction: "INBOUND" }, { direction: "OUTBOUND", channel: "SMS" }] },
    select: { id: true },
  });
  if (depuis) return { ok: true, action: "perime" };

  // 4. Switch next_action
  let finalStatus = mapStatus(aiResp.lead_status, lead.engagementStatus);
  const existingFields = (lead.qualificationData as Record<string, unknown>) ?? {};
  const preferences = fusionnerPreferences(existingFields.preferences_rdv as Partial<PreferencesRdv> | undefined, aiResp.preferences_rdv);
  const extraFields: Record<string, unknown> = { preferences_rdv: preferences };
  let repetition = false;
  const envoyer = async (r: AiResponse) => {
    if ((await persistAndSend(lead, r)).repetition) repetition = true;
  };

  switch (aiResp.next_action) {
    case "ASK":
      await envoyer(aiResp);
      break;

    case "BOOK": {
      // Réécrit le 2026-11-12 : les préférences du client filtrent les créneaux, un créneau n'est
      // jamais reproposé, et on passe à un humain au lieu de tourner en rond.
      const series = lead.messages.filter((m) => m.direction === "OUTBOUND" && /disponibilités[^\n:]*:/.test(m.body)).length;
      const dejaProposes = Array.isArray(existingFields.creneaux_proposes) ? (existingFields.creneaux_proposes as string[]) : [];
      const resume = resumePreferences(preferences);
      const passerAHumain = async (reply: string, raison: string) => {
        aiResp.reply = reply;
        aiResp.next_action = "HANDOFF";
        finalStatus = "HANDOFF";
        // Passage pour une question d'horaire seulement : si le client redonne des disponibilités avant que l'admin
        // lui écrive, Jean reprend (lib/ia-leads/reprise.ts).
        extraFields.handoff_type = "creneaux";
        extraFields.handoff_at = new Date().toISOString();
        await notifyAdmin(lead.id, `📅 ${raison} — appeler ${lead.title} pour fixer le RDV (${resume})`, "HAUTE");
      };

      // Fin de semaine permise depuis le 2026-11-22 (L'admin) : les plages de Réglages → Disponibilités décident.
      if (series >= MAX_SERIES_CRENEAUX) {
        await passerAHumain(
          "Je comprends que nos disponibilités ne collent pas à votre horaire. Je vais vous appeler dans les prochaines 24 heures pour trouver un moment qui vous convient. 😊",
          `${series} séries de créneaux refusées`,
        );
      } else {
        try {
          const demain = demainQuebec();
          const typeRdv = typeRdvTexto(objectif, aiResp.type_rdv ?? existingFields.type_rdv);
          extraFields.type_rdv = typeRdv;
          const candidats = await proposeSlots({
            type: typeRdv,
            leadId: lead.id, // personne assignée + adresse du lead : temps de route (2026-11-20)
            count: 30,
            dureeMin: typeRdv === "appel" ? 15 : 30,
            daysAhead: HORIZON_JOURS_TEXTO,
            filtre: {
              jours: preferences.jours,
              joursExclus: preferences.joursExclus,
              moments: preferences.moments,
              plages: preferences.plages,
              datesExclues: preferences.datesExclues,
              aPartirDe: preferences.aPartirDe && preferences.aPartirDe > demain ? preferences.aPartirDe : demain,
              exclure: dejaProposes.map((t) => Date.parse(t)).filter((n) => !isNaN(n)),
              finMaxMinutes: FIN_MAX_TEXTO_MIN,
              maxParJour: 8,
            },
          });
          const slots = varierCreneaux(candidats, 3);
          if (slots.length > 0) {
            const slotLines = slots.map((s) => `• ${formatSlotFR(s)}`).join("\n");
            // Appel : le dire dans le message des créneaux (un client qui revient demander « êtes-vous disponible demain? »
            // ne doit pas croire à une visite).
            const pourAppel = typeRdv === "appel" ? " pour un appel téléphonique d'environ 15 minutes" : "";
            const intro = series === 0 ? `Super! Voici nos disponibilités${pourAppel} :` : `Pas de problème! Voici d'autres disponibilités${pourAppel} :`;
            aiResp.reply = `${intro}\n\n${slotLines}\n\nQuel moment vous conviendrait le mieux?`;
            extraFields.creneaux_proposes = [...dejaProposes, ...slots.map((s) => s.start.toISOString())];
          } else {
            await passerAHumain(
              "Je n'ai malheureusement pas de disponibilité qui correspond à votre horaire. Je vais vous appeler dans les prochaines 24 heures pour trouver un moment ensemble. 😊",
              "Aucun créneau compatible avec les préférences",
            );
          }
        } catch (e) {
          journal.error("[orchestrator] Erreur proposeSlots:", (e as Error).message);
          await passerAHumain(
            "Petit problème technique de mon côté! Je vais vous appeler dans les prochaines 24 heures pour trouver un moment ensemble. Désolé!",
            "Erreur proposeSlots",
          );
        }
      }
      await envoyer(aiResp);
      if (finalStatus !== "HANDOFF") finalStatus = "QUALIFIE";
      break;
    }

    case "CONFIRM_BOOKING": {
      const reserve = await handleConfirmBooking(lead, aiResp, objectif);
      finalStatus = reserve ? "QUALIFIE" : "HANDOFF";
      break;
    }

    case "DISQUALIFY":
      await envoyer(aiResp);
      finalStatus = "NON_QUALIFIE";
      break;

    case "HANDOFF":
      await envoyer(aiResp);
      finalStatus = "HANDOFF";
      extraFields.handoff_type = "autre";
      extraFields.handoff_at = new Date().toISOString();
      await notifyAdmin(lead.id, `🤝 Reprise humaine — ${lead.title} — ${aiResp.handoff_reason ?? ""}`, "HAUTE");
      break;

    case "END":
      await envoyer(aiResp);
      break;

    default:
      await envoyer(aiResp);
      break;
  }
  if (repetition) finalStatus = "HANDOFF";

  // 5. Persister les fields collectés + état
  const nonNullFields: Record<string, unknown> = {};
  if (aiResp.fields) {
    for (const [k, v] of Object.entries(aiResp.fields)) {
      if (v !== null && v !== undefined) nonNullFields[k] = v;
    }
  }

  // 5b. Géocoding automatique quand une adresse est collectée
  if (nonNullFields.adresse && !existingFields.geo_lat) {
    try {
      const geo = await geocodeAddress(nonNullFields.adresse as string);
      if (geo) {
        if (!nonNullFields.code_postal && geo.postalCode) nonNullFields.code_postal = geo.postalCode;
        nonNullFields.ville = geo.city;
        nonNullFields.geo_lat = geo.lat;
        nonNullFields.geo_lng = geo.lng;
        nonNullFields.adresse_complete = geo.address;
        // Déduire résidentiel/commercial si pas déjà rempli
        if (!nonNullFields.residentiel_commercial) {
          nonNullFields.residentiel_commercial = "résidentiel";
        }
        journal.info(`[orchestrator] Geocode: ${nonNullFields.adresse} → ${geo.postalCode} ${geo.city} (${geo.lat},${geo.lng})`);
      }
    } catch (e) {
      journal.error("[orchestrator] Geocode échoué:", (e as Error).message);
    }
  }

  await (await prismaOrg()).db.lead.update({
    where: { id: leadId },
    data: {
      qualificationData: {
        ...existingFields,
        ...nonNullFields,
        ...extraFields,
      } as Prisma.InputJsonValue,
      // Mettre à jour les champs Lead principaux si on a des données geo
      ...(nonNullFields.adresse_complete ? { address: nonNullFields.adresse_complete as string } : {}),
      ...(nonNullFields.ville ? { city: nonNullFields.ville as string } : {}),
      ...(nonNullFields.code_postal ? { postalCode: nonNullFields.code_postal as string } : {}),
      ...(nonNullFields.geo_lat ? { lat: nonNullFields.geo_lat as number } : {}),
      ...(nonNullFields.geo_lng ? { lng: nonNullFields.geo_lng as number } : {}),
      engagementStatus: finalStatus,
      lastContactedAt: new Date(),
    },
  });

  return { ok: true, action: aiResp.next_action.toLowerCase(), engagementStatus: finalStatus };
}

// Ré-export pour le worker
export { formatHeureFR, sendSms };
