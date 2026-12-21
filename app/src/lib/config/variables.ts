/**
 * Registre UNIQUE des variables d'environnement du CRM.
 *
 * Toute variable lue par le code (process.env.X) DOIT être déclarée ici : le test
 * `variables.test.ts` échoue sinon. Au démarrage, `verifierConfig()` (src/instrumentation.ts)
 * contrôle la présence des variables :
 *   - niveau "requis"    → absente = le serveur refuse de démarrer (message clair) ;
 *   - niveau "important" → absente = avertissement dans les journaux (fonction coupée) ;
 *   - niveau "optionnel" → absente = valeur par défaut du code, rien à signaler.
 *
 * Le conteneur reçoit tout le fichier .env (env_file dans docker-compose.yml) : une variable
 * ajoutée dans .env arrive donc toujours à l'app.
 */

export type Niveau = "requis" | "important" | "optionnel";

export interface VariableEnv {
  nom: string;
  niveau: Niveau;
  groupe: string;
  description: string;
  /** Valeur sensible : jamais affichée dans les journaux. */
  secret?: boolean;
  /** Niveau « requis » quand APP_ENV vaut production (défaut) ; `niveau` ailleurs (staging, test). */
  requisEnProduction?: boolean;
}

const v = (nom: string, niveau: Niveau, groupe: string, description: string, secret = false): VariableEnv => ({
  nom, niveau, groupe, description, secret,
});

/** Niveau effectif d'une variable dans cet environnement (APP_ENV absent = production, comme lib/environnement.ts). */
export function niveauEffectif(x: VariableEnv, env: NodeJS.ProcessEnv = process.env): Niveau {
  const appEnv = (env.APP_ENV ?? "production").trim().toLowerCase();
  const production = appEnv !== "staging" && appEnv !== "test";
  return x.requisEnProduction && production ? "requis" : x.niveau;
}

