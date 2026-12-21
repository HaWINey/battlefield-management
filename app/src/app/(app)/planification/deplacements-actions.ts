"use server";
import { revalidatePath } from "next/cache";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { prisma } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";
import { membreDe } from "@/lib/organisation/membres";
import { action, type ResultatAction } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import { ecrireConfigDeplacements, lireConfigDeplacements, normaliserConfig } from "@/lib/deplacements/config";
import { positionAdresse } from "@/lib/deplacements/geo";

/**
 * Qui va au RDV (Planification, 2026-11-20).
 *  - appointment : assigné du RDV lui-même (null = revenir à l'assigné du lead) ;
 *  - leadRdv     : RDV saisi sur la fiche (pas d'Appointment) → le rendez-vous est créé, puis assigné (L2A-13).
 */
export const changerAssigneRdv = action({ nom: "planification.changerAssigneRdv", roles: ["ADMIN", "OFFICE"] }, () => async (user, source: string, rawId: string, userId: string | null): Promise<ResultatAction> => {
  await exigerFonctionActive("projets");
  const { db } = await prismaOrg();
  if (userId) {
    const membre = await prisma.user.findFirst({ where: { id: userId, active: true, ...membreDe(await getOrgId()) }, select: { id: true } });
    if (!membre) return { ok: false, error: "Personne introuvable dans l'équipe." };
  }
  if (source === "appointment") {
    const a = await db.appointment.findUnique({ where: { id: rawId }, select: { id: true, leadId: true } });
    if (!a) return { ok: false, error: "RDV introuvable." };
    await db.appointment.update({ where: { id: rawId }, data: { assigneeId: userId } });
    await recordAudit({ entityType: "LEAD", entityId: a.leadId, action: "UPDATE", user, summary: userId ? "RDV : personne qui y va changée" : "RDV : retour à la personne assignée au lead" });
  } else if (source === "leadRdv") {
    // L2A-13 (09-B14) : RDV saisi sur la fiche sans vrai rendez-vous → le rendez-vous est créé à la même heure, puis
    // assigné. Avant, c'était le LEAD qui changeait de responsable (ses autres suivis avec).
    const l = await db.lead.findUnique({ where: { id: rawId }, select: { id: true, rdvAt: true, rdvType: true } });
    if (!l) return { ok: false, error: "Lead introuvable." };
    if (!l.rdvAt) return { ok: false, error: "Ce lead n'a pas de rendez-vous." };
    const { prendreRdv, typeRdvDe } = await import("@/lib/leads/rdv");
    const r = await prendreRdv({
      leadId: rawId,
      quand: l.rdvAt,
      type: typeRdvDe(l.rdvType),
      assigneeId: userId,
      source: "calendrier",
      acteur: { user },
      creneau: "ignorer",
      siDejaUnRdv: "deplacer",
    });
    if (!r.ok) return { ok: false, error: r.error };
    if (r.deplace) await db.appointment.update({ where: { id: r.appointmentId }, data: { assigneeId: userId } });
    await recordAudit({ entityType: "LEAD", entityId: rawId, action: "UPDATE", user, summary: userId ? "RDV : personne qui y va changée" : "RDV : retour à la personne assignée au lead" });
  } else {
    return { ok: false, error: "Ce type d'événement n'a pas de personne assignée." };
  }
  revalidatePath("/planification");
  return { ok: true };
});

export interface EntreeDeplacements {
  adresseBureau: string;
  margeMin: number;
  tamponMin: number;
  trajetInconnuMin: number;
  retourBureau: boolean;
  traficGoogle: boolean;
}

/** Réglages des déplacements ; l'adresse du bureau est géolocalisée à l'enregistrement. */
export const enregistrerDeplacements = action({ nom: "planification.enregistrerDeplacements", roles: ["ADMIN", "OFFICE"] }, () => async (_user, e: EntreeDeplacements): Promise<ResultatAction & { position?: { lat: number; lng: number } | null }> => {
  await exigerFonctionActive("crm");
  const avant = await lireConfigDeplacements();
  const adresse = String(e.adresseBureau ?? "").trim().slice(0, 300);
  let bureau = avant.bureau;
  if (adresse !== avant.adresseBureau || (adresse && !bureau)) {
    bureau = adresse ? await positionAdresse(adresse) : null;
    if (adresse && !bureau) return { ok: false, error: "Adresse introuvable : ajoute la ville et le code postal." };
  }
  const config = normaliserConfig({ ...avant, ...e, adresseBureau: adresse, bureau });
  await ecrireConfigDeplacements(config);
  revalidatePath("/planification");
  revalidatePath("/reglages/disponibilites");
  return { ok: true, position: config.bureau };
});
