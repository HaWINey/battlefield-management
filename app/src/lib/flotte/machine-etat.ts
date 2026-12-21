/**
 * État d'une machine (L9-05) : en réparation, bons de travail ouverts, dernières inspections avant usage, pleins, lien du QR.
 * Lecture par prismaOrg (organisation de la session ou du jeton MCP). Aucune donnée de client.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { lienCrm } from "@/lib/notify-admin";
import { BON_OUVERT, GENRE_AVANT_USAGE, POINTS_AVANT_USAGE, lienMachine, type PointNote } from "@/lib/flotte/inspection-avant-usage";

export interface BonOuvert {
  id: string;
  le: string;
  description: string | null;
  par: string | null;
}

export interface InspectionAvantUsage {
  id: string;
  le: string;
  par: string | null;
  problemeSignale: boolean;
  echecs: PointNote[];
}

export interface EtatMachine {
  id: string;
  nom: string;
  numeroUnite: string | null;
  enReparation: boolean;
  heuresMoteur: number | null;
  lienQr: string | null;
  bonsOuverts: BonOuvert[];
  inspections: InspectionAvantUsage[];
  pleins: { id: string; le: string; litres: number | null; heures: number | null }[];
  pointsAvantUsage: typeof POINTS_AVANT_USAGE;
}

export async function lireEtatMachine(vehicleId: string): Promise<EtatMachine | null> {
  const { db } = await prismaOrg();
  const v = await db.vehicle.findUnique({
    where: { id: vehicleId },
    select: { id: true, nom: true, numeroUnite: true, enReparation: true, heuresMoteur: true, jetonQr: true },
  });
  if (!v) return null;
  const [bons, inspections, pleins] = await Promise.all([
    db.vehicleMaintenance.findMany({ where: { vehicleId: v.id, statut: BON_OUVERT }, orderBy: { date: "desc" }, take: 20, select: { id: true, date: true, description: true, creeParId: true } }),
    db.vehicleInspection.findMany({ where: { vehicleId: v.id, genre: GENRE_AVANT_USAGE }, orderBy: { date: "desc" }, take: 5, select: { id: true, date: true, faitParId: true, problemeSignale: true, points: true } }),
    db.releveCompteur.findMany({ where: { vehicleId: v.id, source: "PLEIN" }, orderBy: { date: "desc" }, take: 5, select: { id: true, date: true, litres: true, heures: true } }),
  ]);
  const ids = [...new Set([...bons.map((b) => b.creeParId), ...inspections.map((i) => i.faitParId)].filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const nom = new Map(users.map((u) => [u.id, u.name || u.email || null]));
  return {
    id: v.id,
    nom: v.nom,
    numeroUnite: v.numeroUnite,
    enReparation: v.enReparation,
    heuresMoteur: v.heuresMoteur == null ? null : Number(v.heuresMoteur),
    lienQr: v.jetonQr ? lienMachine(lienCrm(""), v.jetonQr) : null,
    bonsOuverts: bons.map((b) => ({ id: b.id, le: b.date.toISOString(), description: b.description, par: b.creeParId ? nom.get(b.creeParId) ?? null : null })),
    inspections: inspections.map((i) => ({
      id: i.id,
      le: i.date.toISOString(),
      par: i.faitParId ? nom.get(i.faitParId) ?? null : null,
      problemeSignale: i.problemeSignale,
      echecs: ((Array.isArray(i.points) ? i.points : []) as unknown as PointNote[]).filter((p) => p && p.ok === false),
    })),
    pleins: pleins.map((p) => ({ id: p.id, le: p.date.toISOString(), litres: p.litres == null ? null : Number(p.litres), heures: p.heures == null ? null : Number(p.heures) })),
    pointsAvantUsage: POINTS_AVANT_USAGE,
  };
}
