"use server";

import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { action, type ResultatAction } from "@/server/action";
import { envoyerDemandePrix } from "@/lib/fournisseurs/demande-prix-serveur";

/** R53 — Envoie la demande de prix (courriel signé l'admin + lien de réponse). */
export const envoyerDemande = action({ nom: "fournisseurs.demandePrix", roles: ["ADMIN", "OFFICE"] }, () => async (user, p: {
  vendorId: string; courriel: string; contactNom: string | null; materiaux: { materialId: string; quantite: number | null }[];
  adresseLivraison: string | null; dateSouhaitee: string | null; message: string | null; estimateId: string | null;
}): Promise<ResultatAction> => {
  const { db } = await prismaOrg();
  const mats = await db.material.findMany({ where: { id: { in: p.materiaux.map((m) => m.materialId) } }, select: { id: true, code: true, nom: true, unite: true } });
  const articles = p.materiaux.flatMap((x) => {
    const m = mats.find((y) => y.id === x.materialId);
    return m ? [{ materialId: m.id, code: m.code, nom: m.nom, unite: m.unite, quantite: x.quantite && x.quantite > 0 ? Math.round(x.quantite * 100) / 100 : null }] : [];
  });
  if (articles.length > 60) return { ok: false, error: `Trop de matériaux (${articles.length}) : 60 au plus par demande.` };
  const r = await envoyerDemandePrix({ ...p, courriel: p.courriel.trim(), articles, envoyePar: user.name ?? user.email ?? "" });
  if (!r.ok) return r;
  await recordAudit({ entityType: "FOURNISSEUR", entityId: p.vendorId, action: "CREATE", user, summary: `Demande de prix envoyée à ${p.courriel} (${articles.length} matériaux)` });
  revalidatePath(`/fournisseurs/${p.vendorId}`);
  return { ok: true, id: r.id };
});
