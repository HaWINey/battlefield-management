/**
 * Lectures du module Camions et santé-sécurité (étape a) partagées par les pages (bureau, téléphone) et le MCP.
 * Toujours par prismaOrg() (entreprise courante seulement).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { lireReglagesFlotte } from "./reglages";
import { entretiensDus, intervallesDuVehicule, jourQuebecDe, type Echeance } from "./entretien-du";

const MS = 86_400_000;

export interface EcheancesVehicule {
  /** Dues maintenant. */
  dues: Echeance[];
  /** Pas encore dues, mais dans l'horizon (30 jours / 1 000 km par défaut). */
  bientot: Echeance[];
}

/** Échéances d'entretien de chaque véhicule actif (ou de ceux demandés). */
export async function echeancesFlotte(
  opts: { vehicleIds?: string[]; horizonJours?: number; horizonKm?: number; horizonHeures?: number; maintenant?: Date } = {},
): Promise<Map<string, EcheancesVehicule>> {
  const { db, orgId } = await prismaOrg();
  const reglages = await lireReglagesFlotte(orgId);
  const vehicules = await db.vehicle.findMany({
    where: opts.vehicleIds ? { id: { in: opts.vehicleIds } } : { statut: "ACTIF", actif: true },
    select: { id: true, nom: true, odometre: true, heuresMoteur: true, createdAt: true, intervallesEntretien: true },
  });
  const res = new Map<string, EcheancesVehicule>();
  if (vehicules.length === 0) return res;
  const entretiens = await db.vehicleMaintenance.findMany({
    where: { vehicleId: { in: vehicules.map((v) => v.id) } },
    select: { vehicleId: true, type: true, date: true, odometre: true, heuresMoteur: true, description: true, prochainKm: true, prochaineDate: true },
  });
  const maintenant = opts.maintenant ?? new Date();
  const aujourdhui = jourQuebecDe(maintenant);
  const plusTard = jourQuebecDe(new Date(maintenant.getTime() + (opts.horizonJours ?? 30) * MS));
  for (const v of vehicules) {
    const ivs = intervallesDuVehicule(reglages.intervalles, v.intervallesEntretien);
    const siens = entretiens
      .filter((e) => e.vehicleId === v.id)
      .map((e) => ({ ...e, heuresMoteur: e.heuresMoteur == null ? null : Number(e.heuresMoteur) }));
    const heures = v.heuresMoteur == null ? null : Number(v.heuresMoteur);
    const base = { id: v.id, nom: v.nom, odometre: v.odometre, creeLe: v.createdAt, heuresMoteur: heures };
    const dues = entretiensDus(base, siens, ivs, aujourdhui);
    const futur = entretiensDus(
      { ...base, odometre: v.odometre == null ? null : v.odometre + (opts.horizonKm ?? 1000), heuresMoteur: heures == null ? null : heures + (opts.horizonHeures ?? 25) },
      siens,
      ivs,
      plusTard,
    );
    const cles = new Set(dues.map((d) => d.cle));
    res.set(v.id, { dues, bientot: futur.filter((f) => !cles.has(f.cle)) });
  }
  return res;
}

/** Resource (employé) liée au compte connecté, s'il y en a une. */
export async function ressourceDe(userId: string): Promise<string | null> {
  const { db } = await prismaOrg();
  const r = await db.resource.findFirst({ where: { userId, type: "EMPLOYE" }, select: { id: true } });
  return r?.id ?? null;
}

/** Employés actifs (choix du conducteur habituel). */
export async function employesActifs(): Promise<{ id: string; nom: string }[]> {
  const { db } = await prismaOrg();
  return db.resource.findMany({ where: { type: "EMPLOYE", actif: true }, orderBy: { nom: "asc" }, select: { id: true, nom: true } });
}
