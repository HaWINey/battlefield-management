"use server";

import { action } from "@/server/action";
import { verifierLimite, limiteAtteinte } from "@/lib/rate-limit";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { workedHours, isWithinGeofence } from "@/lib/timeclock";
import type { Prisma } from "@prisma/client";
import { formatDateTime } from "@/lib/utils";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";
import { PostingError } from "@/lib/accounting/posting";
import { postLaborTx } from "@/lib/accounting/documents";
import { annulerMainOeuvreTx } from "@/lib/accounting/main-oeuvre-annulation";

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

interface PunchPayload {
  projectId?: string | null;
  taskId?: string | null;
  lat?: number | null;
  lng?: number | null;
  photo?: string | null;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

async function employeeForUser(user: { id: string; name?: string | null; email?: string | null }) {
  const { db, orgId } = await prismaOrg();
  let res = await db.resource.findFirst({
    where: { userId: user.id, type: "EMPLOYE" },
  });
  if (!res) {
    res = await db.resource.create({
      data: { organizationId: orgId, nom: user.name ?? user.email ?? "Employé", type: "EMPLOYE", userId: user.id },
    });
  }
  return res;
}

async function geofenceFlag(projectId: string | null | undefined, lat?: number | null, lng?: number | null) {
  if (!projectId || lat == null || lng == null) return null;
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId } });
  return isWithinGeofence(lat, lng, p?.lat, p?.lng, p?.geofenceRayonM);
}

/**
 * Pointage oublié (Q-2 : détecter et signaler SEULEMENT) : une entrée ouverte depuis plus de 16 h n'est jamais fermée
 * d'office à « maintenant » (ça donnait un quart de ~24 h au grand livre) ; le poinçon est refusé avec un message clair
 * et le bureau corrige l'entrée (Pointage → Gestion, ou timeclock.updateEntry). Même seuil que pointage.ouvertsOublies.
 */
const QUART_OUBLIE_MS = 16 * 3_600_000; // assez long pour un vrai quart de nuit ou une grosse journée

function messageOubli(clockIn: Date): string | null {
  if (Date.now() - clockIn.getTime() <= QUART_OUBLIE_MS) return null;
  return `Pointage oublié : tu es pointé depuis le ${formatDateTime(clockIn)}. Le bureau doit d'abord inscrire ton heure de fin (Pointage → Gestion).`;
}

/** L2B-32 : une seule entrée ouverte par employé — verrou par employé AVANT la lecture (deux poinçons simultanés). */
function verrouEmploye(tx: Prisma.TransactionClient, resourceId: string) {
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pointage:${resourceId}`}))`;
}

/** Erreur comptable (période fermée, coût nul…) → message ; le reste remonte à action(). */
function enMessage(e: unknown): ActionResult {
  if (e instanceof PostingError) return { ok: false, error: e.message };
  throw e;
}

// ── Poinçon mobile (utilisateur courant = employé lié) ───────────────────────

export const clockIn = action({ nom: "timeclock.clockIn", roles: "connecte" }, () => async (user, payload: PunchPayload): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const emp = await employeeForUser(user);
  const within = await geofenceFlag(payload.projectId, payload.lat, payload.lng);
  const res = await db.$transaction(async (tx): Promise<ActionResult> => {
    await verrouEmploye(tx, emp.id);
    const active = await tx.timeClockEntry.findFirst({
      where: { resourceId: emp.id, clockOut: null },
    });
    if (active) return { ok: false, error: messageOubli(active.clockIn) ?? "Vous êtes déjà poinçonné." };
    const entry = await tx.timeClockEntry.create({
      data: {
        organizationId: orgId,
        resourceId: emp.id,
        clockIn: new Date(),
        projectId: payload.projectId || null,
        taskId: payload.taskId || null,
        method: "MOBILE",
        clockInLat: payload.lat ?? null,
        clockInLng: payload.lng ?? null,
        clockInPhoto: payload.photo || null,
        withinGeofence: within,
      },
    });
    return { ok: true, id: entry.id };
  });
  if (res.ok) revalidatePath("/pointage");
  return res;
});

export const clockOut = action({ nom: "timeclock.clockOut", roles: "connecte" }, () => async (user, payload: PunchPayload): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const emp = await employeeForUser(user);
  const active = await db.timeClockEntry.findFirst({
    where: { resourceId: emp.id, clockOut: null },
  });
  if (!active) return { ok: false, error: "Aucun poinçon actif." };
  const oubli = messageOubli(active.clockIn);
  if (oubli) return { ok: false, error: oubli };

  const now = new Date();
  await db.timeClockBreak.updateMany({
    where: { entryId: active.id, fin: null },
    data: { fin: now },
  });
  const breaks = await db.timeClockBreak.findMany({ where: { entryId: active.id } });
  await db.timeClockEntry.update({
    where: { id: active.id },
    data: {
      clockOut: now,
      clockOutLat: payload.lat ?? null,
      clockOutLng: payload.lng ?? null,
      clockOutPhoto: payload.photo || null,
      heuresTravaillees: workedHours(active.clockIn, now, breaks),
    },
  });
  revalidatePath("/pointage");
  return { ok: true };
});

