"use server";
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { getOrgId } from "@/lib/organisation/contexte";
import { activerScanCourriel, scanCourrielActif } from "@/lib/scan/courriel";

/**
 * Active ou coupe le scan des factures reçues par courriel (lib/scan/courriel.ts) : les courriels classés « Facture »
 * entrent dans la file des reçus à valider. Activer repart de maintenant (aucun rattrapage des anciens courriels).
 */
export const courrielActiver = action({ nom: "scanner.courrielActiver", roles: ["SUPERADMIN", "ADMIN"] }, () => async (_user, actif: boolean): Promise<{ ok: boolean; error?: string; actif?: boolean }> => {
  await exigerFonctionActive("ia_ocr_documents");
  if (typeof actif !== "boolean") return { ok: false, error: "Indiquez actif : true ou false." };
  const orgId = await getOrgId();
  try {
    await activerScanCourriel(orgId, actif);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  revalidatePath("/scanner");
  return { ok: true, actif: await scanCourrielActif(orgId) };
});
