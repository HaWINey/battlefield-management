"use server";
/**
 * Fusion de deux projets d'un même client (lib/projects/fusion.ts). Entrées MCP : lib/mcp/pont/modules/projets_fusion.ts
 * (aperçu = lecture ; exécution = suppression, approbation de l'admin). Interface : projets/[id]/fusion-dialogue.tsx.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import { getOrgId } from "@/lib/organisation/contexte";
import { apercuFusion, fusionnerProjets, type ResultatFusion } from "@/lib/projects/fusion";

/**
 * Fusionne le projet `absorberId` DANS `garderId`. `dryRun` (défaut true) = aperçu sans rien écrire ; false = fusion
 * réelle en une transaction, puis suppression du projet absorbé vidé. Rien n'est envoyé au client.
 */
export const projetsFusionner = action({ nom: "projets.fusionner", roles: ["ADMIN"] }, () => async (user, garderId: string, absorberId: string, dryRun: boolean = true): Promise<ResultatFusion> => {
  const orgId = await getOrgId();
  if (dryRun !== false) return apercuFusion(orgId, garderId, absorberId);
  const r = await fusionnerProjets(orgId, user.id, garderId, absorberId);
  if (r.ok) {
    const detail = Object.entries(r.deplaces).map(([t, n]) => `${t} ${n}`).join(", ");
    await recordAudit({ entityType: "PROJECT", entityId: r.garde.id, action: "UPDATE", user, summary: `Fusion : projet « ${r.absorbe.nom} » (${r.absorbe.id}) fusionné dans ce projet (${detail || "rien à déplacer"})` });
    await recordAudit({ entityType: "PROJECT", entityId: r.absorbe.id, action: "DELETE", user, summary: `Projet « ${r.absorbe.nom} » fusionné dans « ${r.garde.nom} » (${r.garde.id}) puis supprimé` });
    revalidatePath("/projets");
    revalidatePath(`/projets/${r.garde.id}`);
    revalidatePath(`/projets/${r.absorbe.id}`);
  }
  return r;
});
