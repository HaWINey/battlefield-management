"use server";

/**
 * Équipement standard d'un véhicule (module Camions et santé-sécurité, étape a, 2026-12-11), stocké dans
 * `Vehicle.equipement` : [{ cle, libelle, etat: PRESENT|MANQUANT|A_REMPLACER, note }].
 * - flotte.equipement.etat : l'employé (ou le bureau) change l'ÉTAT d'un élément depuis le téléphone ;
 * - flotte.equipement.modifier : le bureau remplace la liste (états, notes, éléments propres au véhicule).
 */
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { equipementDuVehicule, estEtat, LIBELLE_ETAT, type ElementEquipement, type EtatEquipement } from "@/lib/flotte/equipement";

interface Resultat {
  ok: boolean;
  error?: string;
}

function rafraichir(vehicleId: string) {
  revalidatePath("/m/camion");
  revalidatePath("/equipe/vehicules");
  revalidatePath(`/equipe/vehicules/${vehicleId}`);
}

export const changerEtatEquipement = action({ nom: "flotte.equipement.etat", roles: ["ADMIN", "OFFICE", "FIELD"] }, () => async (user, vehicleId: string, cle: string, etat: EtatEquipement): Promise<Resultat> => {
  if (!estEtat(etat)) return { ok: false, error: "État inconnu." };
  const { db, orgId } = await prismaOrg();
  const v = await db.vehicle.findUnique({ where: { id: String(vehicleId) }, select: { id: true, nom: true, equipement: true } });
  if (!v) return { ok: false, error: "Véhicule introuvable." };
  const reglages = await lireReglagesFlotte(orgId);
  const liste = equipementDuVehicule(v.equipement, reglages.gabaritEquipement);
  const el = liste.find((e) => e.cle === cle);
  if (!el) return { ok: false, error: "Élément d'équipement introuvable." };
  el.etat = etat;
  await db.vehicle.update({ where: { id: v.id }, data: { equipement: liste as unknown as Prisma.InputJsonValue } });
  await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "UPDATE", user, summary: `Équipement de « ${v.nom} » : ${el.libelle} = ${LIBELLE_ETAT[etat]}` });
  rafraichir(v.id);
  return { ok: true };
});

export const modifierEquipement = action({ nom: "flotte.equipement.modifier", roles: ["ADMIN", "OFFICE"] }, () => async (user, vehicleId: string, elements: { cle?: string; libelle: string; etat?: string | null; note?: string | null }[]): Promise<Resultat> => {
  const { db } = await prismaOrg();
  const v = await db.vehicle.findUnique({ where: { id: String(vehicleId) }, select: { id: true, nom: true } });
  if (!v) return { ok: false, error: "Véhicule introuvable." };
  if (!Array.isArray(elements)) return { ok: false, error: "Liste d'équipement invalide." };
  const vus = new Set<string>();
  const liste: ElementEquipement[] = [];
  for (const x of elements) {
    const libelle = typeof x?.libelle === "string" ? x.libelle.trim() : "";
    if (!libelle) continue;
    const cle = (typeof x.cle === "string" && x.cle.trim() ? x.cle.trim() : libelle)
      .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!cle || vus.has(cle)) continue;
    vus.add(cle);
    liste.push({ cle, libelle, etat: estEtat(x.etat) ? x.etat : null, note: typeof x.note === "string" && x.note.trim() ? x.note.trim() : null });
  }
  await db.vehicle.update({ where: { id: v.id }, data: { equipement: liste as unknown as Prisma.InputJsonValue } });
  await recordAudit({ entityType: "VEHICULE", entityId: v.id, action: "UPDATE", user, summary: `Équipement de « ${v.nom} » mis à jour (${liste.length} éléments)` });
  rafraichir(v.id);
  return { ok: true };
});
