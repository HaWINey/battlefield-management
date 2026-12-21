"use server";

/**
 * Machines de la flotte (L9-04, 2026-12-22) : relevés du compteur d'heures (et km) et réglage machine
 * (type d'équipement de l'estimateur, entretien aux N heures).
 * - Relevé : tout employé du module ; un relevé qui recule est refusé, sauf ADMIN avec motif (lib/flotte/releve-compteur.ts).
 * - Le relevé le plus récent met à jour `Vehicle.heuresMoteur` / `heuresMoteurLe` (et l'odomètre s'il monte).
 * - `idClient` : un relevé déjà reçu avec le même idClient (file hors ligne) n'est jamais inscrit deux fois.
 */
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { existeDansOrg } from "@/lib/organisation/exiger";
import { recordAudit } from "@/lib/audit";
import { CLE_INTERVALLE_HEURES, SOURCES_RELEVE, verifierReleve, type SourceReleve } from "@/lib/flotte/releve-compteur";
import { formatHeures } from "@/lib/flotte/entretien-du";

interface Resultat {
  ok: boolean;
  error?: string;
  id?: string;
}

export interface RelevePayload {
  vehicleId: string;
  heures?: number | null;
  km?: number | null;
  /** ISO (date et heure) ou AAAA-MM-JJ ; défaut : maintenant. */
  date?: string | null;
  source?: SourceReleve;
  projectId?: string | null;
  idClient?: string | null;
  /** Obligatoire (ADMIN) pour corriger un compteur qui recule. */
  motif?: string | null;
  /** Plein (source PLEIN, L9-05) : litres mis (0 à 2 000). */
  litres?: number | null;
}

function rafraichir(vehicleId: string) {
  revalidatePath("/equipe/vehicules");
  revalidatePath(`/equipe/vehicules/${vehicleId}`);
  revalidatePath("/m/camion");
}

function dateDe(v: string | null | undefined, maintenant: Date): Date {
  if (!v) return maintenant;
  // Jour seul : midi UTC (jour de Québec conservé), comme le carnet d'entretien.
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00.000Z`);
  return new Date(v);
}

export const ajouterReleveCompteur = action({ nom: "flotte.compteur.ajouter", roles: ["ADMIN", "OFFICE", "FIELD"] }, () => async (user, p: RelevePayload): Promise<Resultat> => {
  const { db, orgId } = await prismaOrg();
  const v = await db.vehicle.findUnique({
    where: { id: String(p?.vehicleId ?? "") },
    select: { id: true, nom: true, heuresMoteur: true, heuresMoteurLe: true, odometre: true },
  });
  if (!v) return { ok: false, error: "Véhicule introuvable." };
  const idClient = p.idClient?.trim() || null;
  if (idClient) {
    const deja = await db.releveCompteur.findFirst({ where: { vehicleId: v.id, idClient }, select: { id: true } });
    if (deja) return { ok: true, id: deja.id };
  }
  const projectId = p.projectId?.trim() || null;
  if (!(await existeDansOrg(db, "project", projectId))) return { ok: false, error: "Projet introuvable." };
  const source: SourceReleve = SOURCES_RELEVE.includes(p.source as SourceReleve) ? (p.source as SourceReleve) : "MANUEL";
  const litres = p.litres == null || String(p.litres) === "" ? null : Math.round(Number(p.litres) * 10) / 10;
  if (litres != null && (!Number.isFinite(litres) || litres <= 0 || litres > 2000)) return { ok: false, error: "Litres invalides." };
  const date = dateDe(p.date, new Date());
  const admin = user.role === "SUPERADMIN" || user.role === "ADMIN";
  const verdict = verifierReleve(
    { heures: v.heuresMoteur == null ? null : Number(v.heuresMoteur), heuresLe: v.heuresMoteurLe, km: v.odometre },
    { date, heures: p.heures, km: p.km },
    { admin, motif: p.motif },
  );
  if (!verdict.ok) return { ok: false, error: verdict.error };

  const r = await db.releveCompteur.create({
    data: {
      organizationId: orgId,
      vehicleId: v.id,
      date,
      heures: verdict.heures,
      km: verdict.km,
      source,
      auteurId: user.id,
      projectId,
      idClient,
      litres,
      note: verdict.correction ? `Correction : ${p.motif?.trim()}` : null,
    },
  });
  const maj: Prisma.VehicleUncheckedUpdateInput = {};
  if (verdict.majHeures) {
    maj.heuresMoteur = verdict.heures;
    maj.heuresMoteurLe = date;
  }
  if (verdict.majKm) maj.odometre = verdict.km;
  if (Object.keys(maj).length > 0) await db.vehicle.update({ where: { id: v.id }, data: maj });
  if (verdict.correction) {
    await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "UPDATE", user, summary: `Compteur de « ${v.nom} » corrigé (${p.motif?.trim()})` });
  }
  rafraichir(v.id);
  return { ok: true, id: r.id };
});

export interface ReglageMachinePayload {
  vehicleId: string;
  /** Type d'équipement de l'estimateur (pelle, mini-chargeuse…) ; null = aucun ; absent = inchangé. */
  equipmentTypeId?: string | null;
  /** Entretien aux N heures moteur ; null ou 0 = retiré ; absent = inchangé. */
  intervalleHeures?: number | null;
  /** Libellé de l'entretien (défaut « Entretien aux N h »). */
  libelle?: string | null;
}

export const reglerMachine = action({ nom: "flotte.machine.regler", roles: ["ADMIN", "OFFICE"] }, () => async (user, p: ReglageMachinePayload): Promise<Resultat> => {
  const { db } = await prismaOrg();
  const v = await db.vehicle.findUnique({ where: { id: String(p?.vehicleId ?? "") }, select: { id: true, nom: true, intervallesEntretien: true } });
  if (!v) return { ok: false, error: "Véhicule introuvable." };
  const data: Prisma.VehicleUncheckedUpdateInput = {};
  if (p.equipmentTypeId !== undefined) {
    const id = p.equipmentTypeId?.trim() || null;
    if (!(await existeDansOrg(db, "equipmentType", id))) return { ok: false, error: "Type d'équipement introuvable." };
    data.equipmentTypeId = id;
  }
  if (p.intervalleHeures !== undefined) {
    const h = p.intervalleHeures;
    if (h != null && (!Number.isFinite(h) || h < 0 || h > 10_000)) return { ok: false, error: "Intervalle en heures invalide." };
    const surcharge: Record<string, unknown> =
      v.intervallesEntretien && typeof v.intervallesEntretien === "object" && !Array.isArray(v.intervallesEntretien)
        ? { ...(v.intervallesEntretien as Record<string, unknown>) }
        : {};
    if (h == null || h === 0) delete surcharge[CLE_INTERVALLE_HEURES];
    else surcharge[CLE_INTERVALLE_HEURES] = { libelle: p.libelle?.trim() || `Entretien aux ${formatHeures(h)}`, type: "HUILE", heures: h };
    data.intervallesEntretien = surcharge as Prisma.InputJsonValue;
  }
  if (Object.keys(data).length === 0) return { ok: true, id: v.id };
  await db.vehicle.update({ where: { id: v.id }, data });
  await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "UPDATE", user, summary: `Réglage machine de « ${v.nom} » modifié` });
  rafraichir(v.id);
  return { ok: true, id: v.id };
});
