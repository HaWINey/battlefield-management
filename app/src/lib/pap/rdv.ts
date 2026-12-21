/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §7 règle 4, T2.6) — RDV d'estimation pris à la porte.
 *
 * - Créneaux : lib/availability.ts (règles de disponibilité, Agenda Google, battement de 30 min) pour CHAQUE estimateur
 *   du réglage pap:estimateurs, avec le temps de route OSRM depuis le RDV précédent (proposeSlots → creneauTient,
 *   lib/deplacements). Jamais le jour même, fin au plus tard à 20 h (règles des créneaux du CRM).
 * - Réservation : Appointment (CONFIRME, assigné à l'estimateur), lead à l'étape RDV_BOOKE, événement Google au mieux,
 *   rappels par le mécanisme existant (RAPPEL_RDV, lib/jobs/rappels-rdv.ts : 24 h et 2 h avant).
 * - Texto de confirmation IMMÉDIAT : jamais de prix, signé au nom de l'entreprise (« Exemple » chez Exemple), rien pendant les
 *   heures de silence (lib/heures-silence.ts) ni après 20 h → reporté à la fin du silence (job SEND_SMS existant).
 * - « Ne plus me contacter » : optOut + porte « Ne pas cogner » (lib/pap/lead.ts nePlusCognerPourLead, branché à l'opt-out
 *   du Lead Engine).
 */
import { prendreRdv } from "@/lib/leads/rdv";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { prochainEnvoiPermis as prochainEnvoiPermisCommun, textoPermisMaintenant } from "@/lib/heures-silence";
import { demainQuebecCle, proposeSlots, type Slot } from "@/lib/availability";
import { formatDateFR } from "@/lib/utils";
import { contientUnPrix } from "@/lib/marketing/publication";
import { lireReglagesPap } from "./reglages";
import { CODE_STATUT } from "./statuts";

export const DUREE_RDV_MIN = 60;
/** Heure après laquelle aucun texto ne part (convention de Exemple : rien après 20 h) ; aussi la fin max d'un RDV. */
export const HEURE_LIMITE_TEXTO = 20;

export interface CreneauPap {
  /** ISO */
  debut: string;
  fin: string;
  estimateurId: string;
  estimateur: string;
  /** « mardi 8 juillet à 14 h 00 » (heure de Québec) */
  libelle: string;
}

const formatHeure = (d: Date) => new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).format(d).replace(":", " h ");
export const libelleCreneau = (d: Date) => `${formatDateFR(d)} à ${formatHeure(d)}`;

/** Fusion (pure) des créneaux de plusieurs estimateurs : par heure, un seul par début (le 1er estimateur de la liste). */
export function fusionnerCreneaux(parEstimateur: { estimateurId: string; estimateur: string; slots: Slot[] }[], nombre: number): CreneauPap[] {
  const vus = new Set<number>();
  const tous = parEstimateur.flatMap((e) => e.slots.map((s) => ({ ...e, s })));
  tous.sort((a, b) => a.s.start.getTime() - b.s.start.getTime());
  const out: CreneauPap[] = [];
  for (const t of tous) {
    if (vus.has(t.s.start.getTime())) continue;
    vus.add(t.s.start.getTime());
    out.push({ debut: t.s.start.toISOString(), fin: t.s.end.toISOString(), estimateurId: t.estimateurId, estimateur: t.estimateur, libelle: libelleCreneau(t.s.start) });
    if (out.length >= nombre) break;
  }
  return out;
}

/** Texto de confirmation (pur) : AUCUN prix, signé au nom de l'entreprise. */
export function texteConfirmationRdv(entreprise: string, prenom: string | null, debut: Date, signataire: string = entreprise): string {
  const salut = prenom ? `Bonjour ${prenom}` : "Bonjour";
  return `${salut}, votre rendez-vous d'estimation gratuite avec ${entreprise} est confirmé le ${libelleCreneau(debut)}. ` +
    `Vous recevrez un rappel avant la visite. Pour déplacer le rendez-vous, répondez simplement à ce texto. Répondez STOP pour ne plus recevoir de messages. — ${signataire}`;
}

/** Peut-on texter maintenant ? (pur) Règle commune (L2A-39, lib/heures-silence.ts) : jamais après 20 h ni avant 8 h, ni
 *  pendant les heures de silence de l'organisation. */
export function texteAutorise(maintenant: Date, silence: string | undefined): boolean {
  return textoPermisMaintenant(maintenant, silence);
}

