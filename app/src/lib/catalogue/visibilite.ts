import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

/**
 * Catalogue commun des fournisseurs (ProductListing, table de la plateforme) : il a été bâti par Exemple (site Patrick Morin,
 * liste de prix Pavé Sélect de son compte pro). Décision de l'admin (2026-11-17) : aucune donnée de Exemple chez une autre
 * entreprise → réservé à l'organisation opératrice (recherche, suggestions, liens produit ↔ matériau).
 */
export const catalogueCommunVisible = (orgId: string): boolean => orgId === ORG_OPERATEUR_ID;
export const ERREUR_CATALOGUE_COMMUN = "Le catalogue des fournisseurs n'est pas offert à votre entreprise.";

/**
 * L2A-43 : filtre de la page /catalogue. Opératrice : tout le catalogue commun (inchangé). Autre entreprise : seulement
 * les produits de SES fournisseurs (listes qu'elle a importées elle-même), jamais le catalogue ni les prix de compte pro
 * de Exemple. Fonction pure : `vendorIdsOrg` = ids des Vendor de l'organisation (lus par prismaOrg).
 */
export function filtreCatalogueOrg(orgId: string, vendorIdsOrg: string[]): { vendorId?: { in: string[] } } {
  return catalogueCommunVisible(orgId) ? {} : { vendorId: { in: vendorIdsOrg } };
}
