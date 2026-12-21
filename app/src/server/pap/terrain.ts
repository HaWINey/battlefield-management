"use server";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.5, T2.6, T2.14) — actions de l'appli vendeur (préfixe « pap.terrain. »,
 * rôles VENDEUR_PAP + gestion). Le vendeur n'agit que sur les portes de SES territoires et sur SES leads ; la fonction
 * porte_a_porte est vérifiée par action() (préfixe « pap »).
 * Retours : { ok: false, error } en cas de refus ; sinon { ok: true, … } (champs ci-dessous, contrat D → E).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ROLES_TERRAIN_PAP, estGestionnairePap } from "@/lib/pap/acces";
import { creerLeadPorte, type EntreeLeadPorte } from "@/lib/pap/lead";
import { creneauxRdv, reserverRdv, type CreneauPap, type EntreeRdv } from "@/lib/pap/rdv";
import { commencerQuart, resumeQuart, terminerQuart, type ResumeQuart } from "@/lib/pap/quart";
import { vendeurVoit } from "@/lib/pap/portes";
import { journaliserAccesPap } from "@/lib/pap/journal-acces";
import { distanceM } from "@/lib/pap/position";
import type { Correspondance } from "@/lib/pap/lead";

async function porteVisible(orgId: string, user: { id: string; role: Parameters<typeof estGestionnairePap>[0]["role"] }, porteId: string): Promise<boolean> {
  const p = await prismaPourOrg(prisma, orgId).porte.findFirst({ where: { id: porteId }, select: { lat: true, lng: true } });
  if (!p) return false;
  return estGestionnairePap(user) || vendeurVoit(orgId, user.id, p.lat, p.lng);
}

async function leadDuVendeur(orgId: string, user: { id: string; role: Parameters<typeof estGestionnairePap>[0]["role"] }, leadId: string) {
  const l = await prismaPourOrg(prisma, orgId).lead.findFirst({ where: { id: leadId }, select: { id: true, vendeurPapId: true, address: true, city: true } });
  if (!l) return null;
  return estGestionnairePap(user) || l.vendeurPapId === user.id ? l : null;
}

/** Fiche lead rapide (T2.5) → { ok, id: leadId, nouveau, doublon, avertissement? }. */
export const creerLeadPorteAction = action({ nom: "pap.terrain.creerLead", roles: ROLES_TERRAIN_PAP }, () => async (user, e: EntreeLeadPorte) => {
  const orgId = await getOrgId();
  if (!e?.porteId || !(await porteVisible(orgId, user, e.porteId))) return { ok: false, error: "Porte hors de vos territoires." };
  const r = await creerLeadPorte(orgId, user, e);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, id: r.leadId, nouveau: r.nouveau, doublon: r.doublon as { type: "LEAD" | "CLIENT"; id: string; par: Correspondance; titre: string } | null, avertissement: r.avertissement ?? null };
});

/** Créneaux d'estimation (T2.6) pour un de SES leads → { ok, creneaux: CreneauPap[] }. */
export const creneauxRdvAction = action({ nom: "pap.terrain.creneaux", roles: ROLES_TERRAIN_PAP }, () => async (user, leadId: string, opts: { nombre?: number; aPartirDe?: string | null } = {}) => {
  const orgId = await getOrgId();
  const l = await leadDuVendeur(orgId, user, leadId);
  if (!l) return { ok: false, error: "Lead introuvable." };
  const r = await creneauxRdv(orgId, { leadId: l.id, adresse: [l.address, l.city].filter(Boolean).join(", ") || null, nombre: opts.nombre, aPartirDe: opts.aPartirDe });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, creneaux: r.creneaux as CreneauPap[] };
});

/** Réserve le RDV (T2.6) → { ok, id: appointmentId, debut, texto: "envoye" | "reporte" | "aucun" }. */
export const reserverRdvAction = action({ nom: "pap.terrain.reserverRdv", roles: ROLES_TERRAIN_PAP }, () => async (user, e: EntreeRdv) => {
  const orgId = await getOrgId();
  if (!e?.leadId || !(await leadDuVendeur(orgId, user, e.leadId))) return { ok: false, error: "Lead introuvable." };
  if (e.porteId && !(await porteVisible(orgId, user, e.porteId))) return { ok: false, error: "Porte hors de vos territoires." };
  const r = await reserverRdv(orgId, user, e);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/planification");
  return { ok: true, id: r.appointmentId, debut: r.debut, texto: r.texto };
});

