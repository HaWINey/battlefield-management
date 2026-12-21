"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

/**
 * Rattrapage UNIQUE de la Conversions API pour le CRM (leads Meta des 90 derniers jours) : met en file « Lead » et
 * l'étape actuelle de chaque lead (idempotent), remet en file les envois faits en mode test, complète les champs Meta.
 * L'envoi lui-même part au prochain passage du worker (si META_CAPI_ENABLED=true) ; Meta ignore plus de 7 jours.
 */
export const rattraperCapiAction = action({ nom: "pubs.rattraperCapi", roles: ["ADMIN"] }, () => async (_user): Promise<{ ok: boolean; message?: string; error?: string }> => {
  if ((await getOrgId()) !== ORG_OPERATEUR_ID) return { ok: false, error: "Réservé à l'entreprise opératrice (dataset Meta de Exemple)." };
  const { rattraperCapiCrm, capiCrmActif } = await import("@/lib/marketing/capi-crm");
  const r = await rattraperCapiCrm();
  revalidatePath("/pubs");
  return {
    ok: true,
    message:
      `${r.leads} lead(s) Meta sur 90 jours : ${r.ajoutes} événement(s) mis en file, ${r.remisEnFile} envoi(s) de test remis en file, ` +
      `${r.completes} fiche(s) complétée(s). ${r.tropVieux ? `${r.tropVieux} de plus de 7 jours seront ignorés (règle de Meta). ` : ""}` +
      (capiCrmActif() ? "Envoi au prochain passage du worker (≈ 2 min)." : "La Conversions API est COUPÉE (META_CAPI_ENABLED) : rien ne part tant qu'elle ne l'est pas."),
  };
});