export const VARIABLES: VariableEnv[] = [
  // ─── Base & authentification ───
  v("APP_ENV", "optionnel", "Base", "production (défaut) | staging | test. Hors production : aucun envoi réel (courriel, texto, Meta, Postiz, ChatbotX), seulement journalisé (étape 0 R13)."),
  v("DATABASE_URL", "requis", "Base", "Connexion PostgreSQL (construite par docker-compose).", true),
  { ...v("DATABASE_URL_APP", "optionnel", "Base", "Connexion de l'APPLICATION par le rôle Postgres crm_app (non propriétaire, filtré par Row Level Security ; migrations-manuelles/2026-11-16-crm-app.sql). REQUISE en production (audit 2e organisation, M4) : absente = refus de démarrer ; au démarrage, un rôle qui contourne le RLS (superuser ou bypassrls) = refus de démarrer aussi (lib/config/role-base.ts). Hors production, absente = l'app se connecte par DATABASE_URL (rôle crm, RLS contourné). DATABASE_URL reste utilisée pour les migrations, les sauvegardes et le client « plateforme ».", true), requisEnProduction: true },
  v("ORG_REPLI_OPERATRICE", "optionnel", "Base", "Appel sans session ni organisation imposée (getOrgId, lib/organisation/repli.ts) : strict = erreur ContexteOrganisationManquant ; journal = organisation opératrice comme avant + avertissement « [organisation] repli implicite sur l'opératrice » dans les journaux. Défaut : strict si APP_ENV=test, journal ailleurs. Passer à strict en production après une période sans avertissement."),
  v("DATABASE_URL_PORTAIL", "optionnel", "Base", "Connexion du PORTAIL des sous-traitants : rôle Postgres crm_portail, LECTURE SEULE des vues du schéma « portail » (app/prisma/portail/portail-base.sql). Absente = portail fermé (503).", true),
  v("DATABASE_URL_MCP_READONLY", "important", "Base", "Connexion de l'outil MCP requete_sql : rôle Postgres mcp_readonly (NOSUPERUSER, lecture seule, sans les tables/colonnes de secrets ; migrations-manuelles/2026-11-15-mcp-readonly.sql). Absente = requete_sql refusé.", true),
  v("AUTH_SECRET", "requis", "Auth", "Clé de signature des sessions. NE JAMAIS CHANGER (déconnecte tout le monde, invalide les jetons OAuth du connecteur).", true),
  v("AUTH_URL", "important", "Auth", "URL publique du CRM (ex. https://crm.example.com) : liens dans courriels, OAuth."),
  v("CONTACT_EMAIL", "optionnel", "Auth", "Courriel de contact affiché sur les pages publiques /confidentialite et /conditions."),
  v("AUTH_TRUST_HOST", "optionnel", "Auth", "Auth.js derrière le tunnel Cloudflare (true)."),
  v("SUPERADMIN_EMAIL", "optionnel", "Auth", "Compte super-admin garanti par le seed."),
  v("SUPERADMIN_PASSWORD", "optionnel", "Auth", "Mot de passe initial SI le compte super-admin n'existe pas encore (jamais réappliqué).", true),
  v("SUPERADMIN_NAME", "optionnel", "Auth", "Nom du compte super-admin."),
  v("APP_ENCRYPTION_KEY", "important", "Auth", "Clé AES-256-GCM des secrets en base (secret 2FA, étape 0 R8) : 32 octets en base64 (openssl rand -base64 32). Absente = 2FA impossible à activer. NE JAMAIS CHANGER sans re-chiffrer.", true),
  v("INTAKE_SECRET", "important", "Auth", "Secret des appels machine (cron, n8n, site exemple-construction.ca). Partagé : ne pas changer.", true),
  v("SITE_INTAKE_SECRET", "important", "Auth", "Secret posé par le nginx public de exemple-construction.ca sur /api/lead (mode site strict : Turnstile, liste blanche, limites). Distinct d'INTAKE_SECRET.", true),
  v("INTAKE_TURNSTILE_REQUIRED", "optionnel", "Auth", "false = formulaire du site accepté sans jeton Turnstile ni durée de remplissage (transition de déploiement seulement). Défaut true."),
  v("TURNSTILE_HOSTNAMES", "optionnel", "Auth", "Domaines acceptés dans la réponse Turnstile, séparés par des virgules (défaut : exemple-construction.ca)."),
  v("MCP_TOKEN", "optionnel", "Auth", "Jeton du connecteur MCP (Jarvis).", true),
  v("MCP_WRITE_ENABLED", "optionnel", "Auth", "false = outils MCP en lecture seule (défaut true)."),
  v("CHATBOT_RDV_TOKEN", "optionnel", "Auth", "Jeton du serveur d'outils de rendez-vous (/api/chatbot/rdv) utilisé par l'agent IA de ChatbotX. Vide = accès refusé.", true),
  v("AUTH_FOURNISSEURS_ACTIFS", "optionnel", "Auth", "Connexion par fournisseur d'identité (lib/auth/fournisseurs.ts) : liste séparée par des virgules parmi google, microsoft, apple. Vide (défaut) = aucun bouton. Un fournisseur n'apparaît que s'il est listé ET a ses identifiants."),
  v("AUTH_GOOGLE_ID", "optionnel", "Auth", "Client OAuth Google de la connexion (portées openid email profile). Absent = repli sur GOOGLE_CLIENT_ID."),
  v("AUTH_GOOGLE_SECRET", "optionnel", "Auth", "Secret du client OAuth Google de la connexion. Absent = repli sur GOOGLE_CLIENT_SECRET.", true),
  v("AUTH_MICROSOFT_ENTRA_ID_ID", "optionnel", "Auth", "ID d'application (client) Microsoft Entra de la connexion."),
  v("AUTH_MICROSOFT_ENTRA_ID_SECRET", "optionnel", "Auth", "Secret client Microsoft Entra de la connexion.", true),
  v("AUTH_MICROSOFT_ENTRA_ID_TENANT_ID", "optionnel", "Auth", "Locataire Entra ; vide = common (comptes personnels et professionnels)."),
  v("AUTH_APPLE_ID", "optionnel", "Auth", "Services ID « Se connecter avec Apple »."),
  v("AUTH_APPLE_SECRET", "optionnel", "Auth", "Secret client Apple = jeton signé (JWT ES256) à renouveler au plus tous les 6 mois.", true),
  v("NODE_ENV", "optionnel", "Système", "Fixé par Next.js / docker-compose."),
  v("UPLOAD_DIR", "optionnel", "Système", "Dossier des téléversements (défaut /app/uploads, volume crm_uploads)."),
  v("PAP_TUILES_DIR", "optionnel", "Système", "Porte-à-porte (plan 18) : dossier des tuiles de la carte (region.pmtiles + polices/), servi par /api/pap/tuiles. Défaut /tuiles (volume monté sur /tuiles:/tuiles:ro)."),
  v("PAP_CACHE", "optionnel", "Système", "Porte-à-porte (plan 18) : dossier de cache des téléchargements des scripts d'import des référentiels (lib/pap/referentiels/outils-import.ts). Défaut /tmp/pap-cache."),
  v("PERF_SEUIL_REQUETE_MS", "optionnel", "Système", "Vitesse (L10-01, lib/perf/mesure.ts) : une requête Prisma plus longue (ms) est journalisée « [perf] requête lente » (modèle + opération + durée). Défaut 500."),
  v("PERF_SEUIL_PAGE_MS", "optionnel", "Système", "Vitesse (L10-01) : une page, action serveur ou tâche du worker plus longue (ms) est journalisée « [perf] … lente » (route + durée + nombre de requêtes). Défaut 2000."),

  // ─── Stockage des fichiers (lib/storage) ───
  v("STORAGE_DRIVER", "optionnel", "Stockage", "Pilote de stockage des fichiers : local (défaut, disque sous UPLOAD_DIR) ou s3 (S3 / MinIO)."),
  v("S3_ENDPOINT", "optionnel", "Stockage", "URL du service S3 compatible (MinIO : http://<hôte>:9000). Vide = AWS S3."),
  v("S3_REGION", "optionnel", "Stockage", "Région S3 (défaut us-east-1)."),
  v("S3_BUCKET", "optionnel", "Stockage", "Bucket privé des fichiers (obligatoire si STORAGE_DRIVER=s3)."),
  v("S3_ACCESS_KEY_ID", "optionnel", "Stockage", "Clé d'accès S3 / MinIO.", true),
  v("S3_SECRET_ACCESS_KEY", "optionnel", "Stockage", "Secret S3 / MinIO.", true),
  v("S3_FORCE_PATH_STYLE", "optionnel", "Stockage", "1 = adresses « endpoint/bucket/clé » (requis pour MinIO)."),

  // ─── SMS (Twilio) ───
  v("SMS_ENABLED", "optionnel", "SMS", "false = canal SMS coupé (envois ignorés)."),
  v("TWILIO_ACCOUNT_SID", "important", "SMS", "Compte Twilio.", true),
  v("TWILIO_AUTH_TOKEN", "important", "SMS", "Jeton Twilio (envoi + signature du webhook).", true),
  v("TWILIO_FROM_NUMBER", "important", "SMS", "Numéro d'envoi Twilio."),
  v("TWILIO_WEBHOOK_URL", "optionnel", "SMS", "URL publique exacte du webhook (signature) si différente de AUTH_URL."),
  v("QUIET_HOURS", "optionnel", "SMS", "Heures de silence, ex. 21-09."),
  v("NOTIFY_ADMIN_PHONE", "optionnel", "SMS", "Cellulaires des alertes à l'admin (virgules ; tous reçoivent tout ; défaut : aucun — sans numéro, aucune alerte par texto)."),
  v("NOTIFY_EXTRA_PHONES", "optionnel", "SMS", "Autres cellulaires en copie des alertes de leads et RDV seulement (virgules ; défaut : aucun)."),
  v("NOTIFY_ADMIN_EMAIL", "optionnel", "SMS", "Courriel de repli des alertes à l'admin (défaut : aucun — alertes seulement journalisées si aucun texto ne passe)."),
  v("NOTIFY_EXTRA_EMAILS", "optionnel", "SMS", "Autres courriels internes (virgules) : jamais de relance client automatique vers eux (défaut : aucun)."),
  v("WHISPER_URL", "optionnel", "SMS", "Serveur Whisper qui transcrit les vocaux MMS (poste local, ex. http://192.168.1.50:8090). Absent : vocal non transcrit, l'admin alerté."),
  v("WHISPER_API_KEY", "optionnel", "SMS", "Clé du serveur Whisper (sur le poste local qui l'héberge).", true),
  v("PRIX_WEB_URL", "optionnel", "Estimateur", "Service de recherche de prix sur le web (Claude Code sur le poste local, ex. http://192.168.1.50:8091). Absent : les prix manquants restent à entrer à la main."),
  v("PRIX_WEB_API_KEY", "optionnel", "Estimateur", "Clé du service prix-web (sur le poste local qui l'héberge).", true),
  // ─── Finances privées (plan 20 : banque en ligne, portail de paie, Revenu Québec par le Chrome du poste local) ───
  v("BANQUE_VIREMENT_CIBLES", "optionnel", "Finances", "Identifiants (séparés par des virgules) des cartes de crédit de l'entreprise vers lesquelles un virement bancaire est permis, tels que le service du poste local les connaît (ex. VISA_1234,VISA_5678). Absent : aucun virement vers une carte."),
  v("BANQUE_CARTE_PERSONNELLE", "optionnel", "Finances", "Fragment de la référence de la carte de crédit personnelle de l'admin (ex. ses 4 derniers chiffres) : ses paiements, intérêts et avances sont classés hors entreprise. Absent : aucune carte personnelle."),
  v("COMPTA_CHROME_ORG_ID", "optionnel", "Finances", "Entreprise dont la banque est privée et qui a les services du poste local (défaut : l'opératrice, org_principale)."),
  v("COMPTA_CHROME_USER_ID", "important", "Finances", "SEUL utilisateur qui voit la banque et pilote les services du poste local (l'administrateur désigné). Absent : banque fermée pour tous dans cette entreprise."),
  v("COMPTA_CHROME_URL", "optionnel", "Finances", "Service compta-chrome du poste local (ex. http://192.168.1.50:8092). Absent : services financiers automatiques coupés."),
  v("COMPTA_CHROME_API_KEY", "optionnel", "Finances", "Clé du service compta-chrome (sur le poste local qui l'héberge).", true),
  v("WHISPER_SEUIL", "optionnel", "SMS", "Fiabilité minimale (0-100) d'une transcription pour que l'IA y réponde (défaut 65)."),

  // ─── Identité de l'entreprise (code ; le reste de l'identité est dans les paramètres de l'organisation, en base) ───
  v("ASSISTANT_PRENOM", "optionnel", "Identité", "Prénom de l'IA qui écrit aux leads et nom affiché dans le CRM pour l'organisation opératrice (défaut : Alex)."),
  v("SIGNATAIRE_SOUMISSIONS", "optionnel", "Identité", "Nom imprimé sous la signature de l'entreprise sur les soumissions signées d'avance (opératrice). Défaut : le représentant des paramètres de l'organisation ; aucun = pas de ligne nominative."),
  v("DOMAINES_INTERNES", "optionnel", "Identité", "Domaines de courriel de l'entreprise, séparés par des virgules (ex. mon-entreprise.ca) : jamais traités comme des clients, courriels « envoyés ». Défaut : l'hôte de SITE_URL."),
  v("SITE_URL", "optionnel", "Identité", "URL du site public de l'entreprise (ex. https://mon-entreprise.ca) : formulaires acceptés seulement depuis ce site, domaine interne par défaut."),
  v("ENTREPRISE_NOM", "optionnel", "Identité", "Nom de l'entreprise dans le texte de consentement du formulaire « Guides » (défaut : « l'entreprise »)."),
  v("ENTREPRISE_TELEPHONE", "optionnel", "Identité", "Téléphone affiché dans les messages d'erreur du formulaire du site (« appelez-nous au … »). Absent : pas de numéro."),
  v("ENTREPRISE_DESCRIPTION", "optionnel", "Identité", "Courte description ajoutée aux consignes du connecteur Claude (MCP), ex. « rénovation résidentielle, région de Québec »."),

  // ─── Lead Engine / suivis ───
  v("AUTO_MODE", "optionnel", "Lead Engine", "Mode de l'IA des leads : auto | semi."),
  v("MAX_TURNS", "optionnel", "Lead Engine", "Nombre max d'échanges IA par lead."),
  v("ZONE_CODES_POSTAUX", "optionnel", "Lead Engine", "Préfixes de codes postaux desservis."),
  v("FOLLOWUP_OFFSETS_DAYS", "optionnel", "Lead Engine", "Relances de soumission (jours)."),
  v("LEAD_FOLLOWUP_OFFSETS_DAYS", "optionnel", "Lead Engine", "Relances de lead (jours)."),
  v("LEAD_BASCULE_MINUTES", "optionnel", "Lead Engine", "Délai (minutes) avant le texto quand le lead ne répond pas au 1er courriel ; défaut 120."),
  v("REMINDER_OFFSETS_HOURS", "optionnel", "Lead Engine", "Rappels de RDV (heures avant)."),
  v("GOOGLE_REVIEW_URL", "optionnel", "Lead Engine", "Lien « Laisser un avis » Google."),

  // ─── Partenaires (Référencement) ───
  v("ADRESSE_POSTALE_OPERATRICE", "important", "Partenaires", "Adresse postale exigée par la LCAP dans les courriels de suivi."),
  v("PARTENAIRE_FOLLOWUP_OFFSETS_DAYS", "optionnel", "Partenaires", "Relances partenaires (jours)."),
  v("PARTENAIRE_IA", "optionnel", "Partenaires", "false = l'IA ne répond plus aux partenaires."),
  v("PARTENAIRE_IA_MAX_JOUR", "optionnel", "Partenaires", "Plafond de réponses IA par jour."),
  v("PARTENAIRE_IA_MAX_TOURS", "optionnel", "Partenaires", "Plafond d'échanges IA par partenaire."),
  v("SOUS_TRAITANT_IA", "optionnel", "Sous-traitants", "false = l'IA ne répond plus aux sous-traitants (demande de prix ; les prix sont quand même extraits)."),
  v("SOUS_TRAITANT_IA_MAX_TOURS", "optionnel", "Sous-traitants", "Plafond d'échanges IA par sous-traitant (défaut 6)."),
  v("PARTENAIRE_APPEL_HEURES", "optionnel", "Partenaires", "Plage d'appels proposée aux partenaires."),
  v("RESUME_MATIN", "optionnel", "Partenaires", "false = pas de résumé du matin à l'admin."),
  v("INFOLETTRE_ADRESSE", "optionnel", "Infolettre", "Adresse affichée au pied de l'infolettre (ex. case postale). Vide = aucune adresse (choix de l'admin)."),
  v("INFOLETTRE_ACTIVE", "optionnel", "Infolettre", "false = l'infolettre hebdo n'est ni préparée ni envoyée."),
  v("GOOGLE_PLACES_API_KEY", "optionnel", "Partenaires", "Recherche Google Places (designers, courtiers).", true),
  v("PLACES_MAX_APPELS_MOIS", "optionnel", "Partenaires", "Plafond mensuel d'appels Places."),
  v("CARTE_MAX_APPELS_MOIS", "optionnel", "Partenaires", "Plafond mensuel d'images satellite (Static Maps) de l'outil de mesure (défaut 1000)."),
  v("OSRM_URL", "optionnel", "Planification", "Serveur OSRM des temps de route (défaut http://osrm:5000, conteneur OSRM auto-hébergé)."),
  v("TRAJETS_MAX_APPELS_MOIS", "optionnel", "Planification", "Plafond mensuel d'appels Google Routes (trafic) pour les déplacements (défaut 3000)."),

  // ─── IA ───
  v("OPENROUTER_API_KEY", "important", "IA", "Clé OpenRouter (IA des leads, analyses, rendus).", true),
  v("OPENROUTER_MODEL", "optionnel", "IA", "Modèle OpenRouter par défaut."),
  v("ASSISTANT_MODEL", "optionnel", "IA", "Modèle OpenRouter de l'IA des textos aux leads (prénom : ASSISTANT_PRENOM). Défaut : anthropic/claude-sonnet-5."),
  v("SCAN_FACTURE_MODEL", "optionnel", "IA", "Modèle OpenRouter qui lit les reçus et factures (scanner). Défaut : anthropic/claude-opus-5.5 ; en échec, un réessai sur OPENROUTER_MODEL."),
  // ─── Visualiseur IA du site (exemple-construction.ca/visualiser-ma-renovation) ───
  v("VISUALISEUR_ENABLED", "optionnel", "Visualiseur", "Repli de l'interrupteur : AppSetting « visualiseur:actif » (true/false) décide s'il existe. true = rendus acceptés ; absent ou autre valeur = coupé."),
  v("VISUALISEUR_ROOMS", "optionnel", "Visualiseur", "Pièces activées, séparées par des virgules (défaut : cuisine)."),
  v("VISUALISEUR_DAILY_BUDGET_USD", "optionnel", "Visualiseur", "Plafond de dépense IA par jour, en $ US (défaut : 20)."),
  v("VISUALISEUR_BUDGET_SAFETY_MARGIN_USD", "optionnel", "Visualiseur", "Marge de sécurité sous le plafond (défaut : 0.50)."),
  v("VISUALISEUR_MAX_RENDERS_PER_DEVICE", "optionnel", "Visualiseur", "Rendus par appareil (défaut : 1)."),
  v("VISUALISEUR_MAX_RENDERS_PER_IP_PER_DAY", "optionnel", "Visualiseur", "Rendus par adresse IP et par jour (défaut : 3)."),
  v("VISUALISEUR_IMAGE_MODEL", "optionnel", "Visualiseur", "Modèle OpenRouter de génération d'image."),
  v("VISUALISEUR_CHECK_MODEL", "optionnel", "Visualiseur", "Modèle vision bon marché qui contrôle la photo."),
  v("VISUALISEUR_EST_COST_PER_RENDER_USD", "optionnel", "Visualiseur", "Coût estimé d'un rendu, en $ US (défaut : 0.08)."),
  v("VISUALISEUR_SITE_URL", "optionnel", "Visualiseur", "URL du site qui sert les fichiers signés (défaut : https://exemple-construction.ca)."),
  v("VISUALISEUR_OPENROUTER_API_KEY", "optionnel", "Visualiseur", "Clé OpenRouter dédiée « rose-visualiseur » (plafond quotidien). Absente = visualiseur coupé (sauf VISUALISEUR_CLE_PARTAGEE_PERMISE=true).", true),
  v("VISUALISEUR_CLE_PARTAGEE_PERMISE", "optionnel", "Visualiseur", "true = sans clé dédiée, le visualiseur utilise OPENROUTER_API_KEY (dépannage seulement). Défaut : refus."),
  v("VISUALISEUR_EST_COST_PER_CHECK_USD", "optionnel", "Visualiseur", "Coût compté pour un contrôle de photo sans usage.cost ou en échec, en $ US (défaut : 0.005)."),
  v("VISUALISEUR_MAX_CHECKS_PER_IP_PER_DAY", "optionnel", "Visualiseur", "Contrôles de photo (payants, même refusés) par IP et par jour (défaut : 10)."),
  v("VISUALISEUR_MAX_CHECKS_PER_DEVICE_PER_DAY", "optionnel", "Visualiseur", "Contrôles de photo par appareil (témoin rv_id) et par jour (défaut : 5)."),
  v("VISUALISEUR_ALERT_USD", "optionnel", "Visualiseur", "Dépense du jour qui déclenche un texto à l'admin, en $ US (défaut : 10)."),
  v("TURNSTILE_SITE_KEY", "optionnel", "Visualiseur", "Clé de site Turnstile (publique) remise à la page du visualiseur."),
  v("TURNSTILE_SECRET_KEY", "optionnel", "Visualiseur", "Clé secrète Turnstile. Absente = le visualiseur refuse tout rendu.", true),
  v("RV_COOKIE_SECRET", "optionnel", "Visualiseur", "Signature du témoin rv_id et des URL de fichiers (défaut : AUTH_SECRET).", true),
  v("IP_HASH_SALT", "optionnel", "Visualiseur", "Sel du hachage des adresses IP (défaut : RV_COOKIE_SECRET).", true),
  v("AI_MODEL", "optionnel", "IA", "Modèle de l'analyste / fournisseur Claude."),
  v("LLM_PROVIDER", "optionnel", "IA", "openrouter (défaut) | claude."),
  v("ANTHROPIC_API_KEY", "optionnel", "IA", "Clé Anthropic (si LLM_PROVIDER=claude).", true),
  v("REPLICATE_API_TOKEN", "optionnel", "IA", "Rendus IA Replicate.", true),
  v("REPLICATE_MODEL", "optionnel", "IA", "Modèle Replicate."),
  v("RENDU_MAX_PAR_HEURE", "optionnel", "IA", "Rendus IA max par utilisateur et par heure."),
  v("RENDU_MAX_PAR_HEURE_GLOBAL", "optionnel", "IA", "Rendus IA max par heure (tous)."),
  v("RENDU_BUDGET_MENSUEL_USD", "optionnel", "IA", "Budget mensuel des rendus (USD)."),
  v("RENDU3D_URL", "optionnel", "IA", "Service de rendu 3D sur la carte graphique du serveur (http://crm-rendu3d:8095) ; vide = captures par l'éditeur seulement."),
  v("RENDU_RESERVE_CREDIT_USD", "optionnel", "IA", "Crédit OpenRouter à garder en réserve (USD)."),

  // ─── Google (Gmail, Agenda, Ads) ───
  v("GOOGLE_CLIENT_ID", "important", "Google", "OAuth Google (Gmail, Agenda).", true),
  v("GOOGLE_CLIENT_SECRET", "important", "Google", "OAuth Google.", true),
  v("GMAIL_FROM", "optionnel", "Google", "Expéditeur des courriels (boîte Gmail connectée)."),
  v("GOOGLE_CALENDAR_ID", "optionnel", "Google", "Agenda des RDV."),
  v("GOOGLE_ADS_CUSTOMER_ID", "optionnel", "Google", "Compte Google Ads."),
  v("GOOGLE_ADS_LOGIN_CUSTOMER_ID", "optionnel", "Google", "MCC Google Ads."),
  v("GOOGLE_ADS_DEVELOPER_TOKEN", "optionnel", "Google", "Jeton développeur Google Ads.", true),
  v("GOOGLE_ADS_API_VERSION", "optionnel", "Google", "Version de l'API Google Ads."),
  v("GOOGLE_ADS_CLIENT_ID", "optionnel", "Google", "OAuth dédié Google Ads (sinon GOOGLE_CLIENT_ID).", true),
  v("GOOGLE_ADS_CLIENT_SECRET", "optionnel", "Google", "OAuth dédié Google Ads.", true),

  // ─── Meta ───
  v("META_APP_ID", "optionnel", "Meta", "App Meta « Battlefield CRM »."),
  v("META_APP_SECRET", "optionnel", "Meta", "Secret de l'app Meta (signature des webhooks).", true),
  v("META_AD_ACCOUNT_ID", "optionnel", "Meta", "Compte publicitaire."),
  v("META_PAGE_ID", "optionnel", "Meta", "Page Facebook."),
  v("META_WEBHOOK_VERIFY_TOKEN", "optionnel", "Meta", "Vérification du webhook Lead Ads.", true),
  v("META_SYSTEM_USER_TOKEN", "optionnel", "Meta", "Jeton utilisateur système.", true),
  v("META_PIXEL_ID", "optionnel", "Meta", "Pixel."),
  v("META_CAPI_TOKEN", "optionnel", "Meta", "Conversions API.", true),
  v("META_CAPI_TEST_CODE", "optionnel", "Meta", "Code d'événements de test CAPI."),
  v("META_DATASET_ID", "optionnel", "Meta", "Jeu de données (dataset) de la Conversions API pour le CRM (= ID du pixel). Vide = META_PIXEL_ID."),
  v("META_CAPI_ENABLED", "optionnel", "Meta", "true = envoie les étapes des leads Meta à la Conversions API pour le CRM (MetaCapiLog). Défaut : coupé."),
  v("META_INSIGHTS_ENABLED", "optionnel", "Meta", "false = coupe la synchro des statistiques Meta Ads (Insights). Défaut : active."),
  v("META_GRAPH_VERSION", "optionnel", "Meta", "Version de l'API Graph (ex. v25.0). Défaut : v27.0 (lib/marketing/meta-graph.ts)."),
  v("META_BUSINESS_ID", "optionnel", "Meta", "ID d'entreprise (Business Manager) de la plateforme, donné aux entreprises pour l'accès partenaire."),
  v("PLATEFORME_PUB_NOM", "optionnel", "Meta", "Nom du gestionnaire montré aux entreprises (défaut : Battlefield Management)."),

  // ─── Marketing / intégrations ───
  v("POSTIZ_API_URL", "optionnel", "Intégrations", "API publique Postiz."),
  v("POSTIZ_API_KEY", "optionnel", "Intégrations", "Clé Postiz.", true),
  v("POSTIZ_PUBLIC_URL", "optionnel", "Intégrations", "URL publique de Postiz (iframe /publier)."),
  v("POSTIZ_DATABASE_URL", "optionnel", "Intégrations", "Connexion à la BASE de Postiz (postiz-postgres, base postiz-db-local, réseau postiz_postiz-network) : création de l'espace Postiz de chaque entreprise par la console (lot I2, lib/postiz/espace.ts). Absente = création d'espace et nouveau mot de passe Postiz désactivés.", true),
  v("CHATBOTX_API_URL", "optionnel", "Intégrations", "API ChatbotX."),
  v("CHATBOTX_API_KEY", "optionnel", "Intégrations", "Jeton ChatbotX.", true),
  v("CHATBOTX_PUBLIC_URL", "optionnel", "Intégrations", "URL publique de ChatbotX."),
  v("VAPID_PUBLIC_KEY", "optionnel", "Intégrations", "Notifications push (clé publique)."),
  v("VAPID_PRIVATE_KEY", "optionnel", "Intégrations", "Notifications push (clé privée).", true),
  v("VAPID_SUBJECT", "optionnel", "Intégrations", "Contact VAPID."),
  v("TERMINAL_BRIDGE_URL", "optionnel", "Intégrations", "Pont terminal / Claude de l'hôte."),
  v("TERMINAL_BRIDGE_TOKEN", "optionnel", "Intégrations", "Jeton du pont terminal.", true),

  // ─── Scrapers / données ouvertes ───
  v("SCRAPER_ENABLED", "optionnel", "Scrapers", "true = scrape RBQ nocturne automatique."),
  v("SCRAPER_HOUR", "optionnel", "Scrapers", "Heure du scrape nocturne."),
  v("SCRAPER_REGIONS", "optionnel", "Scrapers", "Régions RBQ ciblées."),
  v("PERMIS_AUTO", "optionnel", "Scrapers", "false = pas d'import quotidien des permis de la Ville."),
  v("PERMIS_CSV_URL", "optionnel", "Scrapers", "Source CSV des permis."),

  // ─── Météo ───
  v("WEATHER_LAT", "optionnel", "Météo", "Latitude."),
  v("WEATHER_LON", "optionnel", "Météo", "Longitude."),
  v("WEATHER_PLACE", "optionnel", "Météo", "Nom du lieu."),
  v("WEATHER_TZ", "optionnel", "Météo", "Fuseau horaire."),
];

export const NOMS_VARIABLES = new Set(VARIABLES.map((x) => x.nom));