/** Commencer mon quart (T2.14) → { ok, id: quartId, timeClockEntryId, debut, deja }. */
export const commencerQuartAction = action({ nom: "pap.terrain.commencerQuart", roles: ROLES_TERRAIN_PAP }, () => async (user, opts: { territoireId?: string | null; lat?: number | null; lng?: number | null } = {}) => {
  const orgId = await getOrgId();
  if (opts.territoireId && !estGestionnairePap(user)) {
    const a = await prismaPourOrg(prisma, orgId).territoireAssignation.findFirst({ where: { territoireId: opts.territoireId, vendeurId: user.id }, select: { id: true } });
    if (!a) return { ok: false, error: "Ce territoire ne vous est pas assigné." };
  }
  const r = await commencerQuart(orgId, user, opts);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, id: r.quartId, timeClockEntryId: r.timeClockEntryId, debut: r.debut, deja: r.deja };
});

/** Terminer mon quart (T2.14) → { ok, resume: ResumeQuart }. */
export const terminerQuartAction = action({ nom: "pap.terrain.terminerQuart", roles: ROLES_TERRAIN_PAP }, () => async (user, opts: { lat?: number | null; lng?: number | null } = {}) => {
  const r = await terminerQuart(await getOrgId(), user, opts);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, resume: r.resume as ResumeQuart };
});

/** Résumé d'un de SES quarts → { ok, resume }. */
export const resumeQuartAction = action({ nom: "pap.terrain.resumeQuart", roles: ROLES_TERRAIN_PAP }, () => async (user, quartId: string) => {
  const orgId = await getOrgId();
  const q = await prismaPourOrg(prisma, orgId).quartPap.findFirst({ where: { id: quartId }, select: { vendeurId: true } });
  if (!q || (!estGestionnairePap(user) && q.vendeurId !== user.id)) return { ok: false, error: "Quart introuvable." };
  const resume = await resumeQuart(orgId, quartId);
  return resume ? { ok: true, resume } : { ok: false, error: "Quart introuvable." };
});

/** Consultation d'un de SES leads depuis l'appli (journal d'accès) → { ok, lead } — sans aucun montant. */
export const ficheLeadAction = action({ nom: "pap.terrain.ficheLead", roles: ROLES_TERRAIN_PAP }, () => async (user, leadId: string) => {
  const orgId = await getOrgId();
  if (!(await leadDuVendeur(orgId, user, leadId))) return { ok: false, error: "Lead introuvable." };
  const l = await prismaPourOrg(prisma, orgId).lead.findFirst({
    where: { id: leadId },
    select: { id: true, title: true, stage: true, phone: true, address: true, city: true, rdvAt: true, createdAt: true, categorieTravaux: { select: { code: true, libelle: true, couleur: true, icone: true } }, appointments: { select: { dateHeure: true, statut: true }, orderBy: { dateHeure: "desc" }, take: 3 } },
  });
  if (!l) return { ok: false, error: "Lead introuvable." };
  await journaliserAccesPap(user, "fiche_lead", leadId, "appli terrain");
  return {
    ok: true,
    lead: { id: l.id, titre: l.title, etape: l.stage, telephone: l.phone, adresse: [l.address, l.city].filter(Boolean).join(", "), rdvAt: l.rdvAt?.toISOString() ?? null, creeLe: l.createdAt.toISOString(), categorie: l.categorieTravaux, rdv: l.appointments.map((a) => ({ debut: a.dateHeure.toISOString(), statut: a.statut })) },
  };
});

/** (pas exporté : fichier « use server ») Écart maximal d'une correction de position (une épingle mal placée sur la rue, pas une autre maison du quartier). */
const DEPLACEMENT_MAX_M = 150;

/**
 * Corrige la position d'une porte mal placée (T2.4) : seulement dans SES territoires (vendeur), au plus 150 m de la
 * position actuelle ; la porte est marquée positionCorrigee (gardée aux imports suivants du RQA) → { ok, distanceM }.
 */
export const deplacerPorteAction = action({ nom: "pap.terrain.deplacerPorte", roles: ROLES_TERRAIN_PAP }, () => async (user, porteId: string, lat: number, lng: number) => {
  const orgId = await getOrgId();
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { ok: false, error: "Position invalide." };
  const db = prismaPourOrg(prisma, orgId);
  const p = await db.porte.findFirst({ where: { id: porteId }, select: { id: true, lat: true, lng: true } });
  if (!p || !(await porteVisible(orgId, user, p.id))) return { ok: false, error: "Porte hors de vos territoires." };
  if (!estGestionnairePap(user) && !(await vendeurVoit(orgId, user.id, lat, lng))) return { ok: false, error: "La nouvelle position est hors de vos territoires." };
  const d = Math.round(distanceM(p, { lat, lng }));
  if (d > DEPLACEMENT_MAX_M) return { ok: false, error: `Déplacement trop grand (${d} m, maximum ${DEPLACEMENT_MAX_M} m) : ajoutez plutôt une nouvelle porte.` };
  await db.porte.updateMany({ where: { id: p.id }, data: { lat, lng, positionCorrigee: true } });
  return { ok: true, distanceM: d };
});
