/**
 * Catalogue des FONCTIONS (entitlements) et des LIMITES de la plateforme — module 13 §4–§5 (T13.3, T13.4).
 * Module PUR (aucun accès à la base) : importable partout, y compris par des composants client et les tests.
 *
 * Correspondance avec l'application (inventaire réel, 2026-11-17) : chaque fonction déclare les pages, préfixes
 * d'API, domaines d'actions serveur, outils MCP, types de jobs et outils IA qu'elle couvre. La vérification
 * serveur s'appuie sur ces tables (lib/acces/droits.ts) ; les tests (fonctions.test.ts) vérifient que chaque
 * page déclarée a bien son layout gardé et chaque route d'API sa garde. Inventaire commenté : DECISIONS.md.
 */

export type CategorieFonction =
  | "Base"
  | "Estimation"
  | "Comptabilité"
  | "Terrain"
  | "Clients"
  | "Marketing"
  | "IA"
  | "Scraping"
  | "Avancé";

export interface DefinitionFonction {
  libelle: string;
  description: string;
  categorie: CategorieFonction;
  /** Appels payants (IA, scraping, envois) : coût variable pour la plateforme. */
  coutVariable: boolean;
  /**
   * R7 : désactivée, la fonction garde ses données LISIBLES (pages et API en lecture) ; écritures, jobs et outils
   * MCP refusés. Sans ce drapeau, les pages affichent « Fonction non incluse dans votre accès ».
   */
  lectureSeuleSiDesactive?: boolean;
  /** Pages (préfixes de chemin) — chacune a un layout.tsx avec <GardeFonction cle=…>. */
  pages?: string[];
  /** Préfixes de routes d'API (chacune appelle refusFonction / garderRouteFonction). */
  api?: string[];
  /** Préfixes de noms d'actions serveur (action({ nom })) : « comptabilite » couvre « comptabilite.x ». */
  actions?: string[];
  /** Outils MCP couverts (en plus de la fonction `mcp`, exigée pour tout outil). */
  outilsMcp?: string[];
  /** Types de jobs (lib/jobs/executer.ts). */
  jobs?: string[];
  /** Outils IA (champ `outil` de lib/llm.ts). */
  outilsIa?: string[];
  /** Pas encore construite dans l'application : clé réservée (aucun point de contrôle). */
  aVenir?: boolean;
}

