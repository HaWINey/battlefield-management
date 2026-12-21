/**
 * Prise de rendez-vous par l'agent IA des messages privés (ChatbotX : Messenger / Instagram).
 *
 * L'agent appelle ces fonctions par le petit serveur d'outils /api/chatbot/rdv (jeton
 * CHATBOT_RDV_TOKEN). Trois outils seulement, rien d'autre du CRM n'est exposé :
 *   - creneauxDisponibles : créneaux libres (règles de disponibilité + Google Agenda) ;
 *   - reserverRdv : lead qualifié + rendez-vous (visite 30 min ou appel 15 min) + Google Agenda
 *     + rappels + alerte à l'admin ;
 *   - enregistrerDemande : lead qualifié sans rendez-vous (l'équipe rappelle).
 * Les règles de communication habituelles s'appliquent : jamais de prix.
 */
import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import { rattacherClientExistant } from "@/lib/clients/retrouver";
import { filtreRdvQuiBloque } from "@/lib/clients/correspondance";
import { donneesRdvBooke, effetsRdvBooke } from "@/lib/leads/etape-rdv";
import { deplacerRdv as deplacerRdvCommun, prendreRdv } from "@/lib/leads/rdv";
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { proposeSlots, formatSlotFr, demainQuebecCle, momentDe, type FiltreCreneaux, type MomentJournee } from "@/lib/availability";
import { partiesQuebec } from "@/lib/fuseau-quebec";
import { texterAdmin } from "@/lib/notify-admin";
import { toE164 } from "@/lib/sms";
import { telephoneValide } from "@/lib/lead-intake";
import { structurerLead } from "@/lib/leads/structurer";
import { enregistrerTouche } from "@/lib/marketing/touches";

export type TypeRdv = "visite" | "appel";

/** Durée du rendez-vous (minutes). */
export const DUREE_MIN: Record<TypeRdv, number> = { visite: 30, appel: 15 };
/** Préavis minimal avant un rendez-vous (heures) : pas de visite le jour même à la dernière minute. */
export const PREAVIS_H: Record<TypeRdv, number> = { visite: 18, appel: 2 };

/** Jusqu'où l'agent peut réserver : 6 mois (L'admin, 2026-11-22 ; avant 14 jours → « aucune dispo » après le 25 nov.). */
const JOURS_HORIZON = 183;
const MAX_PROPOSES = 6;
const MAX_PAR_JOUR = 2;

/** Préférences d'horaire du client, passées par l'agent à creneaux_disponibles (2026-11-22). */
export interface PreferencesCreneaux {
  /** « lundi », « samedi »… */
  jours?: unknown;
  /** « matin », « apres-midi », « soir » (« midi », « heure du dîner », « fin de journée » acceptés). */
  moments?: unknown;
  /** Première date acceptable « AAAA-MM-JJ ». */
  a_partir_du?: unknown;
}

const NOMS_JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS_FR = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];

function sansAccent(v: string): string {
  return v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function liste(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string").map(sansAccent).filter(Boolean);
  if (typeof v === "string" && v.trim()) return v.split(/[,;/]| et | ou /).map(sansAccent).filter(Boolean);
  return [];
}

/** Préférences de l'agent → filtre de proposeSlots. Valeurs inconnues ignorées (jamais d'erreur pour l'agent). */
export function filtreDesPreferences(p: PreferencesCreneaux = {}, maintenant = new Date()): FiltreCreneaux {
  const jours = new Set<number>();
  for (const j of liste(p.jours)) {
    if (/fin de semaine|weekend|week-end|fds/.test(j)) { jours.add(0); jours.add(6); continue; }
    if (/semaine/.test(j)) { [1, 2, 3, 4, 5].forEach((x) => jours.add(x)); continue; }
    const i = NOMS_JOURS.findIndex((n) => j.startsWith(n.slice(0, 3)));
    if (i >= 0) jours.add(i);
  }
  const moments = new Set<MomentJournee>();
  for (const m of liste(p.moments)) {
    if (/matin|am\b|avant-midi/.test(m)) moments.add("matin");
    else if (/apres|pm\b/.test(m)) moments.add("apres-midi");
    else if (/midi|diner|lunch/.test(m)) { moments.add("matin"); moments.add("apres-midi"); }
    else if (/soir|fin de journee|souper/.test(m)) moments.add("soir");
  }
  const demain = demainQuebecCle(maintenant);
  let voulu = typeof p.a_partir_du === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.a_partir_du.trim()) ? p.a_partir_du.trim() : "";
  // L'agent ne connaît pas toujours l'année (essai du 2026-11-22 : « 2025-11-27 » pour « après le 27 novembre ») :
  // une date passée garde son mois et son jour, à la prochaine occurrence.
  if (voulu && voulu < demain) {
    const an = Number(demain.slice(0, 4));
    const md = voulu.slice(4);
    voulu = `${an}${md}` >= demain ? `${an}${md}` : `${an + 1}${md}`;
  }
  return {
    ...(jours.size ? { jours: [...jours] } : {}),
    ...(moments.size ? { moments: [...moments] } : {}),
    aPartirDe: voulu > demain ? voulu : demain,
  };
}

