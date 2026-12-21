"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import type { VehicleType, VehicleStatut, MethodeAmortissement, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { existeDansOrg } from "@/lib/organisation/exiger";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { voitTraceur } from "@/lib/flotte/acces";

interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

export interface VehiclePayload {
  nom: string;
  type: VehicleType;
  statut: VehicleStatut;
  plaque?: string | null;
  annee?: number | null;
  marque?: string | null;
  modele?: string | null;
  vin?: string | null;
  odometre?: number | null;
  prixAchat?: number | null;
  dateAchat?: string | null; // YYYY-MM-DD
  vendorId?: string | null;
  notes?: string | null;
  // Immobilisation / amortissement du prix d'achat.
  amortir?: boolean;
  dureeAmortAns?: number | null; // durée en années (linéaire)
  // ── Fiche technique (module Camions et santé-sécurité, 2026-12-11). Champ ABSENT (undefined) = inchangé. ──
  numeroUnite?: string | null;
  moteur?: string | null;
  transmission?: string | null;
  rouage?: string | null;
  rapportPont?: string | null;
  capaciteRemorquageLb?: number | null;
  chargeUtileLb?: number | null;
  poidsBouleMaxLb?: number | null;
  pneusDimension?: string | null;
  pneusPressionPsi?: number | null;
  coupleEcrousLbPi?: number | null;
  huileType?: string | null;
  huileQuantiteL?: number | null;
  filtreHuile?: string | null;
  liquideRefroidissement?: string | null;
  liquideFreins?: string | null;
  hauteurHorsToutMm?: number | null;
  assureur?: string | null;
  numeroPolice?: string | null;
  ligneReclamation?: string | null;
  garageNom?: string | null;
  garageTelephone?: string | null;
  /** SUPERADMIN / ADMIN seulement : ignoré pour les autres rôles (vérifié ici, côté serveur). */
  emplacementTraceur?: string | null;
  /** Resource EMPLOYE active de l'organisation. */
  conducteurHabituelId?: string | null;
  /** Surcharge des intervalles d'entretien : { cle: { km?, mois?, avant? (MM-JJ) } | null }. */
  intervallesEntretien?: Record<string, unknown> | null;
}

const CHAMPS_TEXTE = [
  "numeroUnite", "moteur", "transmission", "rouage", "rapportPont", "pneusDimension", "huileType", "filtreHuile",
  "liquideRefroidissement", "liquideFreins", "assureur", "numeroPolice", "ligneReclamation", "garageNom", "garageTelephone",
] as const;
const CHAMPS_ENTIERS = ["capaciteRemorquageLb", "chargeUtileLb", "poidsBouleMaxLb", "pneusPressionPsi", "coupleEcrousLbPi", "hauteurHorsToutMm"] as const;

/**
 * Champs de la fiche technique à écrire (undefined = inchangé), validés : numéro d'unité unique dans l'organisation,
 * conducteur habituel = employé actif, traceur réservé à SUPERADMIN / ADMIN.
 */
