import { notFound } from "next/navigation";
import { avecOrganisation } from "./contexte";
import { orgDeLigne, type Cle, type Table } from "./ligne";
import { getIdentite } from "./parametres";
import { exigerOrganisationDisponible, organisationDisponible } from "./statut";
import type { Identite } from "./identite";

/**
 * Pages PUBLIQUES qui montrent l'identité de l'entreprise (partenaires, vidéos, titres d'onglet) — audit 2e
 * organisation, constat M3 : l'organisation est celle de la LIGNE, jamais l'opératrice par défaut, jamais d'erreur 500.
 */

/**
 * Identité de l'organisation d'une ligne, pour generateMetadata (qui tourne HORS du avecOrganisation de la page).
 * Lien non valide, ligne inconnue, paramètres illisibles → null : l'appelant met un titre neutre (sans nom).
 */
export async function identiteDeLigne<T extends Table>(table: T, colonne: Cle<T>, valeur: string, lienValide = true): Promise<Identite | null> {
  if (!lienValide) return null;
  try {
    const orgId = await orgDeLigne(table, colonne, valeur);
    return orgId ? await getIdentite(orgId) : null;
  } catch {
    return null;
  }
}

/**
 * Page publique exécutée dans l'organisation de la ligne. Ligne INCONNUE → notFound() : page « Introuvable » neutre
 * (not-found.tsx, sans organisation connue), au lieu de dansOrgDeLigne qui la rend dans l'opératrice. Entreprise
 * suspendue ou fermée → siIndisponible (sinon OrganisationIndisponible), comme dansOrgDeLigne.
 */
export async function pageDeLigne<T extends Table, R, S = R>(
  table: T,
  colonne: Cle<T>,
  valeur: string,
  fn: () => Promise<R>,
  siIndisponible?: () => S | Promise<S>,
): Promise<R | S> {
  const orgId = await orgDeLigne(table, colonne, valeur);
  if (!orgId) notFound();
  if (!(await organisationDisponible(orgId))) {
    if (siIndisponible) return siIndisponible();
    await exigerOrganisationDisponible(orgId);
  }
  return avecOrganisation(orgId, fn);
}