export const FEATURES = {
  // ─── Base ────────────────────────────────────────────────────────────────
  crm: {
    libelle: "CRM",
    description: "Clients, contacts, leads, conversations, agenda et ventes.",
    categorie: "Base", coutVariable: false, lectureSeuleSiDesactive: true,
    // /messages : boîte « À répondre » (L4-06), action messages.marquerTraite.
    pages: ["/clients", "/contacts", "/leads", "/conversations", "/messages", "/file", "/agenda", "/ventes"],
    // Vague 18 : widgets (planche de chacun, /widgets et /m/widgets) — base du CRM, chaque widget garde aussi sa fonction.
    actions: ["clients", "leads", "ventes", "doublons", "messages", "widgets"],
    outilsMcp: ["search_clients", "list_leads", "get_client", "create_lead", "update_lead", "create_client", "update_client", "add_client_note", "dashboard_todo"],
    jobs: ["SUIVI_LEAD", "FILET_SUIVI", "RAPPEL_RDV", "RAPPEL_RDV_CLIENT", "STRUCTURER_LEAD", "NOUVELLES_CLIENT", "ENVOI_PLANIFIE", "ENVOI_VIDEO"],
    // Type de travaux d'un lead (plan 18, T1.6 : lib/leads/categorie.ts), classé par l'IA quand les règles ne tranchent pas.
    outilsIa: ["categorie_lead"],
  },
  soumissions: {
    libelle: "Soumissions",
    description: "Devis, envoi pour signature, suivi des soumissions.",
    categorie: "Base", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/devis"],
    api: ["/api/devis", "/api/export/devis"],
    actions: ["devis", "send-quote"],
    // regenerer_soumission / devis_annuler_brouillon : refont ou annulent une soumission (audit 2e organisation, M7).
    outilsMcp: ["get_quote", "list_quotes", "create_quote_draft", "send_quote", "list_price_items", "regenerer_soumission", "devis_annuler_brouillon"],
    jobs: ["SUIVI_SOUMISSION"],
  },
  projets: {
    libelle: "Projets et planification",
    description: "Projets, Gantt, tâches, notes de chantier.",
    categorie: "Base", coutVariable: false, lectureSeuleSiDesactive: true,
    // /m/rapport, /m/deficiences : pages téléphone du lot 6 (rapport de fin de journée, retouches).
    // /service : après-vente (demandes de service, garanties qui expirent), 2026-12-02.
    pages: ["/projets", "/planification", "/taches", "/m/rapport", "/m/deficiences", "/service"],
    actions: ["projets", "schedule", "taches", "en-route", "terrain-projet", "sante-projets", "suivi-client", "service", "bons", "selections"],
    outilsMcp: ["list_projects", "get_project", "add_project_note", "create_project_todo", "create_project", "update_project"],
    jobs: ["NOTIF_CHANTIER", "PROGRAMME_CHANTIER", "SANTE_PROJETS", "VIDEOS_PROJETS"],
  },
  demarrage_projet: {
    libelle: "Démarrage de projet",
    description: "À la signature : plan du projet (tâches datées, liste d'achat, équipement, tâches administratives) et courriel de confirmation au client.",
    categorie: "Base", coutVariable: false, lectureSeuleSiDesactive: true,
    // Vue magasin de la liste d'achat (téléphone), PDF de la liste par fournisseur, aperçu du courriel de confirmation.
    pages: ["/m/achats"],
    api: ["/api/projets/[id]/liste-achat", "/api/projets/[id]/apercu-courriel"],
    actions: ["demarrage-projet"],
    jobs: ["COURRIEL_CONFIRMATION", "DEPOT_RAPPEL"],
  },
  pointage: {
    libelle: "Pointage et équipe",
    description: "Punch des employés, kiosque, équipe.",
    categorie: "Base", coutVariable: false, lectureSeuleSiDesactive: true,
    // /m/feuille : feuille de temps d'équipe du chantier (L9-07, vague 21), actions « feuille-equipe. ».
    pages: ["/pointage", "/equipe", "/kiosque", "/m/feuille"],
    api: ["/api/timeclock", "/api/export/pointage"],
    actions: ["timeclock", "equipe", "feuille-equipe"],
  },
  documents: {
    libelle: "Fichiers",
    description: "Documents, dossiers, partage de fichiers.",
    categorie: "Base", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/documents"],
    actions: ["documents"],
  },
  chat_interne: {
    libelle: "Chat interne",
    description: "Canaux et messages de l'équipe.",
    categorie: "Base", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/chat"],
    api: ["/api/chat"],
  },
  // ─── Estimation ──────────────────────────────────────────────────────────
  estimateur_v2: {
    libelle: "Estimateur",
    description: "Estimations, bibliothèque (matériaux, tâches, assemblages), calcul des coûts.",
    categorie: "Estimation", coutVariable: false, lectureSeuleSiDesactive: true,
    // /terrassement : calculateur de vrac (L9-03), mêmes rôles que l'estimateur ; pont MCP « terrassement. ».
    pages: ["/estimations", "/terrassement"],
    api: ["/api/estimations"],
    actions: ["estimations", "terrassement"],
    outilsMcp: [
      "assemblages", "estimer", "creer_estimation_brouillon", "generer_soumission", "detail_estimation", "taux_production", "modifier_estimation",
      "calculer_estimation", "materiaux_estimateur", "creer_materiau", "enregistrer_prix_materiau", "enregistrer_tarif_equipement",
      "lier_produit_materiau", "chercher_produits",
    ],
    jobs: ["PRIX_WEB"],
  },
  demandes_prix_fournisseurs: {
    libelle: "Fournisseurs et demandes de prix",
    description: "Fiches fournisseurs, demandes de prix de matériaux, import de listes de prix.",
    categorie: "Estimation", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/fournisseurs"],
    api: ["/api/fournisseurs"],
    actions: ["fournisseurs"],
  },
  demandes_prix_sous_traitants: {
    libelle: "Sous-traitants et demandes de prix",
    description: "Répertoire des sous-traitants, campagne de demande de prix et réponses analysées.",
    categorie: "Estimation", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/sous-traitants"],
    actions: ["sous-traitants"],
    jobs: ["DEMANDE_PRIX_ST", "REPONSE_SOUS_TRAITANT", "PRIX_PROJET"],
    outilsIa: ["sous-traitants"],
  },
  import_historique: {
    libelle: "Historique et calibration",
    description: "Import des anciennes soumissions, factures et rapports de l'entreprise pour construire ou adapter son estimateur.",
    // Décision 4 du plan (lot H3) : retirée après usage = LECTURE SEULE (données, révision et export visibles ; plus
    // d'import, d'analyse ni de correction). Jamais achetée (aucune donnée) : « Fonction non incluse » (layout de la page).
    // La suppression des données (domaine d'actions « historique-donnees ») reste permise dans tous les cas (Loi 25).
    categorie: "Estimation", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/estimations/historique"],
    api: ["/api/historique"],
    actions: ["historique"],
    jobs: ["EXTRACTION_HISTORIQUE"],
    outilsIa: ["historique-extraction", "historique-postes"],
    outilsMcp: ["historique_semblable"],
  },
  // ─── Comptabilité ────────────────────────────────────────────────────────
  comptabilite: {
    libelle: "Comptabilité",
    description: "Factures, dépenses, fournisseurs à payer, rapports, clôture.",
    categorie: "Comptabilité", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/comptabilite"],
    api: ["/api/export/facture"],
    actions: ["comptabilite", "send-invoice", "versements"],
    outilsMcp: [
      "accounting_summary", "list_bills_due", "list_receivables", "list_accounts", "create_expense", "create_supplier_invoice",
      "create_client_invoice", "record_invoice_payment", "update_invoice_date", "void_invoice", "reverse_journal_entry",
    ],
    jobs: ["RAPPEL_PAIEMENT"],
  },
  banque: {
    libelle: "Banque",
    description: "Comptes bancaires, transactions et rapprochement.",
    categorie: "Comptabilité", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/comptabilite/banque"],
    // Virements clients (lib/banque/virements-clients.ts) : virements entrants associés aux clients ; IA en renfort.
    actions: ["virements-clients"],
    jobs: ["VIREMENTS_CLIENTS"],
    outilsIa: ["virements_clients"],
  },
  services_financiers: {
    libelle: "Services financiers (poste local)",
    description: "Banque en direct (portail bancaire), portail de paie et Revenu Québec pilotés par le Chrome du poste local. Interne à l'organisation opératrice, réservé à l'administrateur désigné (COMPTA_CHROME_USER_ID).",
    categorie: "Comptabilité", coutVariable: true,
    pages: ["/comptabilite/connexions"],
    actions: ["compta_chrome"],
  },
  taxes: {
    libelle: "Taxes",
    description: "Déclarations TPS/TVQ (à venir ; les codes de taxes font partie de la comptabilité).",
    categorie: "Comptabilité", coutVariable: false, aVenir: true,
  },
  paie: {
    libelle: "Paie",
    description: "Paie des employés (étape 6, à venir).",
    categorie: "Comptabilité", coutVariable: false, aVenir: true,
  },
  // ─── Terrain ─────────────────────────────────────────────────────────────
  flotte: {
    libelle: "Flotte et équipement",
    description: "Véhicules, coûts de la flotte (étape 2).",
    categorie: "Terrain", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/equipe/vehicules", "/comptabilite/vehicules", "/m/camion", "/m/machine"],
    actions: ["equipe.vehicules", "flotte"],
    jobs: ["FLOTTE"],
  },
  approvisionnement: {
    libelle: "Matériaux et sélections",
    description: "Bons de commande et sélections des clients (étape 3, à venir).",
    categorie: "Terrain", coutVariable: false, aVenir: true,
  },
  fiches: {
    libelle: "Fiches de visite",
    description: "Relevés de pièces, photos, vues 3D.",
    categorie: "Terrain", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/fiches", "/configurateurs"],
    api: ["/api/fiches", "/api/configurateurs"],
    // Configurateur 3D client (app/(app)/configurateurs/actions.ts, connecteur).
    actions: ["configurateur"],
  },
  formulaires: {
    libelle: "Formulaires de chantier",
    description: "Formulaires et inspections (étape 4, à venir).",
    categorie: "Terrain", coutVariable: false, aVenir: true,
  },
  securite: {
    libelle: "Terrain et sécurité",
    description: "Santé-sécurité : registre d'accidents et de premiers secours (CNESST), accidents de véhicule, enquêtes, page En cas d'urgence.",
    categorie: "Terrain", coutVariable: false,
    pages: ["/sante-securite", "/m/sst", "/m/urgence"],
    api: ["/api/sst"],
    actions: ["sst"],
  },
  conformite_quebec: {
    libelle: "Conformité Québec",
    description: "RBQ, CCQ, CNESST (étape 4b, à venir).",
    categorie: "Terrain", coutVariable: false, aVenir: true,
  },
  portail_sous_traitants: {
    libelle: "Portail des sous-traitants",
    description: "Comptes du portail, partage de documents et de tâches avec les sous-traitants.",
    categorie: "Terrain", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/sous-traitants/acces"],
    actions: ["portail"],
  },
  // Plan 18 (docs/plan/18-porte-a-porte.md, T1.2) : interrupteur du module (choix T-F). Désactivée = refusée partout,
  // jamais « lecture seule » (données de terrain sensibles, Loi 25). Exclue de BETA : seule l'opératrice l'a par défaut.
  porte_a_porte: {
    libelle: "Porte-à-porte",
    description: "Prospection de porte en porte : appli terrain des vendeurs, carte des adresses, territoires, RDV d'estimation, commissions.",
    categorie: "Terrain", coutVariable: false,
    pages: ["/terrain", "/porte-a-porte"],
    api: ["/api/pap"],
    actions: ["pap"],
    outilsMcp: ["pap_stats", "pap_territoires", "pap_revisites", "pap_commissions"],
    jobs: ["PAP_PURGE", "PAP_COMMISSIONS_DUES"],
  },
  // ─── Clients ─────────────────────────────────────────────────────────────
  portail_client: {
    libelle: "Portail client",
    description: "Espace du client (étape 5, à venir).",
    categorie: "Clients", coutVariable: false, aVenir: true,
  },
  paiements_en_ligne: {
    libelle: "Paiements en ligne",
    description: "Paiement des factures par le client (étape 5, à venir).",
    categorie: "Clients", coutVariable: false, aVenir: true,
  },
  textos: {
    libelle: "Textos",
    description: "Envoi de textos aux clients et leads (numéro de la plateforme).",
    categorie: "Clients", coutVariable: true,
    jobs: ["SEND_SMS"],
  },
  avis_google: {
    libelle: "Avis Google",
    description: "Demandes d'avis aux clients (à venir).",
    categorie: "Clients", coutVariable: false, aVenir: true,
  },
  // ─── Marketing ───────────────────────────────────────────────────────────
  campagnes_courriel: {
    libelle: "Campagnes courriel",
    description: "Campagnes de courriels et relances.",
    categorie: "Marketing", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/campagnes"],
    actions: ["campagnes"],
    jobs: ["CAMPAGNE"],
  },
  infolettre: {
    libelle: "Infolettre",
    description: "Infolettre hebdomadaire préparée par l'IA.",
    categorie: "Marketing", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/marketing-analyse/infolettre"],
    jobs: ["INFOLETTRE_PREPARER", "INFOLETTRE_ENVOYER"],
    outilsIa: ["infolettre"],
  },
  publications_sociales: {
    libelle: "Publications sociales",
    description: "Planification des publications (Postiz) et calendrier de contenu.",
    categorie: "Marketing", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/publier", "/marketing"],
    actions: ["marketing"],
    // Lot I2 : outils Postiz du connecteur Claude (ouverts à une entreprise qui a SON espace Postiz, lib/mcp/serveur.ts).
    outilsMcp: [
      "stats_reseaux", "calendrier_publications", "canaux_postiz", "medias_postiz", "fichiers_crm", "fichier_vers_postiz",
      "planifier_publication", "supprimer_publication", "postiz_stats_publication", "postiz_prochain_creneau",
    ],
  },
  referencement_partenaires: {
    libelle: "Référencement de partenaires",
    description: "Campagne de partenaires (designers, courtiers…), agent de suivi et ententes.",
    categorie: "Marketing", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/referencement"],
    actions: ["referencement"],
    jobs: ["SUIVI_PARTENAIRE", "ENRICH_PARTENAIRES", "REPONSE_PARTENAIRE", "APRES_APPEL_PARTENAIRE", "RAPPEL_APPEL", "RELANCE_PARTENAIRE"],
  },
  site_web: {
    libelle: "Site web et analytique marketing",
    description: "Statistiques du site, vue d'ensemble marketing.",
    categorie: "Marketing", coutVariable: false, lectureSeuleSiDesactive: true,
    pages: ["/site-web", "/marketing-analyse", "/pubs", "/rendement"],
  },
  // ─── IA (coût variable) ──────────────────────────────────────────────────
  ia_brouillon_soumission: {
    libelle: "IA : soumissions et estimations",
    description: "Brouillon de soumission par l'IA, chat de l'estimateur, estimation IA.",
    categorie: "IA", coutVariable: true,
    pages: ["/devis/ia"],
    // Actions « devis.ia.* » (app/(app)/devis/ia/actions.ts) : la page ne suffit pas, l'action est gardée par son nom
    // (audit 2e organisation, M10). Au connecteur : FONCTIONS_PAR_NOM_MCP (devis.ia…, devis.lireBrouillonIa).
    actions: ["devis.ia"],
    outilsIa: ["estimation-ia", "estimation-chat", "contrat-ia"],
  },
  ia_ocr_documents: {
    libelle: "IA : lecture de documents",
    description: "Scan de factures, de reçus et de leads, analyse de photos.",
    categorie: "IA", coutVariable: true,
    pages: ["/scanner", "/m/recu"],
    api: ["/api/ai/depense-scan", "/api/ai/lead-scan", "/api/fiches/[id]/analyse-photos", "/api/m/recu"],
    jobs: ["SCAN_RECU"],
    outilsIa: ["scan-facture", "scan-lead", "structuration-lead"],
  },
  ia_analyse_campagnes: {
    libelle: "IA : analyste",
    description: "Analyste d'affaires et de marketing (questions sur les chiffres, campagnes).",
    categorie: "IA", coutVariable: true,
    pages: ["/analytique"],
    api: ["/api/ai/analyste", "/api/ai/marketing"],
  },
  ia_receptionniste: {
    libelle: "IA : réceptionniste",
    description: "Réponses automatiques aux leads (textos, Messenger/Instagram) et prise de rendez-vous.",
    categorie: "IA", coutVariable: true,
    // /api/chatbot = webhook ChatbotX de Exemple (module de l'opératrice) ; moteur de leads : tâches opératrices.
    pages: ["/chatbot"],
  },
  ia_visualiseur: {
    libelle: "IA : rendus",
    description: "Rendus IA d'une pièce (avant/après) et visualiseur.",
    categorie: "IA", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/rendus"],
    // /api/visualiseur = visualiseur PUBLIC du site de Exemple (module de l'opératrice, sans session) : non gardé ici.
    api: ["/api/ai/rendu"],
    // Actions « rendus.* » (lancer, retoucher, enregistrer, rendu final… : app/(app)/rendus/actions.ts, connecteur).
    actions: ["rendus"],
    // « rendus » = rendus IA du CRM (lib/openrouter-images.ts, compteur ia:cout:AAAA-MM:rendus).
    outilsIa: ["visualiseur-rendu", "visualiseur-controle", "rendus"],
  },
  ia_assistant: {
    libelle: "IA : comptable",
    description: "Comptable IA (l'Assistant IA du CRM a été retiré le 2026-11-20 ; clé gardée pour les surcharges existantes).",
    categorie: "IA", coutVariable: true,
    pages: ["/comptabilite/ia"],
    api: ["/api/ai/comptable"],
  },
  // ─── Scraping (coût variable) ────────────────────────────────────────────
  scraping_produits_quincailleries: {
    libelle: "Catalogue des quincailleries",
    description: "Produits et prix des quincailleries (catalogue commun de la plateforme).",
    categorie: "Scraping", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/catalogue"],
  },
  scraping_entreprises_rbq: {
    libelle: "Prospection (RBQ)",
    description: "Import d'entreprises du registre de la RBQ et de Google, enrichissement.",
    categorie: "Scraping", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/admin/leads"],
    api: ["/api/leads/scrape"],
    actions: ["admin.leads"],
    jobs: ["SCRAPE_LEADS", "ENRICH_LEADS"],
  },
  scraping_permis: {
    libelle: "Permis de construction",
    description: "Permis de la Ville de Québec (données ouvertes) et signaux.",
    categorie: "Scraping", coutVariable: true, lectureSeuleSiDesactive: true,
    pages: ["/admin/permis"],
    api: ["/api/permis"],
    actions: ["admin.permis"],
  },
  enrichissement_web: {
    libelle: "Enrichissement web",
    description: "Recherche de courriels et de sites web (Google Places, sites des entreprises).",
    categorie: "Scraping", coutVariable: true,
    jobs: ["ENRICH_WEBSITES"],
  },
  // ─── Avancé ──────────────────────────────────────────────────────────────
  mcp: {
    libelle: "Connecteur Claude (MCP)",
    description: "Accès au CRM depuis Claude (outils MCP). Exigé pour tout outil MCP.",
    categorie: "Avancé", coutVariable: false,
    api: ["/api/mcp"],
  },
  api_publique: {
    libelle: "API publique",
    description: "API pour intégrations externes (à venir).",
    categorie: "Avancé", coutVariable: false, aVenir: true,
  },
  multi_division: {
    libelle: "Multi-division",
    description: "Plusieurs divisions dans une entreprise (à venir).",
    categorie: "Avancé", coutVariable: false, aVenir: true,
  },
} as const satisfies Record<string, DefinitionFonction>;

