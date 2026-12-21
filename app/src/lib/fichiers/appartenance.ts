import { prismaPlateforme } from "@/lib/prisma";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

/**
 * Appartenance d'un fichier téléversé à une organisation (étape 7 R7, T7.10), pour les routes qui
 * servent un fichier PAR SON NOM (/api/files-raw/<nom>) : c'est la LIGNE en base qui référence le nom
 * qui donne l'organisation. Lecture de plateforme (SQL brut, toutes organisations), nom paramétré.
 * Colonnes couvertes : Document.cheminFichier, Quote.pdfCustomPath / signaturePath,
 * EntentePartenaire.signaturePath, SupplierPriceRequest.fichier, TimeClockEntry.clockInPhoto /
 * clockOutPhoto, SousTraitantMessage.piecesJointes[].fichier.
 */
export async function organisationsDuFichier(nom: string): Promise<string[]> {
  if (!nom) return [];
  const lignes = await prismaPlateforme.$queryRaw<{ organizationId: string }[]>`
    SELECT "organizationId" FROM "Document" WHERE "cheminFichier" = ${nom}
    UNION SELECT "organizationId" FROM "Quote" WHERE "pdfCustomPath" = ${nom} OR "signaturePath" = ${nom}
    UNION SELECT "organizationId" FROM "EntentePartenaire" WHERE "signaturePath" = ${nom}
    UNION SELECT "organizationId" FROM "SupplierPriceRequest" WHERE "fichier" = ${nom}
    UNION SELECT "organizationId" FROM "TimeClockEntry" WHERE "clockInPhoto" = ${nom} OR "clockOutPhoto" = ${nom}
    UNION SELECT "organizationId" FROM "SousTraitantMessage"
           WHERE "piecesJointes" @> jsonb_build_array(jsonb_build_object('fichier', ${nom}::text))`;
  return lignes.map((l) => l.organizationId);
}

/**
 * Décision pure. Le fichier est servi si une ligne de l'organisation active le référence. Aucune
 * ligne connue : servi SEULEMENT dans l'organisation opératrice (comportement d'avant pour Exemple : la
 * route servait tout nom à toute session ; ses fichiers historiques ne sont pas tous dans les
 * colonnes couvertes). Référencé uniquement par d'autres organisations : refusé.
 */
export function accesFichierPermis(organisationsDuNom: string[], orgActive: string): boolean {
  if (organisationsDuNom.includes(orgActive)) return true;
  return organisationsDuNom.length === 0 && orgActive === ORG_OPERATEUR_ID;
}