export const startBreak = action({ nom: "timeclock.startBreak", roles: "connecte" }, () => async (user): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const emp = await employeeForUser(user);
  const active = await db.timeClockEntry.findFirst({
    where: { resourceId: emp.id, clockOut: null },
    include: { breaks: { where: { fin: null } } },
  });
  if (!active) return { ok: false, error: "Aucun poinçon actif." };
  if (active.breaks.length > 0) return { ok: false, error: "Pause déjà en cours." };
  await db.timeClockBreak.create({ data: { organizationId: orgId, entryId: active.id, debut: new Date() } });
  revalidatePath("/pointage");
  return { ok: true };
});

export const endBreak = action({ nom: "timeclock.endBreak", roles: "connecte" }, () => async (user): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const emp = await employeeForUser(user);
  const active = await db.timeClockEntry.findFirst({
    where: { resourceId: emp.id, clockOut: null },
  });
  if (!active) return { ok: false, error: "Aucun poinçon actif." };
  await db.timeClockBreak.updateMany({
    where: { entryId: active.id, fin: null },
    data: { fin: new Date() },
  });
  revalidatePath("/pointage");
  return { ok: true };
});

// ── Kiosque (NIP) ────────────────────────────────────────────────────────────

export const kioskPunch = action({ nom: "timeclock.kioskPunch", roles: ["ADMIN", "OFFICE"] }, () => async (_user, payload: { resourceId: string; pin: string } & PunchPayload): Promise<{ ok: boolean; error?: string; action?: "in" | "out"; name?: string }> => {
  const { db, orgId } = await prismaOrg(); // la tablette est ouverte par un gestionnaire connecté (page /kiosque : ADMIN, OFFICE ; un compte TERRAIN ne pointe pas pour un autre)
  const emp = await db.resource.findUnique({ where: { id: payload.resourceId } });
  if (!emp || emp.type !== "EMPLOYE" || !emp.actif) {
    return { ok: false, error: "Employé invalide" };
  }
  // NIP à 4 chiffres : 5 essais ratés / 15 min par employé, puis blocage (audit sécurité 2026-11-15).
  const cle = `kiosque:nip:${emp.id}`;
  if (limiteAtteinte(cle, 5, 15 * 60_000)) {
    return { ok: false, error: "Trop d'essais : réessayez dans 15 minutes." };
  }
  if (!emp.pinHash || !(await bcrypt.compare(payload.pin, emp.pinHash))) {
    verifierLimite(cle, 5, 15 * 60_000);
    return { ok: false, error: "NIP incorrect" };
  }

  const within = await geofenceFlag(payload.projectId, payload.lat, payload.lng);
  // L2B-32 : lecture de l'entrée ouverte et bascule sous le verrou de l'employé (deux NIP simultanés = une seule entrée).
  const res = await db.$transaction(async (tx): Promise<{ ok: boolean; error?: string; action?: "in" | "out"; name?: string }> => {
    await verrouEmploye(tx, emp.id);
    const active = await tx.timeClockEntry.findFirst({
      where: { resourceId: emp.id, clockOut: null },
    });
    const now = new Date();

    if (active) {
      const oubli = messageOubli(active.clockIn);
      if (oubli) return { ok: false, error: oubli, name: emp.nom };
      await tx.timeClockBreak.updateMany({
        where: { entryId: active.id, fin: null },
        data: { fin: now },
      });
      const breaks = await tx.timeClockBreak.findMany({ where: { entryId: active.id } });
      await tx.timeClockEntry.update({
        where: { id: active.id },
        data: {
          clockOut: now,
          clockOutLat: payload.lat ?? null,
          clockOutLng: payload.lng ?? null,
          clockOutPhoto: payload.photo || null,
          heuresTravaillees: workedHours(active.clockIn, now, breaks),
        },
      });
      return { ok: true, action: "out", name: emp.nom };
    }

    await tx.timeClockEntry.create({
      data: {
        organizationId: orgId,
        resourceId: emp.id,
        clockIn: now,
        projectId: payload.projectId || null,
        taskId: payload.taskId || null,
        method: "KIOSK",
        clockInLat: payload.lat ?? null,
        clockInLng: payload.lng ?? null,
        clockInPhoto: payload.photo || null,
        withinGeofence: within,
      },
    });
    return { ok: true, action: "in", name: emp.nom };
  });
  if (res.ok) revalidatePath("/kiosque");
  return res;
});