export type CleFonction = keyof typeof FEATURES;
export const CLES_FONCTIONS = Object.keys(FEATURES) as CleFonction[];
export const estCleFonction = (c: string): c is CleFonction => Object.prototype.hasOwnProperty.call(FEATURES, c);

export const MESSAGE_FONCTION_NON_INCLUSE = "Fonction non incluse dans votre accès";

// ─── Limites (§5) ──────────────────────────────────────────────────────────

/** Plafond absolu du stockage d'une entreprise (non modifiable au-delà sans changer cette constante). */
export const MAX_STOCKAGE_GO = 15;

export interface DefinitionLimite {
  libelle: string;
  unite: string;
  /** Valeur du plan BETA (R8). */
  defautBeta: number;
  /** Plafond absolu (null = aucun). */
  plafond: number | null;
}

export const LIMITES = {
  stockageGo: { libelle: "Stockage", unite: "Go", defautBeta: 15, plafond: MAX_STOCKAGE_GO },
  utilisateurs: { libelle: "Utilisateurs", unite: "utilisateurs", defautBeta: 10, plafond: null },
  iaBudgetMensuelUsd: { libelle: "Budget IA du mois", unite: "$ US", defautBeta: 25, plafond: null },
  iaAppelsParJour: { libelle: "Appels IA par jour", unite: "appels", defautBeta: 300, plafond: null },
  scrapingRequetesParJour: { libelle: "Requêtes de scraping par jour", unite: "requêtes", defautBeta: 500, plafond: null },
  courrielsParJour: { libelle: "Courriels par jour", unite: "courriels", defautBeta: 500, plafond: null },
  textosParMois: { libelle: "Textos par mois", unite: "textos", defautBeta: 300, plafond: null },
  tailleMaxFichierMo: { libelle: "Taille maximale d'un fichier", unite: "Mo", defautBeta: 100, plafond: null },
  // Import de l'historique : enveloppes CUMULATIVES (pas mensuelles), séparées du budget IA du mois.
  historiquePages: { libelle: "Historique : pages analysées par l'IA (total)", unite: "pages", defautBeta: 1000, plafond: null },
  historiqueBudgetUsd: { libelle: "Historique : enveloppe IA (total)", unite: "$ US", defautBeta: 30, plafond: null },
} as const satisfies Record<string, DefinitionLimite>;

