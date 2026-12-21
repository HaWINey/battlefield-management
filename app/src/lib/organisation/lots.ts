/**
 * Découpage de la migration multi-entreprise (étape 7, T7.1 → T7.6). Source unique pour
 * scripts/list-unscoped-models.ts et pour le test R2 (lots.test.ts) : chaque modèle du schéma est
 * SOIT dans ORG_SCOPED_MODELS, SOIT hors organisation (raison écrite), SOIT dans un lot à faire.
 * Un nouveau modèle absent des trois fait échouer le build.
 */

/** Modèles qui restent HORS organisation (plateforme ou identité). Voir docs/plan/DECISIONS.md, T7.1. */
export const HORS_ORGANISATION: Record<string, string> = {
  Organization: "racine",
  Membership: "lien utilisateur ↔ organisation (porte organizationId, lu par utilisateur)",
  User: "un utilisateur peut appartenir à plusieurs organisations (Membership)",
  UserTwoFactor: "rattaché à l'utilisateur",
  LoginEvent: "journal de connexion de l'utilisateur (avant le choix de l'organisation)",
  LimiteCompteur: "limite de débit par IP / courriel (plateforme)",
  WaitlistEntry: "liste d'attente de la bêta (plateforme, module 13)",
  ProductListing: "catalogue commun des quincailleries (module 13 R11) ; VendorPrice et les liens vers les matériaux (MaterialProductLink) sont par organisation",
  IndicePrix: "indice public des prix de la construction (Statistique Canada), saisi par la plateforme chaque trimestre ; lu par l'import de l'historique de chaque organisation (lot H4)",
  Plan: "plans d'accès de la plateforme (module 13 §4) ; les surcharges par entreprise sont dans OrganizationEntitlement",
  AccountTemplate: "modèle de plan comptable de la plateforme, copié à la création d'une organisation (T7.9, R6)",
  PlatformAccessLog: "journal immuable de la console de la plateforme (module 13 R5) ; entreprise visée = orgCibleId",
  PlatformSession: "session Conformité (R5) ou support (R16) du personnel de la plateforme",
  Annonce: "annonce de la plateforme (module 13 §3.6), toutes les entreprises ou une seule (orgCibleId)",
  // Porte-à-porte, plan 18 (migration 20261121100000_porte_a_porte) : référentiels PUBLICS partagés (données ouvertes)
  AdresseRef: "Référentiel québécois des adresses + rôle d'évaluation (données publiques, plateforme, aucun nom)",
  PermisVille: "permis délivrés par la Ville de Québec (données ouvertes, plateforme)",
  ReglementMunicipal: "règles de sollicitation par municipalité (plateforme)",
  ImportReferentiel: "journal des imports de référentiels publics (plateforme)",
};

export interface Lot {
  code: string;
  ticket: string;
  nom: string;
  modeles: string[];
}

/** Lots À FAIRE, dans l'ordre proposé (du moins risqué au plus risqué). */
export const LOTS_A_FAIRE: Lot[] = [];

/** Lots faits (pour le rapport du script). */
export const LOTS_FAITS: Lot[] = [
  { code: "L1", ticket: "T7.6 (avancé)", nom: "Chat interne et pastilles", modeles: ["ChatCanal", "ChatMembre", "ChatMessage", "ChatPieceJointe", "ChatReaction", "ChatMention", "VueSection"] },
  {
    code: "L2", ticket: "T7.5", nom: "Flotte, achats, catalogue d'estimation",
    modeles: ["Vehicle", "Vendor", "PurchaseOrder", "POLineItem", "Material", "VendorPrice", "VendorDeliveryRule", "SupplierPriceRequest", "EquipmentType", "WorkTask", "WorkTaskEquipment", "TaskProductivityObservation", "Assembly", "AssemblyLine", "EstimateFactor", "EstimateConstant", "PricingPolicy"],
  },
  {
    code: "L3", ticket: "T7.2", nom: "Comptabilité",
    modeles: ["Account", "TaxCode", "JournalEntry", "JournalLine", "AcctSequence", "Invoice", "InvoiceLine", "Payment", "Bill", "BillLine", "Expense", "RecurringExpense", "FixedAsset", "PeriodClosing", "BankAccount", "BankTransaction"],
  },
  {
    code: "L4", ticket: "T7.4", nom: "Projets, terrain, documents, sous-traitants",
    modeles: ["Project", "ScheduleTask", "TaskDependency", "Resource", "TaskAssignment", "ScheduleBaseline", "Todo", "TodoAssignation", "Reminder", "DailyLog", "TimeClockEntry", "TimeClockBreak", "ChangeOrder", "CostCode", "BudgetItem", "PunchListItem", "Folder", "FolderShare", "Document", "PartageFichier", "SousTraitant", "SousTraitantMessage", "PrixSousTraitant", "AttributionSousTraitant", "DeclarationAvancement", "ConformiteSousTraitant", "SignalementChantier", "SignalementMessage", "JetonActivation"],
  },
  {
    code: "L5", ticket: "T7.3", nom: "CRM, leads, soumissions, marketing",
    modeles: ["Client", "Contact", "Lead", "LeadMessage", "Activity", "Appointment", "AvailabilityRule", "EvenementAgenda", "EvenementParticipant", "Soumission", "Quote", "QuoteLineItem", "Estimate", "EstimateOption", "EstimateLine", "FichePiece", "MurPiece", "ElementPiece", "VariantePiece", "VarianteMurRetire", "VarianteElementRetire", "Campagne", "CampagneDestinataire", "CampagneEvenement", "Infolettre", "LeadEntreprise", "ScrapeRun", "PermisSignal", "Referrer", "ReferrerMessage", "EntentePartenaire", "AdInsight", "ContentPost", "SiteVue", "VisualiseurRendu", "VisualiseurDepense"],
  },
  {
    code: "L6", ticket: "T7.6 / T7.10", nom: "Infrastructure transversale (réglages, jobs, journal, approbations, push)",
    modeles: ["AppSetting", "ScheduledJob", "AuditLog", "ActionEnAttente", "PushAbonnement"],
  },
];
