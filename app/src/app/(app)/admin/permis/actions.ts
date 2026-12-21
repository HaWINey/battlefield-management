"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import type { PermisStatut } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { importerPermis } from "@/lib/actions/permis";
import { signalParCle } from "@/lib/scrapers/permis-quebec";
import { classerALArrivee } from "@/lib/leads/categorie";

type Resultat = { ok: boolean; error?: string; message?: string; id?: string };
const STATUTS: PermisStatut[] = ["NOUVEAU", "A_VISITER", "CONTACTE", "LEAD", "IGNORE"];

export const importerPermisMaintenant = action({ nom: "admin.permis.importerPermisMaintenant", roles: ["ADMIN"] }, () => async (_user): Promise<Resultat> => {
  try {
    const r = await importerPermis();
    revalidatePath("/admin/permis");
    return { ok: true, message: `${r.lues.toLocaleString("fr-CA")} permis lus, ${r.retenus} signaux, ${r.nouveaux} nouveaux.` };
  } catch (e) {
    return { ok: false, error: `Import impossible : ${(e as Error).message}` };
  }
});

export const changerStatutPermis = action({ nom: "admin.permis.changerStatutPermis", roles: ["ADMIN"] }, () => async (_user, ids: string[], statut: PermisStatut): Promise<Resultat> => {
  if (!STATUTS.includes(statut) || statut === "LEAD") return { ok: false, error: "Statut invalide." };
  const r = await (await prismaOrg()).db.permisSignal.updateMany({ where: { id: { in: ids.slice(0, 1000) }, leadId: null }, data: { statut } });
  revalidatePath("/admin/permis");
  return { ok: true, message: `${r.count} permis mis à jour.` };
});

/** Crée un prospect (Lead) à l'adresse du permis — sans nom ni téléphone : à compléter après contact. */
export const creerProspectDepuisPermis = action({ nom: "admin.permis.creerProspectDepuisPermis", roles: ["ADMIN"] }, () => async (user, id: string): Promise<Resultat> => {
  const p = await (await prismaOrg()).db.permisSignal.findUnique({ where: { id } });
  if (!p) return { ok: false, error: "Permis introuvable." };
  if (p.leadId) return { ok: true, id: p.leadId, message: "Prospect déjà créé." };
  const s = signalParCle(p.signal);
  const lead = await (await prismaOrg()).db.$transaction(async (tx) => {
    const l = await tx.lead.create({
      data: {
        organizationId: p.organizationId,
        title: `${s?.libelle ?? "Permis"} — ${p.adresse.replace(/, Québec$/, "")}`.slice(0, 120),
        address: p.adresse.replace(/, Québec$/, ""),
        city: "Québec",
        postalCode: p.codePostal,
        source: "AUTRE",
        description: [
          `Signal : permis de la Ville de Québec n° ${p.numero} délivré le ${p.dateDelivrance.toISOString().slice(0, 10)} — « ${p.raison} ».`,
          s ? `Ce que Exemple peut offrir : ${s.services}.` : null,
          "Aucun nom ni téléphone dans les données ouvertes : prospection par l'adresse (lettre « À l'occupant » ou visite).",
        ].filter(Boolean).join("\n"),
      },
    });
    await tx.permisSignal.update({ where: { id }, data: { statut: "LEAD", leadId: l.id } });
    return l;
  });
  // Type de travaux (plan 18, T1.6) : jamais bloquant.
  await classerALArrivee(lead.id);
  await recordAudit({ entityType: "LEAD", entityId: lead.id, action: "CREATE", user, summary: `Prospect créé depuis le permis ${p.numero} (${p.adresse})` });
  revalidatePath("/admin/permis");
  return { ok: true, id: lead.id };
});

export const noterPermis = action({ nom: "admin.permis.noterPermis", roles: ["ADMIN"] }, () => async (_user, id: string, notes: string): Promise<Resultat> => {
  await (await prismaOrg()).db.permisSignal.update({ where: { id }, data: { notes: notes.trim().slice(0, 1000) || null } });
  return { ok: true };
});