export type CleLimite = keyof typeof LIMITES;
export const CLES_LIMITES = Object.keys(LIMITES) as CleLimite[];
export const estCleLimite = (c: string): c is CleLimite => Object.prototype.hasOwnProperty.call(LIMITES, c);

// ─── Plans de départ ─────────────────────────────────────────────────────────

export interface ContenuPlan {
  features: Partial<Record<string, boolean>>;
  limites: Partial<Record<string, number | null>>;
  illimite: boolean;
}

/** R8 : BETA = tout sauf ces fonctions. */
// `mcp` INCLUS (décision de l'admin du 2026-11-16 : chaque entreprise a son connecteur Claude, limité à ses données) — écart à R8.
// Paufinage 2026-11-16 : aussi exclues tant qu'elles envoient ou montrent au nom de Exemple (numéro Twilio, fiche Google,
// Postiz/ChatbotX, site exemple-construction.ca, textes métier des campagnes partenaires/sous-traitants/fournisseurs, infolettre,
// catalogue lié aux fournisseurs de Exemple). Réactivables entreprise par entreprise dans la console (Accès aux modules).
export const EXCLUES_BETA: readonly CleFonction[] = [
  "ia_receptionniste", "scraping_entreprises_rbq", "scraping_permis", "api_publique",
  "textos", "avis_google", "infolettre", "publications_sociales", "referencement_partenaires", "demandes_prix_sous_traitants",
  "demandes_prix_fournisseurs", "site_web", "scraping_produits_quincailleries",
  // Fonction payante (frais d'activation) : activée entreprise par entreprise.
  "import_historique",
  // Plan 18 : porte-à-porte (règles municipales, Loi 25, permis) — activé entreprise par entreprise.
  "porte_a_porte",
  // Module 16 : démarrage de projet (courriel automatique au client à la signature) — activé entreprise par entreprise.
  "demarrage_projet",
  // Plan 20 : services du poste local branchés sur les comptes bancaires et gouvernementaux de Exemple (jamais pour une autre entreprise).
  "services_financiers",
];

