"use server";

import { z } from "zod";
import { courrielFacultatif } from "@/lib/validation-champs";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { action, type ResultatAction } from "@/server/action";
import { TYPES_FOURNISSEUR } from "@/lib/fournisseurs/types";

const schema = z.object({
  nom: z.string().trim().min(1, "Le nom est requis"),
  typeFournisseur: z.enum(TYPES_FOURNISSEUR.map((t) => t.cle) as [string, ...string[]]).or(z.literal("")),
  telephone: z.string().trim().optional(),
  courriel: courrielFacultatif("Courriel invalide"),
  siteWeb: z.string().trim().optional(),
  ville: z.string().trim().optional(),
  adresse: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  actif: z.boolean(),
});
const n = (v?: string) => (v && v.trim() ? v.trim() : null);

/** Modifier un fournisseur (fiche Vendor, partagée avec la comptabilité). */
export const majFournisseur = action({ nom: "fournisseurs.modifier", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, formData: FormData): Promise<ResultatAction> => {
  const { db } = await prismaOrg();
  const p = schema.safeParse({
    nom: formData.get("nom"), typeFournisseur: formData.get("typeFournisseur") ?? "", telephone: formData.get("telephone") ?? "",
    courriel: formData.get("courriel") ?? "", siteWeb: formData.get("siteWeb") ?? "", ville: formData.get("ville") ?? "",
    adresse: formData.get("adresse") ?? "", notes: formData.get("notes") ?? "", actif: formData.get("actif") === "on",
  });
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Données invalides" };
  const d = p.data;
  await db.vendor.update({
    where: { id },
    data: { nom: d.nom, typeFournisseur: d.typeFournisseur || null, telephone: n(d.telephone), courriel: n(d.courriel), siteWeb: n(d.siteWeb), ville: n(d.ville), adresse: n(d.adresse), notes: n(d.notes), actif: d.actif },
  });
  await recordAudit({ entityType: "FOURNISSEUR", entityId: id, action: "UPDATE", user, summary: `Fournisseur « ${d.nom} » mis à jour` });
  revalidatePath(`/fournisseurs/${id}`);
  revalidatePath("/fournisseurs");
  return { ok: true, id };
});
