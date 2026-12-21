"use server";
/**
 * `devis.changerProjet` : rattache une soumission (signée ou non) à un autre projet du MÊME client. Le contenu signé ne
 * change pas ; ses factures non comptabilisées, avenants, demandes de service, contrat, éléments de plan ajoutés et
 * fiches suivent (lib/soumissions/changer-projet.ts). Rien n'est envoyé au client. Entrée MCP :
 * lib/mcp/pont/modules/devis_projet.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import { getOrgId } from "@/lib/organisation/contexte";
import { changerProjetSoumission } from "@/lib/soumissions/changer-projet";

export const changerProjetDevis = action({ nom: "devis.changerProjet", roles: ["ADMIN", "OFFICE"] }, () => async (user, quoteId: string, projectId: string) => {
  const r = await changerProjetSoumission(await getOrgId(), user.id, quoteId, projectId);
  if (!r.ok) return r;
  const detail = Object.entries(r.deplaces).map(([k, n]) => `${k} ${n}`).join(", ");
  await recordAudit({
    entityType: "QUOTE",
    entityId: r.id,
    action: "UPDATE",
    user,
    summary: `Soumission ${r.numero} : projet ${r.ancienProjetId ?? "aucun"} → ${r.projectId} (« ${r.nomProjet} »)${detail ? ` ; déplacé avec elle : ${detail}` : ""}`,
  });
  revalidatePath("/devis");
  revalidatePath(`/devis/${r.id}`);
  revalidatePath("/projets");
  revalidatePath(`/projets/${r.projectId}`);
  if (r.ancienProjetId) revalidatePath(`/projets/${r.ancienProjetId}`);
  return r;
});