/** Jour (« AAAA-MM-JJ ») désigné par un créneau en iso ou en texte (« mardi 24 novembre à 11 h 00 »), sinon null. */
export function jourDuCreneau(demande: string, maintenant = new Date()): string | null {
  if (/^\d{4}-\d{2}-\d{2}T/.test(demande)) {
    const d = new Date(demande);
    if (isNaN(d.getTime())) return null;
    const q = partiesQuebec(d);
    return `${q.annee}-${String(q.mois).padStart(2, "0")}-${String(q.jour).padStart(2, "0")}`;
  }
  const m = /(\d{1,2})(?:er)?\s+([a-z]+)/.exec(sansAccent(demande));
  if (!m) return null;
  const mois = MOIS_FR.findIndex((x) => m[2].startsWith(x.slice(0, 4)));
  if (mois < 0) return null;
  const q = partiesQuebec(maintenant);
  let annee = q.annee;
  if (mois + 1 < q.mois || (mois + 1 === q.mois && Number(m[1]) < q.jour)) annee += 1;
  return `${annee}-${String(mois + 1).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
}

export interface CreneauPropose {
  /** À repasser tel quel à reserverRdv. */
  iso: string;
  /** Texte à montrer au client, ex. « mardi 10 novembre à 17 h 00 ». */
  texte: string;
}

export interface QualificationEntree {
  prenom?: unknown;
  nom?: unknown;
  telephone?: unknown;
  courriel?: unknown;
  type_projet?: unknown;
  ville?: unknown;
  adresse?: unknown;
  details?: unknown;
  echeancier?: unknown;
  proprietaire?: unknown;
  canal?: unknown;
}

export interface ReservationEntree extends QualificationEntree {
  type?: unknown;
  /** Texte du créneau tel que retourné par creneauxDisponibles (ou sa valeur iso). */
  creneau?: unknown;
  creneau_iso?: unknown;
}

function texte(v: unknown, max = 500): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function typeRdv(v: unknown): TypeRdv {
  return texte(v).toLowerCase() === "appel" ? "appel" : "visite";
}

function cleJour(d: Date): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

async function creneauxLibres(type: TypeRdv, maintenant: Date, adresse?: string, filtre?: FiltreCreneaux, count = 500) {
  const demain = demainQuebecCle(maintenant);
  return proposeSlots({
    // Adresse connue (réservation) : temps de route réel depuis / vers les RDV voisins (2026-11-20).
    adresse: adresse || null,
    count,
    daysAhead: JOURS_HORIZON,
    dureeMin: DUREE_MIN[type],
    from: new Date(maintenant.getTime() + PREAVIS_H[type] * 3600_000),
    type,
    // Jamais le jour même, appel comme visite (L'admin, 2026-11-20 : appel offert à 17 h 15 le jour même, trop tôt).
    // Jours et heures : plages de Réglages → Disponibilités (fin de semaine permise depuis le 2026-11-22).
    filtre: { ...(filtre ?? {}), aPartirDe: filtre?.aPartirDe && filtre.aPartirDe > demain ? filtre.aPartirDe : demain },
  });
}

/**
 * Jusqu'à 6 créneaux libres selon les préférences du client, au plus 2 par jour et de deux moments différents
 * (2026-11-22 : avant, toujours les premiers de la journée, 8 h et 8 h 30, sur les 3 prochains jours).
 */
export async function creneauxDisponibles(type: TypeRdv, maintenant = new Date(), preferences: PreferencesCreneaux = {}): Promise<CreneauPropose[]> {
  const libres = await creneauxLibres(type, maintenant, undefined, filtreDesPreferences(preferences, maintenant), 2000);
  const parJour = new Map<string, Set<string>>();
  const choisis: CreneauPropose[] = [];
  for (const s of libres) {
    const jour = cleJour(s.start);
    const moments = parJour.get(jour) ?? new Set<string>();
    const moment = momentDe(partiesQuebec(s.start).heure);
    if (moments.size >= MAX_PAR_JOUR || moments.has(moment)) continue;
    moments.add(moment);
    parJour.set(jour, moments);
    choisis.push({ iso: s.start.toISOString(), texte: formatSlotFr(s) });
    if (choisis.length >= MAX_PROPOSES) break;
  }
  return choisis;
}

interface Qualification {
  prenom: string;
  nom: string;
  phone: string;
  telephoneBrut: string;
  courriel: string | null;
  typeProjet: string;
  ville: string;
  adresse: string;
  details: string;
  echeancier: string;
  proprietaire: string;
  canal: string;
}

/** Valide la qualification minimale. Lève une erreur lisible par l'agent (il redemande l'info au client). */
export function validerQualification(e: QualificationEntree, exigerAdresse: boolean): Qualification {
  const manquants: string[] = [];
  const prenom = texte(e.prenom, 80);
  const telephoneBrut = texte(e.telephone, 40);
  const typeProjet = texte(e.type_projet, 120);
  const ville = texte(e.ville, 120);
  const adresse = texte(e.adresse, 200);
  if (!prenom) manquants.push("prenom");
  if (!telephoneValide(telephoneBrut)) manquants.push("telephone (10 chiffres)");
  if (!typeProjet) manquants.push("type_projet");
  if (!ville) manquants.push("ville");
  if (exigerAdresse && !adresse) manquants.push("adresse (pour la visite)");
  if (manquants.length) {
    throw new Error(`Information manquante : ${manquants.join(", ")}. Demande-la au client avant de réessayer.`);
  }
  return {
    prenom,
    nom: texte(e.nom, 80),
    phone: toE164(telephoneBrut),
    telephoneBrut,
    courriel: texte(e.courriel, 160) || null,
    typeProjet,
    ville,
    adresse,
    details: texte(e.details, 1000),
    echeancier: texte(e.echeancier, 160),
    proprietaire: texte(e.proprietaire, 40),
    canal: texte(e.canal, 40) || "messagerie",
  };
}

function resume(q: Qualification): string {
  return [
    `Projet : ${q.typeProjet}`,
    `Ville : ${q.ville}`,
    q.adresse ? `Adresse : ${q.adresse}` : "",
    q.echeancier ? `Échéancier : ${q.echeancier}` : "",
    q.proprietaire ? `Propriétaire : ${q.proprietaire}` : "",
    q.details ? `Détails : ${q.details}` : "",
    `Source : agent IA (${q.canal})`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Lead ouvert au même numéro qui recevra la demande (ou la réservation), sinon null. */
async function leadOuvertPour(phone: string, stage: "NOUVEAU" | "RDV_BOOKE") {
  return (await prismaOrg()).db.lead.findFirst({
    // Réservation : un lead « Perdu » au même numéro est REPRIS (il revient, 2026-11-27) au lieu d'un doublon.
    where: { phone, archivedAt: null, stage: { notIn: stage === "RDV_BOOKE" ? ["GAGNE", "FINI", "EN_COURS"] : ["GAGNE", "PERDU", "FINI", "EN_COURS"] } },
    orderBy: { createdAt: "desc" },
  });
}

/** Retrouve un lead ouvert au même numéro, sinon en crée un (source : réseaux sociaux). */
async function leadPour(q: Qualification, engagementStatus: string, stage: "NOUVEAU" | "RDV_BOOKE"): Promise<{ id: string; title: string }> {
  const donnees: Prisma.InputJsonObject = {
    prenom: q.prenom,
    nom: q.nom,
    courriel: q.courriel,
    type_projet: q.typeProjet,
    ville: q.ville,
    adresse: q.adresse,
    echeancier: q.echeancier,
    proprietaire: q.proprietaire,
    message: q.details,
    canal: q.canal,
    origine: "agent_ia_chatbotx",
  };
  const existant = await leadOuvertPour(q.phone, stage);
  if (existant) {
    const avant = (existant.qualificationData as Prisma.JsonObject | null) ?? {};
    await (await prismaOrg()).db.lead.update({
      where: { id: existant.id },
      data: {
        engagementStatus,
        // Règle commune des rendez-vous pris (lib/leads/etape-rdv.ts) : étapes en pause et « Perdu » comprises.
        ...(stage === "RDV_BOOKE" ? donneesRdvBooke(existant.stage) : {}),
        city: existant.city ?? q.ville,
        address: existant.address ?? (q.adresse || null),
        qualificationData: { ...avant, ...donnees },
      },
    });
    if (stage === "RDV_BOOKE") await effetsRdvBooke(existant, existant.stage, { par: "l'agent IA (messagerie)" });
    return { id: existant.id, title: existant.title };
  }
  const title = `${q.prenom} ${q.nom}`.trim();
  const cree = await (await prismaOrg()).db.lead.create({
    data: {
      organizationId: await getOrgId(),
      title,
      stage,
      source: "RESEAU_SOCIAL",
      phone: q.phone,
      city: q.ville,
      address: q.adresse || null,
      description: resume(q),
      engagementStatus,
      consentSource: "messagerie_sociale",
      consentAt: new Date(),
      qualificationData: donnees,
      contacts: {
        create: { organizationId: await getOrgId(), nom: title, telephone: q.telephoneBrut, email: q.courriel, lien: "PRINCIPAL", isPrimary: true, ordre: 0 },
      },
    },
  });
  // Touche d'arrivée (L2A-37) : messagerie sociale (ChatbotX), au mieux.
  await enregistrerTouche({ leadId: cree.id, source: "RESEAU_SOCIAL", canal: "messagerie_sociale" });
  // Client déjà servi qui revient : relié à sa fiche client (même téléphone ou courriel), au mieux.
  await rattacherClientExistant(cree.id);
  await structurerLead(cree.id);
  return { id: cree.id, title };
}

async function alerterAdmin(leadId: string, description: string): Promise<void> {
  await creerTacheSuiviLead({
    organizationId: await getOrgId(),
    titre: description.slice(0, 100),
    description,
    priorite: "HAUTE",
    statut: "A_FAIRE",
    echeance: new Date(Date.now() + 24 * 3600_000),
    leadId,
  });
  await texterAdmin(description);
}

function normaliser(v: string): string {
  return v
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .replace(/h00$/, "h");
}

/**
 * Le créneau demandé par l'agent désigne-t-il cette date ? Accepte la valeur iso (avec fuseau)
 * ou le texte montré au client, avec ou sans le jour de la semaine (« 10 novembre à 14 h 30 »).
 */
export function memeCreneau(demande: string, d: Date): boolean {
  if (/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/.test(demande)) {
    return new Date(demande).getTime() === d.getTime();
  }
  const voulu = normaliser(demande);
  const reel = normaliser(formatSlotFr({ start: d, end: d }));
  return voulu.length >= 8 && /\d/.test(voulu) && (reel === voulu || reel.endsWith(voulu));
}

export interface ReservationResultat {
  ok: true;
  leadId: string;
  rendezVousId: string;
  /** Phrase de confirmation à donner au client. */
  confirmation: string;
}

/** Réserve un créneau : lead + rendez-vous + Google Agenda + rappels + alerte à l'admin. */
export async function reserverRdv(e: ReservationEntree, maintenant = new Date()): Promise<ReservationResultat> {
  const type = typeRdv(e.type);
  // L'adresse n'est plus exigée (2026-11-22 : Nathalie avait choisi son créneau puis « je veux éviter le robot ») :
  // sans adresse, la visite est réservée « adresse à confirmer » et l'admin est prévenu.
  const q = validerQualification(e, false);

  // Le créneau choisi arrive en texte (« mardi 10 novembre à 14 h 30 ») ou en valeur iso.
  const demandes = [texte(e.creneau, 80), texte(e.creneau_iso, 80)].filter(Boolean);
  if (demandes.length === 0) {
    throw new Error("Créneau manquant. Appelle creneaux_disponibles et repasse le texte exact du créneau choisi par le client.");
  }
  const correspond = (d: Date) => demandes.some((x) => memeCreneau(x, d));
  const libelle = type === "visite" ? "Visite pour la soumission" : "Appel téléphonique";
  const texteDe = (d: Date) => formatSlotFr({ start: d, end: new Date(d.getTime() + DUREE_MIN[type] * 60000) });

  // Le créneau doit être libre maintenant (règles + rendez-vous + Google Agenda).
  // UN rendez-vous par client (2026-11-22, Ginette : l'agent ne garde pas le résultat de ses outils et a réservé 4 fois
  // en 3 minutes, chaque nouvelle réservation tombant sur la précédente). Même créneau → déjà confirmé ; autre créneau
  // et rendez-vous pris il y a moins de 2 h (même conversation) → il est DÉPLACÉ ; plus ancien → l'équipe s'en occupe.
  // Lot 5a : la règle vaut pour le lead qui recevra la réservation et pour tout autre lead encore ouvert ; un rendez-vous
  // à venir sur un lead FERMÉ (gagné, en chantier, fini : autre projet du même client) ne bloque plus une 2e visite.
  // Un rendez-vous passé ne bloque jamais.
  const cible = await leadOuvertPour(q.phone, "RDV_BOOKE");
  const existant = await (await prismaOrg()).db.appointment.findFirst({
    where: filtreRdvQuiBloque(q.phone, cible?.id ?? null, maintenant),
    orderBy: { createdAt: "desc" },
  });
  if (existant && correspond(existant.dateHeure)) {
    return { ok: true, leadId: existant.leadId, rendezVousId: existant.id, confirmation: `${libelle} déjà confirmé(e) : ${texteDe(existant.dateHeure)}. Ne rappelle plus reserver_rdv.` };
  }
  if (existant && maintenant.getTime() - existant.createdAt.getTime() > 2 * 3600_000) {
    await alerterAdmin(existant.leadId, `📅 ${q.prenom} (${q.phone}) demande à l'agent IA de changer son rendez-vous du ${texteDe(existant.dateHeure)} — à toi de le déplacer`).catch(() => undefined);
    throw new Error(`Ce client a déjà un rendez-vous le ${texteDe(existant.dateHeure)}. Ne réserve rien : dis-lui que tu transmets sa demande de changement à l'équipe, qui le contacte.`);
  }

  const jourVoulu = demandes.map((x) => jourDuCreneau(x, maintenant)).find(Boolean) ?? undefined;
  const libres = await creneauxLibres(type, maintenant, type === "visite" ? q.adresse : undefined, jourVoulu ? { aPartirDe: jourVoulu } : undefined, 500);
  const quand = libres.find((s) => correspond(s.start))?.start;
  if (!quand) {
    throw new Error("Ce créneau n'est pas ou n'est plus disponible. Appelle creneaux_disponibles et propose au client seulement les créneaux retournés.");
  }
  const quandTexte = texteDe(quand);

  if (existant) return deplacerRdv(existant, quand, type, q, maintenant);

  const lead = await leadPour(q, "RDV_PRIS", "RDV_BOOKE");
  // Rendez-vous par la fonction commune (L2A-12) : verrou par personne, créneau revérifié, Google, rappels.
  const r = await prendreRdv({
    leadId: lead.id,
    quand,
    type,
    dureeMin: DUREE_MIN[type],
    adresse: q.adresse || null,
    source: "agent_messagerie",
    acteur: { par: "l'agent IA (messagerie)" },
    creneau: "exiger_libre",
    siDejaUnRdv: "deplacer",
    detailGoogle: resume(q),
    maintenant,
  });
  if (!r.ok) {
    await alerterAdmin(lead.id, `⚠️ L'agent IA (${q.canal}) n'a pas pu réserver ${quandTexte} pour ${lead.title} (${q.phone}) : ${r.error}`).catch(() => undefined);
    throw new Error("Ce créneau n'est pas ou n'est plus disponible. Appelle creneaux_disponibles et propose au client seulement les créneaux retournés.");
  }
  const rdv = { id: r.appointmentId };
  await rangerPiecesPlusTard(lead.id);

  await alerterAdmin(
    lead.id,
    `✅ ${type === "visite" ? "Visite" : "Appel"} réservé par l'agent IA (${q.canal}) — ${lead.title} — ${quandTexte} — ${q.typeProjet}, ${q.ville} — ${q.phone}${type === "visite" && !q.adresse ? " — ⚠️ ADRESSE À CONFIRMER avec le client" : ""}`,
  ).catch((err) => journal.error("[chatbot-rdv] alerte l'admin :", (err as Error).message));

  return { ok: true, leadId: lead.id, rendezVousId: rdv.id, confirmation: `${libelle} confirmé(e) : ${quandTexte}.` };
}