/** Prochain moment permis pour texter (pur) : règle commune (lib/heures-silence.ts), par pas de 15 min, au plus 48 h. */
export function prochainEnvoiPermis(maintenant: Date, silence: string | undefined): Date {
  return prochainEnvoiPermisCommun(maintenant, silence);
}

/** Estimateurs (réglage pap:estimateurs) encore actifs dans l'organisation, avec leur nom. */
export async function estimateursDe(orgId: string): Promise<{ id: string; nom: string }[]> {
  const { estimateurs } = await lireReglagesPap(orgId);
  if (!estimateurs.length) return [];
  const membres = await prisma.membership.findMany({
    where: { organizationId: orgId, actif: true, userId: { in: estimateurs }, user: { active: true } },
    select: { user: { select: { id: true, name: true, email: true } } },
  });
  const parId = new Map(membres.map((m) => [m.user.id, m.user]));
  return estimateurs.filter((id) => parId.has(id)).map((id) => ({ id, nom: parId.get(id)!.name ?? parId.get(id)!.email ?? "Estimateur" }));
}

/**
 * Contrat D → E : créneaux d'estimation pour une porte/adresse, tous estimateurs confondus.
 * Erreur claire si aucun estimateur n'est réglé (Réglages → Porte-à-porte).
 */
export async function creneauxRdv(
  orgId: string,
  q: { adresse?: string | null; leadId?: string | null; dureeMin?: number; nombre?: number; jours?: number; aPartirDe?: string | null },
): Promise<{ ok: true; creneaux: CreneauPap[] } | { ok: false; error: string }> {
  const estimateurs = await estimateursDe(orgId);
  if (!estimateurs.length) return { ok: false, error: "Aucun estimateur n'est réglé pour recevoir les RDV (Réglages → Porte-à-porte)." };
  const dureeMin = q.dureeMin ?? DUREE_RDV_MIN;
  const nombre = Math.min(20, Math.max(1, q.nombre ?? 6));
  const demain = demainQuebecCle();
  const aPartirDe = q.aPartirDe && q.aPartirDe > demain ? q.aPartirDe : demain;
  const parEstimateur = await avecOrganisation(orgId, () =>
    Promise.all(
      estimateurs.map(async (e) => ({
        estimateurId: e.id,
        estimateur: e.nom,
        slots: await proposeSlots({
          daysAhead: q.jours ?? 14,
          count: nombre,
          dureeMin,
          type: "visite",
          personneId: e.id,
          leadId: q.leadId ?? undefined,
          adresse: q.adresse ?? null,
          filtre: { aPartirDe, finMaxMinutes: HEURE_LIMITE_TEXTO * 60, maxParJour: 3 },
        }).catch((err) => {
          journal.warn(`[pap] créneaux de ${e.id} illisibles`, err);
          return [] as Slot[];
        }),
      })),
    ),
  );
  return { ok: true, creneaux: fusionnerCreneaux(parEstimateur, nombre) };
}

export interface EntreeRdv {
  leadId: string;
  /** ISO, un début proposé par creneauxRdv. */
  debut: string;
  estimateurId: string;
  dureeMin?: number;
  porteId?: string | null;
}

export type ResultatRdv = { ok: true; appointmentId: string; debut: string; texto: "envoye" | "reporte" | "aucun" } | { ok: false; error: string };

/**
 * Contrat D → E : réserve le RDV (revérifie que le créneau est encore libre pour cet estimateur), confirme par texto,
 * planifie les rappels. Le vendeur ne voit que SES leads : la route vérifie lead.vendeurPapId avant d'appeler.
 */