// ── Gestion (OFFICE/ADMIN) : correction, approbation ─────────────────────────

interface EntryEditPayload {
  clockIn: string;
  clockOut: string;
  projectId?: string | null;
  taskId?: string | null;
  note?: string | null;
}

export const createEntry = action({ nom: "timeclock.createEntry", roles: ["ADMIN", "OFFICE"] }, () => async (user, payload: EntryEditPayload & { resourceId: string }): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const ci = new Date(payload.clockIn);
  const co = new Date(payload.clockOut);
  if (Number.isNaN(ci.getTime()) || Number.isNaN(co.getTime()) || co <= ci) {
    return { ok: false, error: "Heures invalides (la sortie doit suivre l'entrée)." };
  }
  const entry = await db.timeClockEntry.create({
    data: {
      organizationId: orgId,
      resourceId: payload.resourceId,
      clockIn: ci,
      clockOut: co,
      projectId: payload.projectId || null,
      taskId: payload.taskId || null,
      note: payload.note || null,
      heuresTravaillees: workedHours(ci, co, []),
      approved: true,
      method: "MANUAL",
    },
  });
  await recordAudit({
    entityType: "TIME_CLOCK",
    entityId: entry.id,
    action: "CREATE",
    user,
    summary: `Entrée manuelle créée (${workedHours(ci, co, [])} h)`,
  });
  revalidatePath("/pointage/gestion");
  revalidatePath("/equipe");
  return { ok: true, id: entry.id };
});

export const updateEntry = action({ nom: "timeclock.updateEntry", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, payload: EntryEditPayload): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const ci = new Date(payload.clockIn);
  const co = new Date(payload.clockOut);
  if (Number.isNaN(ci.getTime()) || Number.isNaN(co.getTime()) || co <= ci) {
    return { ok: false, error: "Heures invalides (la sortie doit suivre l'entrée)." };
  }
  const breaks = await db.timeClockBreak.findMany({ where: { entryId: id } });
  const heures = workedHours(ci, co, breaks);
  // L2B-17 : heures, projet ou jour changés sur un pointage déjà au grand livre → contrepassation de l'écriture de
  // main-d'œuvre puis nouvelle écriture (postLaborTx, même calcul qu'avant : Q-1 non tranchée), tout ou rien.
  let recomptabilise = false;
  try {
    recomptabilise = await db.$transaction(async (tx) => {
      const avant = await tx.timeClockEntry.findUniqueOrThrow({ where: { id }, select: { clockIn: true, projectId: true, heuresTravaillees: true, approved: true } });
      await tx.timeClockEntry.update({
        where: { id },
        data: {
          clockIn: ci,
          clockOut: co,
          projectId: payload.projectId || null,
          taskId: payload.taskId || null,
          note: payload.note || null,
          heuresTravaillees: heures,
        },
      });
      const change =
        Number(avant.heuresTravaillees ?? 0) !== Number(heures) ||
        (avant.projectId ?? null) !== (payload.projectId || null) ||
        aujourdhuiQuebec(avant.clockIn) !== aujourdhuiQuebec(ci);
      if (!change) return false;
      const { annulee } = await annulerMainOeuvreTx(tx, id, { createdById: user.id, organizationId: orgId, motif: "pointage corrigé" });
      if (annulee && avant.approved) await postLaborTx(tx, id, { createdById: user.id, organizationId: orgId });
      return annulee;
    });
  } catch (e) {
    return enMessage(e);
  }
  await recordAudit({
    entityType: "TIME_CLOCK",
    entityId: id,
    action: "UPDATE",
    user,
    summary: `Entrée de pointage corrigée (${heures} h)` + (recomptabilise ? " — main-d'œuvre contrepassée et recomptabilisée" : ""),
  });
  revalidatePath("/pointage/gestion");
  if (recomptabilise) revalidatePath("/comptabilite/recurrents");
  return { ok: true };
});

export const deleteEntry = action({ nom: "timeclock.deleteEntry", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  // L2B-17 : la main-d'œuvre déjà comptabilisée est contrepassée dans la même transaction que la suppression.
  let annulee = false;
  try {
    annulee = await db.$transaction(async (tx) => {
      const r = await annulerMainOeuvreTx(tx, id, { createdById: user.id, organizationId: orgId, motif: "pointage supprimé" });
      await tx.timeClockEntry.delete({ where: { id } });
      return r.annulee;
    });
  } catch (e) {
    return enMessage(e);
  }
  await recordAudit({
    entityType: "TIME_CLOCK",
    entityId: id,
    action: "DELETE",
    user,
    summary: "Entrée de pointage supprimée" + (annulee ? " — main-d'œuvre contrepassée" : ""),
  });
  revalidatePath("/pointage/gestion");
  return { ok: true };
});

