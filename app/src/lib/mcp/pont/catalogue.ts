/**
 * Catalogue du pont MCP (plan 18) : toutes les actions du CRM pilotables par Claude. Refus par défaut : ce qui
 * n'est pas ici n'est pas pilotable. Noms uniques et outils dédiés uniques : vérifiés par catalogue.test.ts.
 */
import type { ActionMcp } from "./types";
import { ACTIONS_LEADS } from "./modules/leads";
import { ACTIONS_CONVERSATIONS } from "./modules/conversations";
import { ACTIONS_AGENDA } from "./modules/agenda";
import { ACTIONS_TACHES } from "./modules/taches";
import { ACTIONS_CLIENTS } from "./modules/clients";
import { ACTIONS_PROJETS } from "./modules/projets";
import { ACTIONS_PROJETS_LISTE } from "./modules/projets_liste";
import { ACTIONS_PROJETS_FUSION } from "./modules/projets_fusion";
import { ACTIONS_PROJETS_PROJECTION } from "./modules/projets_projection";
import { ACTIONS_BONS_COMMANDE } from "./modules/bons_commande";
import { ACTIONS_SELECTIONS } from "./modules/selections";
import { ACTIONS_GANTT } from "./modules/gantt";
import { ACTIONS_DEMARRAGE_PROJET } from "./modules/demarrage_projet";
import { ACTIONS_TERRAIN_PROJET } from "./modules/terrain_projet";
import { ACTIONS_PRIX_PROJET, ACTIONS_SOUS_TRAITANTS } from "./modules/sous_traitants";
import { ACTIONS_POINTAGE } from "./modules/pointage";
import { ACTIONS_FEUILLE_EQUIPE } from "./modules/feuille_equipe";
import { ACTIONS_CONDITIONS_BILLETS } from "./modules/conditions_billets";
import { ACTIONS_EQUIPE } from "./modules/equipe";
import { ACTIONS_DEVIS } from "./modules/devis";
import { ACTIONS_DEVIS_PROJET } from "./modules/devis_projet";
import { ACTIONS_SOUMISSION_PDF } from "./modules/soumission_pdf";
import { ACTIONS_ESTIMATEUR } from "./modules/estimateur";
import { ACTIONS_FICHES } from "./modules/fiches";
import { ACTIONS_FICHES_RELEVE } from "./modules/fiches_releve";
import { ACTIONS_CONFIGURATEUR } from "./modules/configurateur";
import { ACTIONS_COMPTABILITE } from "./modules/comptabilite";
import { ACTIONS_COMPTABILITE_OPERATIONS } from "./modules/comptabilite_operations";
import { ACTIONS_CAMPAGNES } from "./modules/campagnes";
import { ACTIONS_INFOLETTRE } from "./modules/infolettre";
import { ACTIONS_REFERENCEMENT } from "./modules/referencement";
import { ACTIONS_PROSPECTION } from "./modules/prospection";
import { ACTIONS_FOURNISSEURS } from "./modules/fournisseurs";
import { ACTIONS_MARKETING } from "./modules/marketing";
import { ACTIONS_DOCUMENTS } from "./modules/documents";
import { ACTIONS_SCANNER } from "./modules/scanner";
import { ACTIONS_SCANNER_PRIX } from "./modules/scanner_prix";
import { ACTIONS_SCANNER_COURRIEL } from "./modules/scanner_courriel";
import { ACTIONS_ENTREPRISE } from "./modules/entreprise";
import { ACTIONS_PAP } from "./modules/pap";
import { ACTIONS_PAP_GESTION_F } from "./modules/pap_gestion_f";
import { ACTIONS_PAP_GESTION_F_AGENDA } from "./modules/pap_gestion_f_agenda";
import { ACTIONS_VIREMENTS_CLIENTS } from "./modules/virements_clients";
import { ACTIONS_CLIENT_PROJET } from "./modules/client_projet";
import { ACTIONS_SANTE_PROJETS } from "./modules/sante_projets";
import { ACTIONS_RENDUS } from "./modules/rendus";
import { ACTIONS_CONTRAT } from "./modules/contrat";
import { ACTIONS_SERVICE } from "./modules/service";
import { ACTIONS_TABLEAU_BORD } from "./modules/tableau_bord";
import { ACTIONS_FLOTTE } from "./modules/flotte";
import { ACTIONS_FLOTTE_INSPECTION } from "./modules/flotte_inspection";
import { ACTIONS_FLOTTE_ACCIDENT } from "./modules/flotte_accident";
import { ACTIONS_SST } from "./modules/sst";
import { ACTIONS_NOTIFICATIONS } from "./modules/notifications";
import { ACTIONS_SIGNATURE } from "./modules/signature";
import { ACTIONS_DOUBLONS } from "./modules/doublons";
import { ACTIONS_RECHERCHE } from "./modules/recherche";
import { ACTIONS_RENDEMENT } from "./modules/rendement";
import { ACTIONS_RENDEMENT_SEMAINE } from "./modules/rendement_semaine";
import { ACTIONS_TERRASSEMENT } from "./modules/terrassement";
import { ACTIONS_WIDGETS } from "./modules/widgets";
import { ACTIONS_WIDGETS_JETONS } from "./modules/widgets_jetons";
import { ACTIONS_KIOSQUE } from "./modules/kiosque";

