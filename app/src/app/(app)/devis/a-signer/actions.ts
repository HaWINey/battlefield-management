"use server";
/**
 * Soumission → signature : ménage des vieilles soumissions encore « envoyées » dont le lead est perdu. Entrée MCP :
 * lib/mcp/pont/modules/signature.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { setQuoteStatus } from "@/app/(app)/devis/actions";
import { soumissionsDeLeadsPerdus } from "@/lib/soumissions/a-signer";

/** Passe à « Refusée » chaque soumission envoyée dont le lead est perdu (mêmes effets que le choix du statut à la main). */
export const classerRefuseesLeadsPerdus = action({ nom: "devis.classerRefuseesLeadsPerdus", roles: ["ADMIN", "OFFICE"] }, () => async () => {
  const liste = await soumissionsDeLeadsPerdus();
  let n = 0;
  for (const q of liste) {
    const r = await setQuoteStatus(q.id, "REFUSE");
    if (r.ok) n++;
  }
  revalidatePath("/devis/a-signer");
  return { ok: true as const, classees: n };
});
