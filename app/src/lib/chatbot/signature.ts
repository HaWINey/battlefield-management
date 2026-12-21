/**
 * Signature des réponses Messenger / Instagram écrites par l'équipe (page Messages, connecteur) : le nom de
 * l'entreprise qui écrit (audit 2e organisation, M17). L'organisation opératrice garde « Exemple » (convention Exemple).
 */
import { getOrgId } from "@/lib/organisation/contexte";
import { getIdentite, ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { signerAvec, signerOperatrice } from "@/lib/chatbot/stats";

export async function signerPourOrganisation(texte: string): Promise<string> {
  const org = await getOrgId();
  if (org === ORG_OPERATEUR_ID) return signerOperatrice(texte);
  const identite = await getIdentite(org);
  return signerAvec(texte, identite.nom);
}