export const CATALOGUE: ActionMcp[] = [
  ...ACTIONS_LEADS,
  ...ACTIONS_CONVERSATIONS,
  ...ACTIONS_AGENDA,
  ...ACTIONS_TACHES,
  ...ACTIONS_CLIENTS,
  ...ACTIONS_PROJETS,
  ...ACTIONS_PROJETS_LISTE,
  ...ACTIONS_PROJETS_FUSION,
  ...ACTIONS_PROJETS_PROJECTION,
  ...ACTIONS_BONS_COMMANDE,
  ...ACTIONS_SELECTIONS,
  ...ACTIONS_GANTT,
  ...ACTIONS_DEMARRAGE_PROJET,
  ...ACTIONS_TERRAIN_PROJET,
  ...ACTIONS_SOUS_TRAITANTS,
  ...ACTIONS_PRIX_PROJET,
  ...ACTIONS_POINTAGE,
  ...ACTIONS_FEUILLE_EQUIPE,
  ...ACTIONS_CONDITIONS_BILLETS,
  ...ACTIONS_EQUIPE,
  ...ACTIONS_DEVIS,
  ...ACTIONS_DEVIS_PROJET,
  ...ACTIONS_SOUMISSION_PDF,
  ...ACTIONS_ESTIMATEUR,
  ...ACTIONS_FICHES,
  ...ACTIONS_FICHES_RELEVE,
  ...ACTIONS_CONFIGURATEUR,
  ...ACTIONS_COMPTABILITE,
  ...ACTIONS_COMPTABILITE_OPERATIONS,
  ...ACTIONS_CAMPAGNES,
  ...ACTIONS_INFOLETTRE,
  ...ACTIONS_REFERENCEMENT,
  ...ACTIONS_PROSPECTION,
  ...ACTIONS_FOURNISSEURS,
  ...ACTIONS_MARKETING,
  ...ACTIONS_DOCUMENTS,
  ...ACTIONS_SCANNER,
  ...ACTIONS_SCANNER_PRIX,
  ...ACTIONS_SCANNER_COURRIEL,
  ...ACTIONS_ENTREPRISE,
  ...ACTIONS_PAP,
  ...ACTIONS_PAP_GESTION_F,
  ...ACTIONS_PAP_GESTION_F_AGENDA,
  ...ACTIONS_VIREMENTS_CLIENTS,
  ...ACTIONS_CLIENT_PROJET,
  ...ACTIONS_SANTE_PROJETS,
  ...ACTIONS_RENDUS,
  ...ACTIONS_CONTRAT,
  ...ACTIONS_SERVICE,
  ...ACTIONS_SIGNATURE,
  ...ACTIONS_DOUBLONS,
  ...ACTIONS_TABLEAU_BORD,
  ...ACTIONS_FLOTTE,
  ...ACTIONS_FLOTTE_INSPECTION,
  ...ACTIONS_FLOTTE_ACCIDENT,
  ...ACTIONS_SST,
  ...ACTIONS_NOTIFICATIONS,
  ...ACTIONS_RECHERCHE,
  ...ACTIONS_RENDEMENT,
  ...ACTIONS_RENDEMENT_SEMAINE,
  ...ACTIONS_TERRASSEMENT,
  ...ACTIONS_WIDGETS,
  ...ACTIONS_WIDGETS_JETONS,
  ...ACTIONS_KIOSQUE,
];

export const CATALOGUE_PAR_NOM: ReadonlyMap<string, ActionMcp> = new Map(CATALOGUE.map((a) => [a.nom, a]));