async function champsFiche(
  db: Awaited<ReturnType<typeof prismaOrg>>["db"],
  role: Role,
  p: VehiclePayload,
  idActuel: string | null,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  const data: Record<string, unknown> = {};
  for (const k of CHAMPS_TEXTE) if (p[k] !== undefined) data[k] = n(p[k]?.trim());
  for (const k of CHAMPS_ENTIERS) {
    const v = p[k];
    if (v !== undefined) data[k] = v == null || !Number.isFinite(v) ? null : Math.round(v);
  }
  if (p.huileQuantiteL !== undefined) data.huileQuantiteL = p.huileQuantiteL == null || !Number.isFinite(p.huileQuantiteL) ? null : p.huileQuantiteL;
  if (p.emplacementTraceur !== undefined && voitTraceur(role)) data.emplacementTraceur = n(p.emplacementTraceur?.trim());
  if (p.intervallesEntretien !== undefined) data.intervallesEntretien = p.intervallesEntretien ?? null;

  if (typeof data.numeroUnite === "string") {
    const doublon = await db.vehicle.findFirst({
      where: { numeroUnite: data.numeroUnite, ...(idActuel ? { NOT: { id: idActuel } } : {}) },
      select: { nom: true },
    });
    if (doublon) return { ok: false, error: `Le numéro d'unité « ${data.numeroUnite} » est déjà pris par ${doublon.nom}.` };
  }
  // Audit 2e organisation (E1) : le fournisseur (concessionnaire) reçu doit exister dans l'organisation.
  if (!(await existeDansOrg(db, "vendor", n(p.vendorId)))) return { ok: false, error: "Fournisseur introuvable." };
  if (p.conducteurHabituelId !== undefined) {
    const rid = n(p.conducteurHabituelId);
    if (rid) {
      const r = await db.resource.findFirst({ where: { id: rid, type: "EMPLOYE", actif: true }, select: { id: true } });
      if (!r) return { ok: false, error: "Conducteur habituel introuvable (employé actif seulement)." };
    }
    data.conducteurHabituelId = rid;
  }
  return { ok: true, data };
}

/** Comptes d'immobilisation (numéros) selon le type de véhicule. */
function comptesImmoPourType(type: VehicleType): { actif: string; amort: string } {
  // Matériel roulant (camions/autos/remorques) vs Machinerie & équipement lourd.
  return type === "EQUIPEMENT"
    ? { actif: "1520", amort: "1525" }
    : { actif: "1500", amort: "1505" };
}

function n<T>(v: T | undefined | null | ""): T | null {
  return v === undefined || v === null || v === "" ? null : v;
}

/**
 * Crée l'immobilisation (FixedAsset) liée à un véhicule, pour amortir le prix
 * d'achat via le système existant (postAmortissementMois). Retourne son id, ou
 * null si les comptes du plan comptable sont introuvables.
 */
async function creerImmobilisation(v: {
  nom: string;
  type: VehicleType;
  prixAchat: number;
  dateAchat: Date;
  dureeAns: number;
}): Promise<string | null> {
  const { actif, amort } = comptesImmoPourType(v.type);
  const comptes = await prismaPourOrg(prisma, await getOrgId()).account.findMany({
    where: { numero: { in: [actif, amort, "6500"] } },
    select: { id: true, numero: true },
  });
  const byNum = new Map(comptes.map((c) => [c.numero, c.id]));
  const compteActifId = byNum.get(actif);
  const compteAmortCumuleId = byNum.get(amort);
  const compteDotationId = byNum.get("6500");
  if (!compteActifId || !compteAmortCumuleId || !compteDotationId) return null;

  const organizationId = await getOrgId();
  const asset = await prismaPourOrg(prisma, organizationId).fixedAsset.create({
    data: {
      organizationId,
      nom: v.nom,
      categorie: v.type === "EQUIPEMENT" ? "Équipement" : "Véhicule",
      coutAcquisition: v.prixAchat,
      dateAcquisition: v.dateAchat,
      methodeAmortissement: "LINEAIRE" as MethodeAmortissement,
      tauxOuDuree: v.dureeAns,
      valeurResiduelle: 0,
      compteActifId,
      compteAmortCumuleId,
      compteDotationId,
    },
  });
  return asset.id;
}

