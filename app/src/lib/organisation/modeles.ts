import type { Prisma } from "@prisma/client";

/**
 * Modèles scopés par organisation et garde du client Prisma (étape 7 R2). Module SANS import de
 * lib/prisma (lib/prisma l'importe pour poser la garde : pas de cycle).
 *
 * Un modèle de ORG_SCOPED_MODELS ne se lit et ne s'écrit QU'avec une organisation explicite :
 * where.organizationId (lecture, mise à jour, suppression) ou data.organizationId (création), une
 * chaîne non vide. prismaPourOrg(db, orgId) les ajoute ; sans eux, la garde (middleware de
 * lib/prisma) lève ContexteOrganisationManquant avant toute requête SQL.
 */
export const ORG_SCOPED_MODELS = [
  // Étape 0
  "FeatureFlag",
  "OrganizationSettings",
  // Module 13 §7 (T13.7) : image de marque (migration 20261117120000_brand_kit)
  "BrandKit",
  // Étape 7, lot 1 : chat interne et pastilles (migration 20261116..._org_lot1_chat)
  "ChatCanal",
  "ChatMembre",
  "ChatMessage",
  "ChatPieceJointe",
  "ChatReaction",
  "ChatMention",
  "VueSection",
  // Étape 7, lot 2 : flotte, achats, fournisseurs, catalogue d'estimation (migration 20261116140000_org_lot2_flotte_estimation)
  "Vehicle",
  "Vendor",
  "PurchaseOrder",
  "POLineItem",
  "Material",
  "VendorPrice",
  "VendorDeliveryRule",
  "SupplierPriceRequest",
  "EquipmentType",
  "WorkTask",
  "WorkTaskEquipment",
  "TaskProductivityObservation",
  "Assembly",
  "AssemblyLine",
  "EstimateFactor",
  "EstimateConstant",
  "PricingPolicy",
  // Étape 7, lot 3 : comptabilité (migration 20261116150000_org_lot3_comptabilite)
  "Account",
  "TaxCode",
  "JournalEntry",
  "JournalLine",
  "AcctSequence",
  "Invoice",
  "InvoiceLine",
  "Payment",
  "Bill",
  "BillLine",
  "Expense",
  "RecurringExpense",
  "FixedAsset",
  "PeriodClosing",
  "BankAccount",
  "BankTransaction",
  // Étape 7, lot 4 : projets, terrain, documents, sous-traitants (migration 20261116160000_org_lot4_projets_terrain)
  "Project",
  "ScheduleTask",
  "TaskDependency",
  "Resource",
  "TaskAssignment",
  "ScheduleBaseline",
  "Todo",
  "TodoAssignation",
  "Reminder",
  "DailyLog",
  "TimeClockEntry",
  "TimeClockBreak",
  "ChangeOrder",
  "CostCode",
  "BudgetItem",
  "PunchListItem",
  "Folder",
  "FolderShare",
  "Document",
  "PartageFichier",
  "SousTraitant",
  "SousTraitantMessage",
  "PrixSousTraitant",
  "AttributionSousTraitant",
  "DeclarationAvancement",
  "ConformiteSousTraitant",
  "SignalementChantier",
  "SignalementMessage",
  "JetonActivation",
  // Étape 7, lot 5 : CRM, leads, soumissions, marketing (migration 20261116170000_org_lot5_crm_marketing)
  "Client",
  "Contact",
  "Lead",
  "LeadMessage",
  "Activity",
  "Appointment",
  "AvailabilityRule",
  "EvenementAgenda",
  "EvenementParticipant",
  "Soumission",
  "Quote",
  "QuoteLineItem",
  "Estimate",
  "EstimateOption",
  "EstimateLine",
  "FichePiece",
  "PlancheMateriaux",
  "BlocMateriaux",
  // Configurateur 3D client (docs/configurateur/PLAN.md)
  "Configurateur",
  "ConfigurateurVersion",
  "ConfigurateurNote",
  "ConfigurateurPartage",
  "ConfigurateurChoix",
  "ConfigurateurGabarit",
  "ConfigurateurSignature",
  "FiniCatalogue",
  "FabricantArmoires",
  "FabricantModule",
  "FabricantAccessoire",
  "DemandeFabricant",
  // Module Camions et santé-sécurité (migration 20261211050547_flotte_sst)
  "VehicleMaintenance",
  "VehicleInspection",
  "VehicleAccident",
  "RegistreSst",
  "RegistreSstNote",
  "EnqueteSst",
  // Cloche des notifications (migration cloche_notifications)
  "Notification",
  "DemandePrixProjet",
  "ReponsePrixProjet",
  "MurPiece",
  "MesurePrise",
  "OutilMesure",
  "PlanMaison",
  "PiecePlanMaison",
  "GabaritPiece",
  "ControleInstallation",
  "ControlePiece",
  "ElementPiece",
  "VariantePiece",
  "VarianteMurRetire",
  "VarianteElementRetire",
  "Campagne",
  "CampagneDestinataire",
  "CampagneEvenement",
  "Infolettre",
  "LeadEntreprise",
  "ScrapeRun",
  "PermisSignal",
  "Referrer",
  "ReferrerMessage",
  "EntentePartenaire",
  "AdInsight",
  "AdEntity",
  "AdInsightDetail",
  "MetaCapiLog",
  // Lots I3 / I4 : liaisons des comptes pub par accès partenaire (migration 20261120160000_liaisons_pub)
  "LiaisonPub",
  "ContentPost",
  "SiteVue",
  // Plan 21 : lectures de la vidéo de préparation à la rencontre
  "VueVideoRencontre",
  // Vidéothèque (2026-11-30) : vidéos envoyées au client (avant la rencontre, avant / après les travaux)
  "EnvoiVideo",
  "VueSoumission",
  // Plan 22 : contrat d'entreprise et garantie par soumission (migration contrat_garantie)
  "ContratModele",
  "ContratClause",
  "ContratSoumission",
  "GarantieContrat",
  "GarantiePreference",
  "ContratSigne",
  // Après-vente (migration apres_vente) : historique des étapes des leads, demandes de service
  "LeadEtapeChangement",
  "DemandeService",
  "ShoppingItem",
  "ProjectEquipmentNeed",
  "ProjectStartTemplate",
  "ProjectStart",
  "VisualiseurRendu",
  "VisualiseurDepense",
  // Étape 7, lot 6 : infrastructure transversale (migration 20261116190000_org_lot6_infra)
  "AppSetting",
  "ScheduledJob",
  "AuditLog",
  "ActionEnAttente",
  "PushAbonnement",
  // Module 13 R11 : liens produit du catalogue commun ↔ matériau par organisation (migration 20261117020000_liens_produits_par_org)
  "MaterialProductLink",
  // Module 13 T13.3–T13.4 : surcharges d'accès, stockage utilisé, compteurs d'utilisation (migration 20261117110000_plans_quotas)
  "OrganizationEntitlement",
  "StorageUsage",
  "CompteurUsage",
  // Module 13 R17 / R26 : exports d'entreprise, rétroaction (migration 20261117130000_cycle_de_vie)
  "ExportOrganisation",
  "Feedback",
  // Import de l'historique (migration 20261120170000_import_historique)
  "ImportHistorique",
  "DocumentHistorique",
  "PieceHistorique",
  "LigneHistorique",
  "PosteHistorique",
  "ObservationHistorique",
  "PropositionEstimateur",
  "PropositionHistorique",
  "ProvenanceHistorique",
  // Gabarit de soumission propre à l'organisation (migration 20261120230000_historique_gabarits)
  "GabaritSoumissionOrganisation",
  // Porte-à-porte, plan 18 (migration 20261121100000_porte_a_porte)
  "CategorieTravaux",
  "StatutPorte",
  "Porte",
  "Cognage",
  "Territoire",
  "TerritoireAssignation",
  "VendeurPap",
  "QuartPap",
  "PositionVendeur",
  "PermisVendeur",
  "CommissionPap",
  "ObjectifPap",
  "CompetitionPap",
  // L1-01 : garde d'envoi, désabonnements par numéro et par adresse (migration 20261216180000_desabonnement_contact)
  "DesabonnementContact",
  // L2A-37 : touches des leads, attribution des pubs par contact (migration 20261216200000_lead_touche)
  "LeadTouche",
  // L4-06 : boîte « À répondre », fils marqués traités (migration 20261216233000_message_traite)
  "MessageTraite",
  // L7-08 : dépenses marketing saisies à la main, page Rendement (migration 20261217100000_depense_marketing)
  "DepenseMarketing",
  // Scanner de factures : file des reçus à lire et à valider (migration 20261217200000_scan_recus)
  "RecuScan",
  // API publique /api/v1 : clés d'API des administrateurs (migration 20261219200000_cles_api)
  "CleApi",
  // Vague 18 : planches de widgets (migration 20261219150000_planche_widgets)
  "PlancheWidgets",
  // Vague 18 : liens de widgets pour l'écran d'accueil du téléphone (migration 20261219160000_jeton_widget)
  "JetonWidget",
  // Lot 8 (L8-02) : feuille de sélections des projets (migration 20261220120000_selections_projet)
  "SelectionProjet",
  // Audit 2e organisation, lot 11 : canaux entrants par compagnie (migration 20261221110000_canaux_entrants)
  "CanalEntrant",
  // Vague 21 (L9-07) : feuilles de temps d'équipe (migration 20261221120000_feuille_equipe)
  "FeuilleEquipe",
  "FeuilleEquipeLigne",
  "ReleveCompteur",
  // Vague 22 (L5-08) : tablettes de pointage appairées (migration 20261222140000_appareil_kiosque)
  "AppareilKiosque",
  // Vague 22 (L9-10, L9-09) : conditions du début des travaux, billets de transport (migration 20261222130000_conditions_billets)
  "ConditionDebut",
  "BilletTransport",
] as const satisfies readonly Prisma.ModelName[];