/** Photos et notes du client dans Messenger → fiche du lead, maintenant et plus tard (au mieux). */
async function rangerPiecesPlusTard(leadId: string): Promise<void> {
  try {
    const { planifierRangementMessagerie } = await import("@/lib/leads/pieces-client");
    await planifierRangementMessagerie(leadId);
  } catch (e) {
    journal.warn("[chatbot-rdv] rangement des pièces du client non planifié", (e as Error).message);
  }
}

/** Le client change d'idée dans la même conversation : son rendez-vous est déplacé (jamais un deuxième). */
async function deplacerRdv(
  existant: { id: string; leadId: string; dateHeure: Date; googleEventId: string | null },
  quand: Date,
  type: TypeRdv,
  q: Qualification,
  maintenant: Date,
): Promise<ReservationResultat> {
  const libelle = type === "visite" ? "Visite pour la soumission" : "Appel téléphonique";
  const texteDe = (d: Date) => formatSlotFr({ start: d, end: new Date(d.getTime() + DUREE_MIN[type] * 60000) });
  // Déplacement par la fonction commune (L2A-12) : l'événement Google garde sa description, rappels de la nouvelle heure.
  const r = await deplacerRdvCommun(existant.id, quand, {
    type,
    dureeMin: DUREE_MIN[type],
    ...(q.adresse ? { adresse: q.adresse } : {}),
    source: "agent_messagerie",
    acteur: { par: "l'agent IA (messagerie)" },
    creneau: "exiger_libre",
    maintenant,
  });
  if (!r.ok) {
    throw new Error("Ce créneau n'est pas ou n'est plus disponible. Appelle creneaux_disponibles et propose au client seulement les créneaux retournés.");
  }
  const lead = (await (await prismaOrg()).db.lead.findUnique({ where: { id: existant.leadId }, select: { id: true, title: true } })) ?? { id: existant.leadId, title: q.prenom };
  await rangerPiecesPlusTard(lead.id);
  await alerterAdmin(lead.id, `🔁 Rendez-vous déplacé par l'agent IA (${q.canal}) — ${lead.title} — ${texteDe(existant.dateHeure)} → ${texteDe(quand)}`).catch(() => undefined);
  return { ok: true, leadId: lead.id, rendezVousId: existant.id, confirmation: `${libelle} déplacé(e) au ${texteDe(quand)} (l'ancienne heure est annulée).` };
}