export const createVehicle = action({ nom: "equipe.vehicules.createVehicle", roles: ["ADMIN", "OFFICE"] }, () => async (user, payload: VehiclePayload): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  if (!payload.nom.trim()) return { ok: false, error: "Le nom du véhicule est requis." };
  const fiche = await champsFiche(db, user.role, payload, null);
  if (!fiche.ok) return { ok: false, error: fiche.error };

  const prix = payload.prixAchat ?? 0;
  const dateAchat = payload.dateAchat ? new Date(`${payload.dateAchat}T12:00:00`) : null;

  let fixedAssetId: string | null = null;
  let avertissement: string | undefined;
  if (payload.amortir && prix > 0) {
    if (!dateAchat) return { ok: false, error: "Date d'achat requise pour amortir." };
    fixedAssetId = await creerImmobilisation({
      nom: payload.nom.trim(),
      type: payload.type,
      prixAchat: prix,
      dateAchat,
      dureeAns: payload.dureeAmortAns && payload.dureeAmortAns > 0 ? payload.dureeAmortAns : 5,
    });
    if (!fixedAssetId) avertissement = "Véhicule créé, mais l'immobilisation n'a pu être créée (comptes du plan comptable introuvables).";
  }

  const v = await db.vehicle.create({
    data: {
      organizationId: orgId,
      nom: payload.nom.trim(),
      type: payload.type,
      statut: payload.statut,
      plaque: n(payload.plaque?.trim()),
      annee: payload.annee ?? null,
      marque: n(payload.marque?.trim()),
      modele: n(payload.modele?.trim()),
      vin: n(payload.vin?.trim()),
      odometre: payload.odometre ?? null,
      prixAchat: prix > 0 ? prix : null,
      dateAchat,
      vendorId: n(payload.vendorId),
      notes: n(payload.notes?.trim()),
      fixedAssetId,
      ...fiche.data,
    } as Prisma.VehicleUncheckedCreateInput,
  });
  await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "CREATE", user, summary: `Véhicule « ${v.nom} » ajouté` });
  revalidatePath("/equipe");
  revalidatePath("/equipe/vehicules");
  revalidatePath("/comptabilite/vehicules");
  return { ok: true, id: v.id, error: avertissement };
});

export const updateVehicle = action({ nom: "equipe.vehicules.updateVehicle", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, payload: VehiclePayload): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  if (!payload.nom.trim()) return { ok: false, error: "Le nom du véhicule est requis." };
  const fiche = await champsFiche(db, user.role, payload, id);
  if (!fiche.ok) return { ok: false, error: fiche.error };
  const prix = payload.prixAchat ?? 0;
  await db.vehicle.update({
    where: { id },
    data: {
      nom: payload.nom.trim(),
      type: payload.type,
      statut: payload.statut,
      plaque: n(payload.plaque?.trim()),
      annee: payload.annee ?? null,
      marque: n(payload.marque?.trim()),
      modele: n(payload.modele?.trim()),
      vin: n(payload.vin?.trim()),
      odometre: payload.odometre ?? null,
      prixAchat: prix > 0 ? prix : null,
      dateAchat: payload.dateAchat ? new Date(`${payload.dateAchat}T12:00:00`) : null,
      vendorId: n(payload.vendorId),
      notes: n(payload.notes?.trim()),
      ...fiche.data,
    } as Prisma.VehicleUncheckedUpdateInput,
  });
  await recordAudit({ entityType: "VEHICULE", entityId: id, action: "UPDATE", user, summary: `Véhicule « ${payload.nom.trim()} » modifié` });
  revalidatePath("/equipe");
  revalidatePath("/equipe/vehicules");
  revalidatePath(`/equipe/vehicules/${id}`);
  revalidatePath("/m/camion");
  revalidatePath("/comptabilite/vehicules");
  return { ok: true, id };
});

export const deleteVehicle = action({ nom: "equipe.vehicules.deleteVehicle", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const v = await db.vehicle.findUnique({
    where: { id },
    include: { _count: { select: { expenses: true, bills: true } } },
  });
  if (!v) return { ok: false, error: "Introuvable." };
  if (v._count.expenses > 0 || v._count.bills > 0) {
    return { ok: false, error: "Des dépenses/factures sont liées à ce véhicule : mettez-le plutôt « hors service »." };
  }
  await db.vehicle.delete({ where: { id } });
  await recordAudit({ entityType: "VEHICULE", entityId: id, action: "DELETE", user, summary: `Véhicule « ${v.nom} » supprimé` });
  revalidatePath("/equipe");
  revalidatePath("/comptabilite/vehicules");
  return { ok: true };
});