export class ContexteOrganisationManquant extends Error {
  constructor(modele: string, operation: string) {
    super(`Requête ${modele}.${operation} sans organisation : utiliser prismaPourOrg(orgId).`);
    this.name = "ContexteOrganisationManquant";
  }
}

export const estModeleScope = (modele: string | undefined): boolean => !!modele && (ORG_SCOPED_MODELS as readonly string[]).includes(modele);

const OPS_WHERE = new Set(["findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy", "updateMany", "deleteMany", "findUnique", "findUniqueOrThrow", "update", "delete", "upsert"]);
const OPS_DATA = new Set(["create", "createMany", "createManyAndReturn"]);

const aOrg = (o: unknown): boolean => {
  const v = (o as { organizationId?: unknown } | null | undefined)?.organizationId;
  return typeof v === "string" && v.length > 0;
};

/**
 * Fonction pure : vrai si l'opération porte une organisation explicite. Une opération inconnue sur
 * un modèle scopé est refusée (jamais de trou par défaut).
 */
export function contextePresent(operation: string, args: Record<string, unknown> | undefined): boolean {
  const a = args ?? {};
  if (operation === "upsert") return aOrg(a.where) && aOrg(a.create);
  if (OPS_WHERE.has(operation)) return aOrg(a.where);
  if (OPS_DATA.has(operation)) return Array.isArray(a.data) ? a.data.length === 0 || a.data.every(aOrg) : aOrg(a.data);
  return false;
}

/** Lève ContexteOrganisationManquant si un modèle scopé est interrogé sans organisation. */
export function verifierContexte(modele: string | undefined, operation: string, args: unknown): void {
  if (!estModeleScope(modele)) return;
  if (!contextePresent(operation, args as Record<string, unknown> | undefined)) throw new ContexteOrganisationManquant(modele!, operation);
}
