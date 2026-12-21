/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.14) — quart de porte-à-porte, lié au POINTAGE (heures payées).
 * « Commencer mon quart » ouvre une entrée TimeClockEntry (même logique que timeclock.clockIn, lib/actions/timeclock.ts :
 * ressource EMPLOYE de l'utilisateur, méthode MOBILE) et le QuartPap ; la géolocalisation n'est acceptée que pendant un
 * quart ouvert (lib/pap/position → API /api/pap/positions). « Terminer » ferme les deux (heures = workedHours, pauses
 * comprises) et rend le résumé : portes, contacts, RDV.
 * Un poinçon déjà ouvert (pointage fait ailleurs) est réutilisé, jamais doublé.
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { workedHours } from "@/lib/timeclock";
import { TYPES_CONTACT } from "./statuts";

type Vendeur = { id: string; name?: string | null; email?: string | null };

async function ressourceDe(orgId: string, v: Vendeur) {
  const db = prismaPourOrg(prisma, orgId);
  const r = await db.resource.findFirst({ where: { userId: v.id, type: "EMPLOYE" } });
  if (r) return r;
  return db.resource.create({ data: { organizationId: orgId, nom: v.name ?? v.email ?? "Vendeur", type: "EMPLOYE", userId: v.id } });
}

export async function quartOuvert(orgId: string, vendeurId: string) {
  return prismaPourOrg(prisma, orgId).quartPap.findFirst({ where: { vendeurId, fin: null }, orderBy: { debut: "desc" } });
}

export type ResultatQuart = { ok: true; quartId: string; timeClockEntryId: string | null; debut: string; deja: boolean } | { ok: false; error: string };

/** Contrat D → E : commence le quart (et le pointage). Idempotent : un quart déjà ouvert est renvoyé. */
export async function commencerQuart(orgId: string, v: Vendeur, opts: { territoireId?: string | null; lat?: number | null; lng?: number | null } = {}, maintenant = new Date()): Promise<ResultatQuart> {
  const db = prismaPourOrg(prisma, orgId);
  const ouvert = await quartOuvert(orgId, v.id);
  if (ouvert) return { ok: true, quartId: ouvert.id, timeClockEntryId: ouvert.timeClockEntryId, debut: ouvert.debut.toISOString(), deja: true };
  if (opts.territoireId) {
    const t = await db.territoire.findFirst({ where: { id: opts.territoireId, actif: true }, select: { id: true } });
    if (!t) return { ok: false, error: "Territoire introuvable." };
  }
  const res = await ressourceDe(orgId, v);
  const actif = await db.timeClockEntry.findFirst({ where: { resourceId: res.id, clockOut: null } });
  const entree = actif ?? (await db.timeClockEntry.create({
    data: { organizationId: orgId, resourceId: res.id, clockIn: maintenant, method: "MOBILE", clockInLat: opts.lat ?? null, clockInLng: opts.lng ?? null, note: "Quart de porte-à-porte" },
  }));
  const q = await db.quartPap.create({ data: { organizationId: orgId, vendeurId: v.id, debut: maintenant, territoireId: opts.territoireId ?? null, timeClockEntryId: entree.id } });
  return { ok: true, quartId: q.id, timeClockEntryId: entree.id, debut: q.debut.toISOString(), deja: false };
}

export interface ResumeQuart {
  quartId: string;
  debut: string;
  fin: string | null;
  minutes: number;
  portes: number;
  contacts: number;
  rdv: number;
  leads: number;
  aDistance: number;
}

/** Résumé (pur) à partir des cognages du quart. */
export function resumer(q: { id: string; debut: Date; fin: Date | null }, cognages: { statutType: string; porteId: string; aDistance: boolean }[], leads: number, maintenant = new Date()): ResumeQuart {
  const portes = new Set(cognages.map((c) => c.porteId)).size;
  return {
    quartId: q.id,
    debut: q.debut.toISOString(),
    fin: q.fin?.toISOString() ?? null,
    minutes: Math.max(0, Math.round(((q.fin ?? maintenant).getTime() - q.debut.getTime()) / 60_000)),
    portes,
    contacts: cognages.filter((c) => (TYPES_CONTACT as readonly string[]).includes(c.statutType)).length,
    rdv: cognages.filter((c) => c.statutType === "RDV").length,
    leads,
    aDistance: cognages.filter((c) => c.aDistance).length,
  };
}

export async function resumeQuart(orgId: string, quartId: string, maintenant = new Date()): Promise<ResumeQuart | null> {
  const db = prismaPourOrg(prisma, orgId);
  const q = await db.quartPap.findFirst({ where: { id: quartId } });
  if (!q) return null;
  const cognages = await db.cognage.findMany({ where: { quartId }, select: { porteId: true, aDistance: true, statut: { select: { type: true } } } });
  const leads = await db.lead.count({ where: { vendeurPapId: q.vendeurId, source: "PORTE_A_PORTE", createdAt: { gte: q.debut, lte: q.fin ?? maintenant } } });
  return resumer(q, cognages.map((c) => ({ porteId: c.porteId, aDistance: c.aDistance, statutType: c.statut.type })), leads, maintenant);
}

/** Contrat D → E : termine le quart et ferme le pointage lié (heures travaillées, pauses ouvertes fermées). */
export async function terminerQuart(orgId: string, v: Vendeur, opts: { lat?: number | null; lng?: number | null } = {}, maintenant = new Date()): Promise<{ ok: true; resume: ResumeQuart } | { ok: false; error: string }> {
  const db = prismaPourOrg(prisma, orgId);
  const q = await quartOuvert(orgId, v.id);
  if (!q) return { ok: false, error: "Aucun quart en cours." };
  await db.quartPap.updateMany({ where: { id: q.id }, data: { fin: maintenant } });
  if (q.timeClockEntryId) {
    const e = await db.timeClockEntry.findFirst({ where: { id: q.timeClockEntryId, clockOut: null } });
    if (e) {
      await db.timeClockBreak.updateMany({ where: { entryId: e.id, fin: null }, data: { fin: maintenant } });
      const pauses = await db.timeClockBreak.findMany({ where: { entryId: e.id } });
      await db.timeClockEntry.updateMany({
        where: { id: e.id },
        data: { clockOut: maintenant, clockOutLat: opts.lat ?? null, clockOutLng: opts.lng ?? null, heuresTravaillees: workedHours(e.clockIn, maintenant, pauses) },
      });
    }
  }
  const resume = await resumeQuart(orgId, q.id, maintenant);
  return { ok: true, resume: resume! };
}

/** Positions du vendeur : enregistrées SEULEMENT pendant un quart ouvert (consentement du vendeur, plan §8). */
export async function enregistrerPositions(orgId: string, vendeurId: string, positions: { lat: number; lng: number; precisionM?: number | null; at?: string | null }[], maintenant = new Date()): Promise<{ ok: true; enregistrees: number } | { ok: false; error: string }> {
  const q = await quartOuvert(orgId, vendeurId);
  if (!q) return { ok: false, error: "Aucun quart en cours : la position n'est pas enregistrée." };
  const valides = positions
    .slice(0, 200)
    .filter((p) => typeof p.lat === "number" && typeof p.lng === "number" && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180)
    .map((p) => {
      const at = p.at ? new Date(p.at) : maintenant;
      const t = Number.isFinite(at.getTime()) ? Math.min(at.getTime(), maintenant.getTime()) : maintenant.getTime();
      return { organizationId: orgId, vendeurId, quartId: q.id, at: new Date(Math.max(t, q.debut.getTime())), lat: p.lat, lng: p.lng, precisionM: typeof p.precisionM === "number" ? p.precisionM : null };
    });
  if (!valides.length) return { ok: true, enregistrees: 0 };
  const r = await prismaPourOrg(prisma, orgId).positionVendeur.createMany({ data: valides });
  return { ok: true, enregistrees: r.count };
}