/** Client intéressé qui ne choisit pas de créneau : lead qualifié + alerte, l'équipe rappelle. */
export async function enregistrerDemande(e: QualificationEntree): Promise<{ ok: true; leadId: string; confirmation: string }> {
  const q = validerQualification(e, false);
  const lead = await leadPour(q, "QUALIFIE", "NOUVEAU");
  await rangerPiecesPlusTard(lead.id);
  await alerterAdmin(
    lead.id,
    `🤝 Demande reçue par l'agent IA (${q.canal}), à rappeler — ${lead.title} — ${q.typeProjet}, ${q.ville} — ${q.phone}`,
  ).catch((err) => journal.error("[chatbot-rdv] alerte l'admin :", (err as Error).message));
  return { ok: true, leadId: lead.id, confirmation: "Demande transmise à l'équipe, qui rappelle en 24 h ouvrables." };
}

export interface AnnulationEntree {
  prenom?: unknown;
  telephone?: unknown;
  raison?: unknown;
  /** Le client veut être recontacté plus tard (« dans quelques mois ») : date AAAA-MM-JJ, sinon vide. */
  recontacter_le?: unknown;
  canal?: unknown;
}

/** Délai par défaut quand le client veut « remettre ça à plus tard » sans date précise (jours). */
const RECONTACT_DEFAUT_JOURS = 90;

