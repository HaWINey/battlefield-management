/** Alerte texto à l'admin (et aux copies habituelles) : jamais de prix, au mieux (n'échoue jamais). */
import { journal } from "@/lib/journal";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { avecOrganisation } from "@/lib/organisation/contexte";

/**
 * `orgId` : organisation du sous-traitant (audit M3) : l'alerte va à CETTE entreprise (texterAdmin : l'admin pour Exemple, les
 * administrateurs pour une autre), jamais à l'opératrice par repli.
 */
export async function alerterOperatrice(orgId: string, texte: string): Promise<void> {
  try {
    await avecOrganisation(orgId, () => texterAdminSeulement(`Portail sous-traitants — ${texte}`));
  } catch (e) {
    journal.warn("[portail] alerte non envoyée", e);
  }
}