export const PLAN_BETA: ContenuPlan = {
  features: Object.fromEntries(CLES_FONCTIONS.map((c) => [c, !EXCLUES_BETA.includes(c)])),
  limites: Object.fromEntries(CLES_LIMITES.map((c) => [c, LIMITES[c].defautBeta])),
  illimite: false,
};

/** OPERATEUR (Exemple) : toutes les fonctions, présentes et futures, aucune limite. */
export const PLAN_OPERATEUR: ContenuPlan = {
  features: Object.fromEntries(CLES_FONCTIONS.map((c) => [c, true])),
  limites: {},
  illimite: true,
};

// ─── Résolution (fonction pure, R6) ─────────────────────────────────────────

export type Source = "plan" | "surcharge";

export interface Droits {
  planCode: string | null;
  illimite: boolean;
  features: Record<CleFonction, boolean>;
  limites: Record<CleLimite, number | null>;
  sources: Record<string, Source>;
  /** Surcharges (avec motif) pour l'affichage. */
  surcharges: Record<string, { valeur: unknown; motif: string | null }>;
}

export interface EntreeResolution {
  plan: (ContenuPlan & { code: string | null }) | null;
  estOperateur: boolean;
  surcharges: { cle: string; valeur: unknown; motif?: string | null }[];
}