export async function reserverRdv(orgId: string, vendeur: { id: string; name?: string | null }, e: EntreeRdv, maintenant = new Date()): Promise<ResultatRdv> {
  const db = prismaPourOrg(prisma, orgId);
  const debut = new Date(e.debut);
  if (!Number.isFinite(debut.getTime()) || debut <= maintenant) return { ok: false, error: "Heure du RDV invalide." };
  const dureeMin = e.dureeMin ?? DUREE_RDV_MIN;
  const lead = await db.lead.findFirst({
    where: { id: e.leadId, organizationId: orgId },
    select: { id: true, title: true, phone: true, chatGuid: true, optOut: true, address: true, city: true, assignedToId: true, contacts: { orderBy: { ordre: "asc" }, take: 1, select: { nom: true } } },
  });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  const estimateurs = await estimateursDe(orgId);
  const estimateur = estimateurs.find((x) => x.id === e.estimateurId);
  if (!estimateur) return { ok: false, error: "Cet estimateur ne reçoit pas les RDV du porte-à-porte." };

  // Rendez-vous par la fonction commune (L2A-12) : créneau revérifié pour CET estimateur (un collègue a pu le prendre
  // entre-temps), verrou par personne, « RDV booké » seulement si le lead n'est pas déjà plus avancé (avant : un lead en
  // « Soumission envoyée » ou « Gagné » reculait), événement Google, rappels.
  const adresse = [lead.address, lead.city].filter(Boolean).join(", ") || null;
  const r = await avecOrganisation(orgId, () =>
    prendreRdv({
      leadId: lead.id,
      quand: debut,
      type: "visite",
      dureeMin,
      adresse,
      assigneeId: estimateur.id,
      source: "porte_a_porte",
      acteur: { user: { id: vendeur.id, name: vendeur.name ?? "un vendeur" } },
      creneau: "exiger_libre",
      siDejaUnRdv: "refuser",
      filtreCreneau: { finMaxMinutes: HEURE_LIMITE_TEXTO * 60 },
      detailGoogle: `RDV pris à la porte par ${vendeur.name ?? "un vendeur"}.`,
      maintenant,
    }),
  );
  if (!r.ok) {
    if (r.code === "CRENEAU_PRIS") return { ok: false, error: "Ce créneau vient d'être pris : choisissez-en un autre." };
    return { ok: false, error: r.error };
  }
  // Lead sans personne assignée : il revient à l'estimateur qui ira au RDV.
  if (!lead.assignedToId) await db.lead.updateMany({ where: { id: lead.id }, data: { assignedToId: estimateur.id } });
  if (e.porteId) {
    const statut = await db.statutPorte.findFirst({ where: { code: CODE_STATUT.rdv }, select: { id: true } });
    if (statut) await db.porte.updateMany({ where: { id: e.porteId, leadId: lead.id }, data: { statutId: statut.id, prochaineVisite: null } });
  }
  const appt = { id: r.appointmentId };

  const texto = await avecOrganisation(orgId, () => confirmerParTexto(orgId, lead, debut, maintenant)).catch((err) => {
    journal.error("[pap] texto de confirmation du RDV en échec", err);
    return "aucun" as const;
  });
  return { ok: true, appointmentId: appt.id, debut: debut.toISOString(), texto };
}

async function confirmerParTexto(
  orgId: string,
  lead: { id: string; title: string; phone: string | null; chatGuid: string | null; optOut: boolean; contacts: { nom: string }[] },
  debut: Date,
  maintenant: Date,
): Promise<"envoye" | "reporte" | "aucun"> {
  if (lead.optOut || (!lead.phone && !lead.chatGuid)) return "aucun";
  const db = prismaPourOrg(prisma, orgId);
  const { getIdentite } = await import("@/lib/organisation/parametres");
  const identite = await getIdentite(orgId);
  const prenom = (lead.contacts[0]?.nom ?? lead.title).split(" ")[0] || null;
  // Convention : avec les leads, l'opératrice signe « Exemple » ; une autre entreprise signe de son nom.
  const corps = texteConfirmationRdv(identite.nom, prenom, debut, identite.marque.operatrice ? "Exemple" : identite.nom);
  if (contientUnPrix(corps)) throw new Error("texto de confirmation avec un montant : refusé");
  const silence = process.env.QUIET_HOURS;
  if (!texteAutorise(maintenant, silence)) {
    await db.leadMessage.create({ data: { organizationId: orgId, leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: corps, aiGenerated: false } });
    await db.scheduledJob.create({
      data: { organizationId: orgId, type: "SEND_SMS", runAt: prochainEnvoiPermis(maintenant, silence), status: "PENDING", payload: { leadId: lead.id, body: corps } as unknown as Prisma.InputJsonValue },
    });
    return "reporte";
  }
  const { sendSms } = await import("@/lib/orchestrator");
  const providerId = await sendSms(lead, corps, { categorie: "CLIENT_TRANSACTION", leadId: lead.id, source: "confirmation RDV porte-à-porte" });
  await db.leadMessage.create({ data: { organizationId: orgId, leadId: lead.id, channel: "SMS", direction: "OUTBOUND", body: corps, aiGenerated: false, providerId: providerId ?? null } });
  return "envoye";
}