/**
 * Le client annule son rendez-vous (ou le reporte à plus tard) dans Messenger / Instagram (2026-11-24, Solange Essai :
 * le bot n'avait aucun outil, il a répondu « je transmets à l'équipe » et rien n'a suivi). Rendez-vous annulé
 * partout (CRM, Google Agenda, rappels), note sur la fiche, lead en « Plus tard » s'il veut être recontacté,
 * tâche + texto à l'admin dans tous les cas. Sans rendez-vous trouvé : L'admin est quand même prévenu.
 */
export async function annulerRdv(e: AnnulationEntree, maintenant = new Date()): Promise<{ ok: true; annule: boolean; confirmation: string }> {
  const prenom = texte(e.prenom, 80);
  const telephoneBrut = texte(e.telephone, 40);
  if (!telephoneValide(telephoneBrut)) {
    throw new Error("Information manquante : telephone (10 chiffres). Prends celui du formulaire ou demande-le au client.");
  }
  const phone = toE164(telephoneBrut);
  const raison = texte(e.raison, 500) || "non précisée";
  const canal = texte(e.canal, 40) || "messagerie";
  const { db } = await prismaOrg();

  const rdv = await db.appointment.findFirst({
    where: { statut: "CONFIRME", dateHeure: { gt: new Date(maintenant.getTime() - 3600_000) }, lead: { phone } },
    orderBy: { dateHeure: "asc" },
    select: { leadId: true, dateHeure: true, dureeMin: true },
  });
  const lead =
    (rdv && (await db.lead.findUnique({ where: { id: rdv.leadId }, select: { id: true, title: true, stage: true, assignedToId: true } }))) ||
    (await db.lead.findFirst({ where: { phone, archivedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, stage: true, assignedToId: true } }));
  const qui = lead?.title || prenom || phone;

  if (!lead) {
    await texterAdmin(`❓ ${qui} (${phone}) demande à l'agent IA (${canal}) d'annuler un rendez-vous, mais aucune fiche à ce numéro — raison : ${raison}`).catch(() => undefined);
    return { ok: true, annule: false, confirmation: "Aucun rendez-vous trouvé à ce numéro : la demande est transmise à l'équipe, qui confirme l'annulation au client." };
  }

  const { annulerRdvLead } = await import("@/lib/leads/annuler-rdv");
  // Journal (historique du lead + audit) écrit par annulerRdvLead : « ❌ RDV du … annulé — par le client via l'agent IA ».
  const annules = await annulerRdvLead(lead.id, { par: `le client via l'agent IA (${canal})` }, `raison : ${raison}`);
  const quand = annules[0] ? formatSlotFr({ start: annules[0].dateHeure, end: new Date(annules[0].dateHeure.getTime() + 30 * 60000) }) : null;

  // « Remettre ça dans quelques mois » : lead en Plus tard (suivis automatiques arrêtés + tâche de rappel).
  const veutPlusTard = Boolean(texte(e.recontacter_le, 20)) || /plus tard|mois|printemps|été|automne|hiver|reporter|remettre/i.test(raison);
  let rappelLe: Date | null = null;
  if (veutPlusTard && !["GAGNE", "PERDU", "PLUS_TARD"].includes(lead.stage)) {
    const { appliquerEtape, lireDateRappel } = await import("@/lib/leads/etapes");
    rappelLe = lireDateRappel(texte(e.recontacter_le, 20), maintenant) ?? new Date(maintenant.getTime() + RECONTACT_DEFAUT_JOURS * 86_400_000);
    await db.lead.update({ where: { id: lead.id }, data: { stage: "PLUS_TARD" } });
    await appliquerEtape(lead, lead.stage, "PLUS_TARD", rappelLe, maintenant);
  } else if (lead.stage === "RDV_BOOKE") {
    await db.lead.update({ where: { id: lead.id }, data: { stage: "CONTACTE" } });
  }

  const jour = rappelLe ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric" }).format(rappelLe) : null;
  const resumeTxt = `${quand ? `Rendez-vous du ${quand} ANNULÉ` : "Demande d'annulation (aucun rendez-vous confirmé trouvé)"} par le client via l'agent IA (${canal}) — raison : ${raison}${jour ? ` — à recontacter vers le ${jour}` : ""}`;
  if (!annules.length || jour) await db.activity.create({ data: { organizationId: await getOrgId(), leadId: lead.id, type: "NOTE", contenu: annules.length ? `📆 À recontacter vers le ${jour}` : `❌ ${resumeTxt}` } });
  await alerterAdmin(lead.id, `❌ ${lead.title} — ${resumeTxt}`).catch((err) => journal.error("[chatbot-rdv] alerte l'admin :", (err as Error).message));

  return {
    ok: true,
    annule: annules.length > 0,
    confirmation: quand
      ? `Rendez-vous du ${quand} annulé${jour ? ` ; l'équipe recontactera le client vers le ${jour}` : ""}.`
      : "Aucun rendez-vous confirmé trouvé : la demande est notée et transmise à l'équipe.",
  };
}