function nombreOuNull(v: unknown): number | null | undefined {
  if (v === null) return null;
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  return undefined; // invalide : ignorée
}

/**
 * Surcharge de l'entreprise, sinon valeur du plan. Sans plan : OPERATEUR pour l'opératrice, BETA sinon.
 * Une clé de fonction absente du plan = non incluse (sauf plan illimité). Limite absente = aucune limite.
 * Stockage : jamais au-delà de MAX_STOCKAGE_GO, sauf plan illimité sans surcharge (Exemple : aucune limite).
 */
export function resoudreDroits(e: EntreeResolution): Droits {
  const plan = e.plan ?? { ...(e.estOperateur ? PLAN_OPERATEUR : PLAN_BETA), code: null };
  const sur = new Map(e.surcharges.map((s) => [s.cle, s]));
  const sources: Record<string, Source> = {};
  const surcharges: Droits["surcharges"] = {};
  const features = {} as Record<CleFonction, boolean>;
  for (const c of CLES_FONCTIONS) {
    const s = sur.get(c);
    if (s && typeof s.valeur === "boolean") {
      features[c] = s.valeur;
      sources[c] = "surcharge";
      surcharges[c] = { valeur: s.valeur, motif: s.motif ?? null };
    } else {
      features[c] = plan.illimite ? true : plan.features[c] === true;
      sources[c] = "plan";
    }
  }
  const limites = {} as Record<CleLimite, number | null>;
  for (const c of CLES_LIMITES) {
    const s = sur.get(c);
    const vs = s ? nombreOuNull(s.valeur) : undefined;
    let v: number | null;
    if (vs !== undefined) {
      v = vs;
      sources[c] = "surcharge";
      surcharges[c] = { valeur: vs, motif: s?.motif ?? null };
    } else {
      v = plan.illimite ? null : nombreOuNull(plan.limites[c]) ?? null;
      sources[c] = "plan";
    }
    const plafond = LIMITES[c].plafond;
    if (plafond !== null && !(plan.illimite && vs === undefined)) v = v === null ? plafond : Math.min(v, plafond);
    limites[c] = v;
  }
  return { planCode: plan.code, illimite: plan.illimite, features, limites, sources, surcharges };
}

