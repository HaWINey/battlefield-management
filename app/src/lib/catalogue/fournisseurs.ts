/**
 * Fournisseurs du CATALOGUE COMMUN (ProductListing, table de la plateforme, module 13 R11).
 *
 * `ProductListing.vendorId` pointe vers le `Vendor` de l'organisation qui a importé le catalogue (Exemple : Patrick Morin,
 * Pavé Sélect…). Sous RLS (rôle crm_app), une autre organisation ne voit pas ces Vendor : un `include: { vendor }` depuis
 * un produit échouerait (« relation requise nulle ») et un filtre `vendor: { actif }` ne trouverait rien. On lit donc
 * SEULEMENT le nom et l'état actif des fournisseurs qui ont des produits au catalogue, par le client de la plateforme
 * (volontairement toutes les organisations, comme le catalogue lui-même). Pour Exemple : mêmes lignes qu'avant.
 */
import { prismaPlateforme } from "@/lib/prisma";

export interface FournisseurCatalogue {
  nom: string;
  actif: boolean;
}

/** Fournisseurs ayant au moins un produit au catalogue commun : id → { nom, actif }. */
export async function fournisseursDuCatalogue(): Promise<Map<string, FournisseurCatalogue>> {
  const rows = await prismaPlateforme.$queryRaw<{ id: string; nom: string; actif: boolean }[]>`
    SELECT v."id", v."nom", v."actif" FROM "Vendor" v
    WHERE EXISTS (SELECT 1 FROM "ProductListing" p WHERE p."vendorId" = v."id")`;
  return new Map(rows.map((r) => [r.id, { nom: r.nom, actif: r.actif }]));
}

/** Ids des fournisseurs ACTIFS du catalogue (équivalent du filtre `vendor: { actif: true }` d'un produit). */
export const idsActifs = (f: Map<string, FournisseurCatalogue>): string[] => [...f].filter(([, v]) => v.actif).map(([id]) => id);
