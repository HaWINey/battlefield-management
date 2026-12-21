"use server";

/**
 * QR sur chaque machine (L9-05, 2026-12-22) : inspection avant usage, bris, bons de travail, jeton du QR.
 * - flotte.machine.inspecter : inspection avant usage (VehicleInspection AVANT_USAGE) ; heures au compteur facultatives par
 *   flotte.compteur.ajouter (source INSPECTION) ; un point échoué ouvre un bon de travail.
 * - flotte.machine.bris : déclaration d'un bris = bon de travail ouvert.
 * - Bon de travail = VehicleMaintenance REPARATION au statut OUVERT + tâche HAUTE au responsable de la flotte ;
 *   Vehicle.enReparation vrai tant qu'un bon est ouvert. flotte.machine.bon_fermer (bureau) le referme.
 * - flotte.machine.jeton : crée (ou remplace) le jeton du QR collé sur la machine.
 * Rien n'est envoyé à personne : la tâche apparaît au responsable (décision D-C en attente : même responsable que la
 * vérification hebdomadaire, le premier administrateur actif). Contrôle MCP : lib/mcp/pont/modules/flotte.ts.
 */
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import type { SessionUser } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { lundiDe } from "@/lib/flotte/dates";
import { nomVehicule } from "@/lib/flotte/libelles";
import { lienCrm } from "@/lib/notify-admin";
import { ajouterReleveCompteur } from "@/app/(app)/equipe/vehicules/compteur-actions";
import {
  BON_FAIT,
  BON_OUVERT,
  GENRE_AVANT_USAGE,
  POINTS_AVANT_USAGE,
  descriptionBonInspection,
  enReparationSelon,
  evaluerInspection,
  lienMachine,
  type ReponseAvantUsage,
} from "@/lib/flotte/inspection-avant-usage";

type Db = Awaited<ReturnType<typeof prismaOrg>>["db"];

interface Resultat {
  ok: boolean;
  error?: string;
  id?: string;
}

const TERRAIN = ["ADMIN", "OFFICE", "FIELD"] as const;

function rafraichir(vehicleId: string, jeton?: string | null) {
  revalidatePath("/equipe/vehicules");
  revalidatePath(`/equipe/vehicules/${vehicleId}`);
  if (jeton) revalidatePath(`/m/machine/${jeton}`);
}

const nomDe = (user: SessionUser) => user.name || user.email || "un employé";

/** Ouvre un bon de travail : entrée REPARATION OUVERTE au carnet, machine « en réparation », tâche HAUTE au responsable. */
async function ouvrirBon(
  db: Db,
  orgId: string,
  user: SessionUser,
  v: { id: string; nom: string; numeroUnite: string | null; heuresMoteur: Prisma.Decimal | null },
  description: string,
  documentIds: string[],
  sourceRef: string,
): Promise<string> {
  const bon = await db.vehicleMaintenance.create({
    data: {
      organizationId: orgId,
      vehicleId: v.id,
      date: new Date(),
      type: "REPARATION",
      statut: BON_OUVERT,
      description,
      documentIds,
      heuresMoteur: v.heuresMoteur,
      creeParId: user.id,
    },
    select: { id: true },
  });
  await db.vehicle.update({ where: { id: v.id }, data: { enReparation: true } });
  const responsable = await db.membership.findFirst({
    where: { organizationId: orgId, actif: true, role: { in: ["SUPERADMIN", "ADMIN"] }, user: { active: true, platformRole: null } },
    orderBy: { createdAt: "asc" },
    select: { userId: true },
  });
  const nom = nomVehicule(v);
  await db.todo.create({
    data: {
      organizationId: orgId,
      titre: `🔧 Bon de travail : ${nom}`.slice(0, 200),
      description: `${description}\n\nFiche : ${lienCrm(`/equipe/vehicules/${v.id}`)}`,
      priorite: "HAUTE",
      statut: "A_FAIRE",
      echeance: new Date(),
      assignedToId: responsable?.userId ?? null,
      createdById: user.id,
      origine: "FLOTTE",
      sourceRef: `${sourceRef}:${bon.id}`,
    },
  });
  await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "UPDATE", user, summary: `Bon de travail ouvert pour « ${nom} »` });
  return bon.id;
}

const SELECT_MACHINE = { id: true, nom: true, numeroUnite: true, statut: true, heuresMoteur: true, jetonQr: true } as const;

export interface InspectionPayload {
  vehicleId: string;
  points: ReponseAvantUsage[];
  /** Heures au compteur lues pendant l'inspection (facultatif) : relevé source INSPECTION. */
  heures?: number | null;
  /** Photos déjà téléversées (Document). */
  documentIds?: string[];
}

