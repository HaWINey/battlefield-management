import type { PrismaClient } from "@prisma/client";
import { prismaPourOrg } from "./contexte";
import { ORG_OPERATEUR_ID } from "./parametres";
import { MARKUP, REPAS_JOUR, TAUX_HORAIRE } from "@/lib/soumission-pricing";

/**
 * Catalogue d'estimation de DÉPART d'une nouvelle organisation (module 13 R13, étape 7 lot 2). Décision de l'admin
 * (2026-11-17) : une nouvelle entreprise ne reçoit AUCUNE donnée de Exemple, pas même la structure de son catalogue
 * (matériaux, dont Pavé Sélect, tâches, équipements, recettes, facteurs, constantes). Elle part VIDE et bâtit son
 * catalogue elle-même. Seule une politique de prix GÉNÉRIQUE (valeurs par défaut du code, aucune valeur de Exemple) est
 * créée par type de soumission, parce que chargerCatalogue en exige une active.
 * Appelé par creerOrganisation dans SA transaction. Rien n'est lu ni modifié chez l'opératrice.
 */

/**
 * Politique de prix générique (valeurs par défaut du code, lib/soumission-pricing.ts) — À FAIRE VALIDER PAR ADMIN.
 * Montants propres à une entreprise (frais fixes, mobilisation, minimum, coût au km) : 0 / vide, à saisir par l'entreprise.
 */
export const POLITIQUE_GENERIQUE = {
  tauxHoraireCout: TAUX_HORAIRE,
  tauxHoraireVendu: null,
  repasParPersonneJour: REPAS_JOUR,
  fraisFixesParJour: [] as { nom: string; parJour: number }[],
  markupMateriaux: MARKUP,
  markupEquipement: MARKUP,
  markupSousTraitance: MARKUP,
  markupMainOeuvre: MARKUP,
  margeBruteMinPct: 0,
  contingenceDefautPct: 0,
  mobilisationForfait: 0,
  prixMinimumProjet: 0,
  arrondi: 1,
  acomptePct: 0,
  rayonInclusKm: 0,
  coutKmCamion: 0,
} as const;

/** Types de soumission qui reçoivent toujours une politique (chargerCatalogue en exige une active). */
export const TYPES_SOUMISSION_DEPART = ["EXTERIEUR", "RENOVATION_INTERIEURE"] as const;

export interface BilanCatalogue {
  materiaux: number;
  equipements: number;
  taches: number;
  equipementsTaches: number;
  assemblages: number;
  lignes: number;
  facteurs: number;
  constantes: number;
  politiques: number;
}

export async function copierCatalogueDepart(tx: PrismaClient, organizationId: string): Promise<BilanCatalogue> {
  if (organizationId === ORG_OPERATEUR_ID) throw new Error("Catalogue de départ : jamais pour l'organisation opératrice.");
  const d = prismaPourOrg(tx, organizationId);
  const aujourdhui = new Date(new Date().toISOString().slice(0, 10));
  await d.pricingPolicy.createMany({
    data: TYPES_SOUMISSION_DEPART.map((typeSoumission) => ({
      organizationId, typeSoumission, ...POLITIQUE_GENERIQUE, fraisFixesParJour: [...POLITIQUE_GENERIQUE.fraisFixesParJour],
      heuresParJour: 8, tailleEquipeMax: 3, fraisFixesAvecMarkup: true, valideDu: aujourdhui, actif: true,
    })),
  });
  return { materiaux: 0, equipements: 0, taches: 0, equipementsTaches: 0, assemblages: 0, lignes: 0, facteurs: 0, constantes: 0, politiques: TYPES_SOUMISSION_DEPART.length };
}
