/**
 * Nom de l'entreprise affiché dans le portail (gabarit, messages). SEUL point d'accès du portail aux paramètres de
 * l'entreprise (lecture d'OrganizationSettings par getIdentite) — exception documentée dans sources.test.ts.
 */
import { getIdentite } from "@/lib/organisation/parametres";
import { themeOrganisation, type ThemeOrganisation } from "@/lib/marque/theme";
import { lirePolice } from "@/lib/marque/polices";

/**
 * `orgId` : organisation du compte ou de la ligne (lib/portail/organisation.ts, lien d'activation) ; sans lui,
 * organisation active (posée par dansPortail). Le portail n'a pas de session CRM : jamais l'opératrice par repli.
 */
export async function nomEntreprise(orgId?: string): Promise<string> {
  return (await getIdentite(orgId)).nom;
}

/** Nom court de l'entreprise dans les libellés (« à vérifier par Exemple ») : opératrice → « Exemple » (inchangé) ; sinon son nom. */
export async function nomCourtEntreprise(orgId?: string): Promise<string> {
  const i = await getIdentite(orgId);
  return i.marque.operatrice ? "Exemple" : i.nom;
}

/** Thème de l'organisation (module 13 R19) : couleurs et polices de sa marque ; opératrice → aucun (inchangé). */
export async function themeEntreprise(orgId?: string): Promise<ThemeOrganisation> {
  const m = (await getIdentite(orgId)).marque;
  const titres = lirePolice(m.policeTitres);
  return themeOrganisation(m, (doc) => `/api/marque/${m.organisationId}/${titres?.type === "fichier" && titres.documentId === doc ? "police-titres" : "police-texte"}?v=${doc}`);
}