export const approveEntry = action({ nom: "timeclock.approveEntry", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, approved: boolean = true): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  // L2B-17 : approbation retirée → la main-d'œuvre déjà comptabilisée est contrepassée (tout ou rien). L'approbation
  // ne comptabilise rien d'elle-même (bouton « Comptabiliser la M.O. » des Récurrents, comme avant).
  let annulee = false;
  try {
    annulee = await db.$transaction(async (tx) => {
      await tx.timeClockEntry.update({
        where: { id },
        data: {
          approved,
          approvedById: approved ? user.id : null,
          approvedAt: approved ? new Date() : null,
        },
      });
      if (approved) return false;
      return (await annulerMainOeuvreTx(tx, id, { createdById: user.id, organizationId: orgId, motif: "approbation retirée" })).annulee;
    });
  } catch (e) {
    return enMessage(e);
  }
  await recordAudit({
    entityType: "TIME_CLOCK",
    entityId: id,
    action: "UPDATE",
    user,
    summary: approved ? "Pointage approuvé" : "Approbation retirée" + (annulee ? " — main-d'œuvre contrepassée" : ""),
  });
  revalidatePath("/pointage/gestion");
  return { ok: true };
});

export const setProjectGeofence = action({ nom: "timeclock.setProjectGeofence", roles: ["ADMIN", "OFFICE"] }, () => async (user, projectId: string, lat: number | null, lng: number | null, rayonM: number | null): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await db.project.update({
    where: { id: projectId },
    data: { lat, lng, geofenceRayonM: rayonM },
  });
  await recordAudit({
    entityType: "PROJECT",
    entityId: projectId,
    action: "UPDATE",
    user,
    summary: lat != null ? `Géorepérage défini (${rayonM ?? 150} m)` : "Géorepérage retiré",
  });
  revalidatePath(`/projets/${projectId}`);
  return { ok: true };
});

// ── Employés (registre) ──────────────────────────────────────────────────────

interface EmployeePayload {
  nom: string;
  coutHoraire?: string | null;
  userId?: string | null;
  pin?: string | null;
  actif?: boolean;
  /** Cellulaire (textos du programme de chantier). Absent = inchangé ; vide = retiré. */
  telephone?: string | null;
}

export const saveEmployee = action({ nom: "timeclock.saveEmployee", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string | null, payload: EmployeePayload): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const nom = payload.nom.trim();
  if (!nom) return { ok: false, error: "Le nom est requis" };
  const cout = payload.coutHoraire ? parseFloat(payload.coutHoraire.replace(",", ".")) : null;
  const data: Record<string, unknown> = {
    nom,
    type: "EMPLOYE",
    coutHoraire: cout != null && Number.isFinite(cout) ? cout : null,
    userId: payload.userId || null,
    actif: payload.actif ?? true,
  };
  if (payload.telephone !== undefined) {
    const chiffres = (payload.telephone ?? "").replace(/\D/g, "");
    if (chiffres && chiffres.length !== 10 && !(chiffres.length === 11 && chiffres.startsWith("1"))) return { ok: false, error: "Cellulaire invalide (10 chiffres)." };
    data.telephone = chiffres ? chiffres.slice(-10) : null;
  }
  if (payload.pin && payload.pin.trim().length >= 4) {
    data.pinHash = await bcrypt.hash(payload.pin.trim(), 10);
  }
  try {
    if (id) {
      await db.resource.update({ where: { id }, data });
    } else {
      await db.resource.create({ data: { ...data, organizationId: orgId } as never });
    }
  } catch {
    return { ok: false, error: "Ce compte est déjà lié à un employé." };
  }
  revalidatePath("/admin/employes");
  return { ok: true };
});

export const deleteEmployee = action({ nom: "timeclock.deleteEmployee", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  // La suppression emporte les pointages : jamais si leur main-d'œuvre est au grand livre (écriture MAIN_OEUVRE active),
  // sinon le coût resterait comptabilisé sans pointage derrière.
  const entrees = await db.timeClockEntry.findMany({ where: { resourceId: id }, select: { id: true } });
  if (entrees.length) {
    const comptabilises = await db.journalEntry.count({
      where: { sourceType: "MAIN_OEUVRE", sourceId: { in: entrees.map((e) => e.id) }, reversalOfId: null, reversedBy: null },
    });
    if (comptabilises > 0) {
      return { ok: false, error: `Cet employé a ${comptabilises} pointage(s) dont la main-d'œuvre est comptabilisée : désactive l'employé à la place (sa fiche reste, son historique aussi).` };
    }
  }
  await db.resource.delete({ where: { id } });
  revalidatePath("/admin/employes");
  return { ok: true };
});