export const inspecterAvantUsage = action({ nom: "flotte.machine.inspecter", roles: [...TERRAIN] }, () => async (user, p: InspectionPayload) => {
  const { db, orgId } = await prismaOrg();
  const v = await db.vehicle.findFirst({ where: { id: String(p?.vehicleId ?? "") }, select: SELECT_MACHINE });
  if (!v) return { ok: false, error: "Machine introuvable." };
  if (v.statut !== "ACTIF") return { ok: false, error: "Cette machine n'est pas active." };
  const verdict = evaluerInspection(POINTS_AVANT_USAGE, p?.points);
  if (!verdict.ok) return { ok: false, error: verdict.error };

  if (p.heures != null && String(p.heures) !== "") {
    const r = await ajouterReleveCompteur({ vehicleId: v.id, heures: Number(p.heures), source: "INSPECTION" });
    if (!r.ok) return { ok: false, error: r.error ?? "Relevé du compteur refusé." };
  }
  const demandes = [...new Set((p.documentIds ?? []).map(String).filter(Boolean))].slice(0, 20);
  const documentIds = demandes.length ? (await db.document.findMany({ where: { id: { in: demandes } }, select: { id: true } })).map((d) => d.id) : [];

  const insp = await db.vehicleInspection.create({
    data: {
      organizationId: orgId,
      vehicleId: v.id,
      genre: GENRE_AVANT_USAGE,
      semaine: lundiDe(),
      faitParId: user.id,
      points: verdict.points as unknown as Prisma.InputJsonValue,
      documentIds,
      problemeSignale: verdict.echecs.length > 0,
    },
    select: { id: true },
  });
  let bonId: string | undefined;
  if (verdict.echecs.length) {
    const fraiche = await db.vehicle.findUniqueOrThrow({ where: { id: v.id }, select: SELECT_MACHINE });
    bonId = await ouvrirBon(db, orgId, user, fraiche, descriptionBonInspection(verdict.echecs, nomDe(user)), documentIds, `inspection:${insp.id}`);
  }
  rafraichir(v.id, v.jetonQr);
  return { ok: true, id: insp.id, problemes: verdict.echecs.length, bonId };
});

export interface BrisPayload {
  vehicleId: string;
  description: string;
  documentIds?: string[];
}

export const signalerBris = action({ nom: "flotte.machine.bris", roles: [...TERRAIN] }, () => async (user, p: BrisPayload): Promise<Resultat> => {
  const { db, orgId } = await prismaOrg();
  const v = await db.vehicle.findFirst({ where: { id: String(p?.vehicleId ?? "") }, select: SELECT_MACHINE });
  if (!v) return { ok: false, error: "Machine introuvable." };
  const texte = String(p?.description ?? "").trim().slice(0, 2000);
  if (!texte) return { ok: false, error: "Décris le bris." };
  const demandes = [...new Set((p.documentIds ?? []).map(String).filter(Boolean))].slice(0, 20);
  const documentIds = demandes.length ? (await db.document.findMany({ where: { id: { in: demandes } }, select: { id: true } })).map((d) => d.id) : [];
  const id = await ouvrirBon(db, orgId, user, v, `Bris signalé par ${nomDe(user)} : ${texte}`, documentIds, "bris");
  rafraichir(v.id, v.jetonQr);
  return { ok: true, id };
});

export const fermerBonTravail = action({ nom: "flotte.machine.bon_fermer", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, note?: string | null): Promise<Resultat> => {
  const { db } = await prismaOrg();
  const bon = await db.vehicleMaintenance.findFirst({ where: { id: String(id ?? ""), statut: BON_OUVERT }, select: { id: true, vehicleId: true, description: true } });
  if (!bon) return { ok: false, error: "Bon de travail ouvert introuvable." };
  const n = String(note ?? "").trim().slice(0, 1000);
  await db.vehicleMaintenance.update({
    where: { id: bon.id },
    data: { statut: BON_FAIT, ...(n ? { description: `${bon.description ?? ""}\nRéparé : ${n}`.trim().slice(0, 4000) } : {}) },
  });
  const restants = await db.vehicleMaintenance.count({ where: { vehicleId: bon.vehicleId, statut: BON_OUVERT } });
  const v = await db.vehicle.update({ where: { id: bon.vehicleId }, data: { enReparation: enReparationSelon(restants) }, select: { id: true, nom: true, jetonQr: true } });
  await db.todo.updateMany({ where: { origine: "FLOTTE", sourceRef: { endsWith: `:${bon.id}` }, statut: { not: "FAIT" } }, data: { statut: "FAIT" } });
  await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "UPDATE", user, summary: `Bon de travail fermé pour « ${v.nom} »` });
  rafraichir(v.id, v.jetonQr);
  return { ok: true, id: bon.id };
});

/** Crée le jeton du QR s'il n'existe pas (ou le remplace : l'ancien autocollant ne mène plus nulle part). */
export const preparerJetonQr = action({ nom: "flotte.machine.jeton", roles: ["ADMIN", "OFFICE"] }, () => async (user, vehicleId: string, remplacer: boolean = false) => {
  const { db } = await prismaOrg();
  const v = await db.vehicle.findFirst({ where: { id: String(vehicleId ?? "") }, select: { id: true, nom: true, jetonQr: true } });
  if (!v) return { ok: false, error: "Véhicule introuvable." };
  let jeton = v.jetonQr;
  if (!jeton || remplacer) {
    jeton = randomBytes(16).toString("base64url");
    await db.vehicle.update({ where: { id: v.id }, data: { jetonQr: jeton } });
    await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "UPDATE", user, summary: `${v.jetonQr ? "Nouveau" : "Création du"} QR de « ${v.nom} »` });
    if (v.jetonQr) revalidatePath(`/m/machine/${v.jetonQr}`);
    rafraichir(v.id, jeton);
  }
  return { ok: true, id: v.id, jeton, lien: lienMachine(lienCrm(""), jeton) };
});
