"use server";

/**
 * Carnet d'entretien d'un véhicule (module Camions et santé-sécurité, étape a, 2026-12-11).
 * - L'employé (FIELD) inscrit un entretien depuis son téléphone et modifie les siens ; le bureau modifie tout.
 * - Le coût et le lien vers une dépense / facture fournisseur : rôles des finances seulement (voitCouts), vérifié ICI.
 * - Supprimer : responsables seulement.
 * - Chaque entrée monte l'odomètre du véhicule s'il est plus élevé.
 */
import { revalidatePath } from "next/cache";
import type { VehicleMaintenanceType, Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { estResponsableFlotte, voitCouts } from "@/lib/flotte/acces";

const TYPES: VehicleMaintenanceType[] = ["HUILE", "PNEUS", "ANTIROUILLE", "FREINS", "TRANSMISSION", "LIQUIDES", "REPARATION", "AUTRE"];

export interface EntretienPayload {
  vehicleId: string;
  /** AAAA-MM-JJ (jour de Québec). */
  date: string;
  type: VehicleMaintenanceType;
  odometre?: number | null;
  /** Heures au compteur au moment de l'entretien (machines, L9-04) ; absent = inchangé. */
  heuresMoteur?: number | null;
  description?: string | null;
  garageNom?: string | null;
  vendorId?: string | null;
  /** Finances seulement : ignoré pour les autres rôles. */
  cout?: number | null;
  /** Bureau (finances) seulement : dépense ou facture fournisseur liée. */
  expenseId?: string | null;
  billId?: string | null;
  /** Ids de Document (photo de la facture…). */
  documentIds?: string[];
  prochainKm?: number | null;
  /** AAAA-MM-JJ. */
  prochaineDate?: string | null;
}

interface Resultat {
  ok: boolean;
  error?: string;
  id?: string;
}

const txt = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
const ent = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
const jour = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00.000Z`) : null);

function rafraichir(vehicleId: string) {
  revalidatePath("/m/camion");
  revalidatePath("/equipe/vehicules");
  revalidatePath(`/equipe/vehicules/${vehicleId}`);
  revalidatePath(`/comptabilite/vehicules/${vehicleId}`);
}

/** Valide et convertit les champs communs ; `null` dans data.cout etc. seulement si le rôle y a droit. */
async function preparer(
  db: Awaited<ReturnType<typeof prismaOrg>>["db"],
  role: Parameters<typeof voitCouts>[0],
  p: Omit<EntretienPayload, "vehicleId">,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  if (!TYPES.includes(p.type)) return { ok: false, error: "Type d'entretien inconnu." };
  const date = jour(p.date);
  if (!date) return { ok: false, error: "Date invalide (AAAA-MM-JJ)." };
  const odometre = ent(p.odometre);
  if (odometre != null && odometre < 0) return { ok: false, error: "Odomètre invalide." };
  const heures = p.heuresMoteur == null ? null : Math.round(p.heuresMoteur * 10) / 10;
  if (heures != null && (!Number.isFinite(heures) || heures < 0)) return { ok: false, error: "Heures au compteur invalides." };
  const data: Record<string, unknown> = {
    date,
    type: p.type,
    odometre,
    description: txt(p.description),
    garageNom: txt(p.garageNom),
    prochainKm: ent(p.prochainKm),
    prochaineDate: jour(p.prochaineDate),
  };
  if (p.heuresMoteur !== undefined) data.heuresMoteur = heures;
  if (p.vendorId !== undefined) {
    // Audit 2e organisation (E1) : le fournisseur (garage) reçu doit exister dans l'organisation.
    const id = txt(p.vendorId);
    if (id && !(await db.vendor.findUnique({ where: { id }, select: { id: true } }))) return { ok: false, error: "Fournisseur introuvable." };
    data.vendorId = id;
  }
  if (p.documentIds !== undefined) {
    const ids = [...new Set((p.documentIds ?? []).filter((x) => typeof x === "string" && x))];
    const trouves = ids.length ? await db.document.findMany({ where: { id: { in: ids } }, select: { id: true } }) : [];
    if (trouves.length !== ids.length) return { ok: false, error: "Une pièce jointe est introuvable." };
    data.documentIds = ids;
  }
  if (voitCouts(role)) {
    if (p.cout !== undefined) {
      if (p.cout != null && (!Number.isFinite(p.cout) || p.cout < 0)) return { ok: false, error: "Coût invalide." };
      data.cout = p.cout == null ? null : Math.round(p.cout * 100) / 100;
    }
    if (p.expenseId !== undefined) {
      const id = txt(p.expenseId);
      if (id && !(await db.expense.findUnique({ where: { id }, select: { id: true } }))) return { ok: false, error: "Dépense introuvable." };
      data.expenseId = id;
    }
    if (p.billId !== undefined) {
      const id = txt(p.billId);
      if (id && !(await db.bill.findUnique({ where: { id }, select: { id: true } }))) return { ok: false, error: "Facture fournisseur introuvable." };
      data.billId = id;
    }
  }
  return { ok: true, data };
}

/**
 * Machines (L9-04) : les heures inscrites à l'entretien deviennent un relevé (source ENTRETIEN) et montent le compteur
 * du véhicule si elles sont plus élevées (jamais de recul par ce chemin).
 */
async function monterHeures(
  db: Awaited<ReturnType<typeof prismaOrg>>["db"],
  orgId: string,
  vehicleId: string,
  heures: unknown,
  date: unknown,
  auteurId: string,
) {
  if (typeof heures !== "number" || !(date instanceof Date)) return;
  await db.releveCompteur.create({ data: { organizationId: orgId, vehicleId, date, heures, source: "ENTRETIEN", auteurId } });
  await db.vehicle.updateMany({
    where: { id: vehicleId, OR: [{ heuresMoteur: null }, { heuresMoteur: { lt: heures } }] },
    data: { heuresMoteur: heures, heuresMoteurLe: date },
  });
}

/** Monte l'odomètre du véhicule si le relevé est plus élevé. */
async function monterOdometre(db: Awaited<ReturnType<typeof prismaOrg>>["db"], vehicleId: string, odometre: unknown) {
  if (typeof odometre !== "number") return;
  await db.vehicle.updateMany({ where: { id: vehicleId, OR: [{ odometre: null }, { odometre: { lt: odometre } }] }, data: { odometre } });
}

export const ajouterEntretien = action({ nom: "flotte.entretien.ajouter", roles: ["ADMIN", "OFFICE", "FIELD"] }, () => async (user, p: EntretienPayload): Promise<Resultat> => {
  const { db, orgId } = await prismaOrg();
  const v = await db.vehicle.findUnique({ where: { id: String(p?.vehicleId ?? "") }, select: { id: true, nom: true } });
  if (!v) return { ok: false, error: "Véhicule introuvable." };
  const prep = await preparer(db, user.role, p);
  if (!prep.ok) return { ok: false, error: prep.error };
  const e = await db.vehicleMaintenance.create({
    data: { ...prep.data, organizationId: orgId, vehicleId: v.id, creeParId: user.id } as Prisma.VehicleMaintenanceUncheckedCreateInput,
  });
  await monterOdometre(db, v.id, prep.data.odometre);
  await monterHeures(db, orgId, v.id, prep.data.heuresMoteur, prep.data.date, user.id);
  await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "CREATE", user, summary: `Entretien (${p.type}) inscrit au carnet de « ${v.nom} »` });
  rafraichir(v.id);
  return { ok: true, id: e.id };
});

export const modifierEntretien = action({ nom: "flotte.entretien.modifier", roles: ["ADMIN", "OFFICE", "FIELD"] }, () => async (user, id: string, p: Omit<EntretienPayload, "vehicleId">): Promise<Resultat> => {
  const { db, orgId } = await prismaOrg();
  const e = await db.vehicleMaintenance.findUnique({ where: { id: String(id) }, select: { id: true, vehicleId: true, creeParId: true, heuresMoteur: true, vehicle: { select: { nom: true } } } });
  if (!e) return { ok: false, error: "Entrée introuvable." };
  if (!estResponsableFlotte(user.role) && e.creeParId !== user.id) return { ok: false, error: "Tu peux modifier seulement les entretiens que tu as inscrits." };
  const prep = await preparer(db, user.role, p);
  if (!prep.ok) return { ok: false, error: prep.error };
  await db.vehicleMaintenance.update({ where: { id: e.id }, data: prep.data as Prisma.VehicleMaintenanceUncheckedUpdateInput });
  await monterOdometre(db, e.vehicleId, prep.data.odometre);
  if (typeof prep.data.heuresMoteur === "number" && (e.heuresMoteur == null || Number(e.heuresMoteur) !== prep.data.heuresMoteur)) {
    await monterHeures(db, orgId, e.vehicleId, prep.data.heuresMoteur, prep.data.date, user.id);
  }
  await recordAudit({ entityType: "VEHICULE", entityId: e.vehicleId, action: "UPDATE", user, summary: `Entretien (${p.type}) modifié au carnet de « ${e.vehicle.nom} »` });
  rafraichir(e.vehicleId);
  return { ok: true, id: e.id };
});

export const supprimerEntretien = action({ nom: "flotte.entretien.supprimer", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<Resultat> => {
  const { db } = await prismaOrg();
  const e = await db.vehicleMaintenance.findUnique({ where: { id: String(id) }, select: { id: true, type: true, vehicleId: true, vehicle: { select: { nom: true } } } });
  if (!e) return { ok: false, error: "Entrée introuvable." };
  await db.vehicleMaintenance.delete({ where: { id: e.id } });
  await recordAudit({ entityType: "VEHICULE", entityId: e.vehicleId, action: "DELETE", user, summary: `Entretien (${e.type}) retiré du carnet de « ${e.vehicle.nom} »` });
  rafraichir(e.vehicleId);
  return { ok: true };
});