// ─── Correspondances (pages, API, actions, MCP, jobs, IA) ────────────────────

/** Motif d'un préfixe (« /api/fiches/[id]/x » : segment dynamique = un segment quelconque). */
function motif(prefixe: string, sep: "/" | "."): RegExp {
  const echappe = prefixe
    .split(/(\[[^\]]+\])/)
    .map((m) => (m.startsWith("[") ? "[^/]+" : m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${echappe}(${sep === "/" ? "/|$" : "\\.|$"})`);
}

function prefixeLePlusLong(valeur: string, sep: "/" | ".", champ: "pages" | "api" | "actions"): CleFonction[] {
  let meilleure = -1;
  let cles: CleFonction[] = [];
  for (const c of CLES_FONCTIONS) {
    for (const p of (FEATURES[c] as DefinitionFonction)[champ] ?? []) {
      if (!motif(p, sep).test(valeur)) continue;
      if (p.length > meilleure) { meilleure = p.length; cles = [c]; }
      else if (p.length === meilleure) cles.push(c);
    }
  }
  return cles;
}

/**
 * Sections qui montrent des comptes de l'opératrice ou de la plateforme (Postiz, ChatbotX, Meta, catalogue commun, site)
 * plutôt que des données de l'entreprise : désactivées = refusées et retirées du menu (jamais « lecture seule »).
 */
export const SANS_LECTURE: readonly CleFonction[] = ["publications_sociales", "scraping_produits_quincailleries", "site_web", "services_financiers"];

/** Fonction d'une page (préfixe le plus long) ; null = page de base, jamais gardée. */
export function fonctionDePage(chemin: string): CleFonction | null {
  return prefixeLePlusLong(chemin.split("?")[0], "/", "pages")[0] ?? null;
}

/** Fonction d'une route d'API. */
export function fonctionDeApi(chemin: string): CleFonction | null {
  return prefixeLePlusLong(chemin.split("?")[0], "/", "api")[0] ?? null;
}

/** Fonction d'une action serveur, d'après son nom « domaine.verbe » (préfixe pointé le plus long). */
export function fonctionDeAction(nom: string): CleFonction | null {
  return prefixeLePlusLong(nom, ".", "actions")[0] ?? null;
}

function index(champ: "outilsMcp" | "jobs" | "outilsIa"): Map<string, CleFonction> {
  const m = new Map<string, CleFonction>();
  for (const c of CLES_FONCTIONS) for (const v of (FEATURES[c] as DefinitionFonction)[champ] ?? []) m.set(v, c);
  return m;
}
const PAR_OUTIL_MCP = index("outilsMcp");
const PAR_JOB = index("jobs");
const PAR_OUTIL_IA = index("outilsIa");

// ─── Connecteur MCP : LA table outil / action → fonctions du forfait (audit 2e organisation, M7–M10) ─────────
// Trois entrées, lues ensemble par fonctionsDeOutilMcp (outils dédiés historiques) et fonctionsDuPont (actions du pont,
// lib/mcp/pont/executer.ts, qui y ajoute la fonction du nom de l'action et celle de la page du module) :
//  - `outilsMcp` de chaque fonction ci-dessus (outil historique → sa fonction) ;
//  - OUTILS_MCP_EN_PLUS : outil historique qui exige une fonction DE PLUS ;
//  - FONCTION_DU_MODULE_MCP + FONCTIONS_PAR_NOM_MCP : module du pont → fonction, et noms d'actions qui en exigent une
//    de plus que leur module. tools/list, actions_crm, l'appel direct et la demande d'approbation lisent tous ces tables.

/** Outils historiques qui exigent une fonction de plus que celle de leur module. */
const OUTILS_MCP_EN_PLUS: Readonly<Record<string, readonly CleFonction[]>> = {
  // L'estimateur crée ici une SOUMISSION (PDF + page de signature).
  generer_soumission: ["soumissions"],
};

/** Fonctions exigées par un outil MCP : `mcp` toujours, plus celle(s) de l'outil s'il y en a. */
export function fonctionsDeOutilMcp(nom: string): CleFonction[] {
  const m = PAR_OUTIL_MCP.get(nom);
  return [...new Set<CleFonction>(["mcp", ...(m ? [m] : []), ...(OUTILS_MCP_EN_PLUS[nom] ?? [])])];
}

/** Module du pont (lib/mcp/pont/modules) → fonction du forfait (null : déduite du nom de l'action et de sa page). */
export const FONCTION_DU_MODULE_MCP: Readonly<Record<string, CleFonction | null>> = {
  leads: "crm", clients: "crm", conversations: "crm", agenda: "crm", tableau_bord: "crm", notifications: "crm", recherche: "crm",
  entreprise: "crm",
  // Vague 18 : planche de widgets de chacun (/widgets, /m/widgets) = base du CRM (chaque widget lit aussi sa fonction).
  widgets: "crm",
  devis: "soumissions", contrat: "soumissions",
  projets: "projets", gantt: "projets", taches: "projets", client_projet: "projets", service: "projets",
  demarrage_projet: "demarrage_projet",
  sous_traitants: "demandes_prix_sous_traitants",
  pointage: "pointage", equipe: "pointage",
  estimateur: "estimateur_v2", terrassement: "estimateur_v2",
  fiches: "fiches", configurateur: "fiches",
  comptabilite: "comptabilite",
  campagnes: "campagnes_courriel", infolettre: "infolettre", referencement: "referencement_partenaires",
  fournisseurs: "demandes_prix_fournisseurs", marketing: "publications_sociales",
  documents: "documents", scanner: "ia_ocr_documents", rendus: "ia_visualiseur",
  pap: "porte_a_porte", flotte: "flotte", sst: "securite",
  rendement: "site_web", rendement_semaine: "site_web",
  prospection: null,
};

/** Actions du pont dont le NOM exige une fonction de plus que leur module (page ou service payant à part). */
export const FONCTIONS_PAR_NOM_MCP: readonly (readonly [RegExp, CleFonction])[] = [
  [/^devis\.(ia[A-Z]|lireBrouillonIa)/, "ia_brouillon_soumission"],
  [/^portail\./, "portail_sous_traitants"],
  [/^virements-clients\./, "banque"],
  [/^compta_chrome\./, "services_financiers"],
  // Textos aux clients : « textos » ; réponses et bot Messenger / Instagram : ChatbotX (« ia_receptionniste »).
  [/^conversations\.sendLeadMessage$/, "textos"],
  [/^chatbot\./, "ia_receptionniste"],
  [/^conversations\.activerBot$/, "ia_receptionniste"],
];

/** Fonctions du module et du nom d'une action du pont (l'image de marque « marque.* » est de base : aucune). */
export function fonctionsDuPont(a: { module: string; nom: string }): CleFonction[] {
  const s = new Set<CleFonction>();
  const m = a.nom.startsWith("marque.") ? null : FONCTION_DU_MODULE_MCP[a.module];
  if (m) s.add(m);
  for (const [re, f] of FONCTIONS_PAR_NOM_MCP) if (re.test(a.nom)) s.add(f);
  return [...s];
}
export const fonctionDeJob = (type: string): CleFonction | null => PAR_JOB.get(type) ?? null;
export const fonctionDeOutilIa = (outil: string): CleFonction | null => PAR_OUTIL_IA.get(outil) ?? null;

/** Ancien drapeau de l'étape 0 (lib/organisation/modules.ts) → fonction (décision : hasFeature fait foi). */
export const MODULE_VERS_FONCTION = {
  fleet: "flotte",
  procurement: "approvisionnement",
  terrain: "securite",
  compliance: "conformite_quebec",
  paiements_clients: "paiements_en_ligne",
  paie: "paie",
} as const satisfies Record<string, CleFonction>;
