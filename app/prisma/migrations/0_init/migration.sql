-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPERADMIN', 'ADMIN', 'OFFICE', 'FIELD');

-- CreateEnum
CREATE TYPE "ContactLien" AS ENUM ('PRINCIPAL', 'CONJOINT', 'AUTRE');

-- CreateEnum
CREATE TYPE "AuditEntity" AS ENUM ('CLIENT', 'LEAD', 'PROJECT', 'QUOTE', 'INVOICE', 'TODO', 'SCHEDULE_TASK', 'USER', 'TIME_CLOCK', 'SOUS_TRAITANT', 'CAMPAGNE', 'VEHICULE', 'REFERENCEMENT', 'FICHE_PIECE');

-- CreateEnum
CREATE TYPE "SousTraitantStatut" AS ENUM ('NOUVEAU', 'RENCONTRE', 'ACTIF', 'INACTIF');

-- CreateEnum
CREATE TYPE "CampagneStatut" AS ENUM ('BROUILLON', 'PLANIFIEE', 'EN_COURS', 'RELANCE_PLANIFIEE', 'TERMINEE');

-- CreateEnum
CREATE TYPE "DestinataireStatut" AS ENUM ('EN_ATTENTE', 'ENVOYE', 'ECHEC', 'EXCLU');

-- CreateEnum
CREATE TYPE "LeadEntrepriseSource" AS ENUM ('RBQ', 'REQ', 'GOOGLE_PLACES', 'WEBSITE');

-- CreateEnum
CREATE TYPE "LeadEntrepriseStatus" AS ENUM ('NEW', 'ENRICHED', 'QUALIFIED', 'CONTACTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ReferrerStatut" AS ENUM ('NOUVEAU', 'ACTIF', 'INACTIF', 'CONTACTE', 'INTERESSE');

-- CreateEnum
CREATE TYPE "PunchMethod" AS ENUM ('MOBILE', 'KIOSK', 'MANUAL');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE');

-- CreateEnum
CREATE TYPE "ClientType" AS ENUM ('RESIDENTIEL', 'COMMERCIAL', 'INSTITUTIONNEL');

-- CreateEnum
CREATE TYPE "LeadStage" AS ENUM ('NOUVEAU', 'CONTACTE', 'RDV_BOOKE', 'SOUMISSION', 'GAGNE', 'EN_COURS', 'FINI', 'PERDU');

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('REFERENCE', 'WEB', 'EMAIL', 'TELEPHONE', 'RESEAU_SOCIAL', 'PUBLICITE', 'SOUMISSION_RENOVATION', 'AUTRE');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('PLANIFIE', 'EN_COURS', 'EN_PAUSE', 'TERMINE', 'ANNULE');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'EXPIRE');

-- CreateEnum
CREATE TYPE "TypeSoumission" AS ENUM ('EXTERIEUR', 'RENOVATION_INTERIEURE');

-- CreateEnum
CREATE TYPE "DependencyType" AS ENUM ('FS', 'SS', 'FF', 'SF');

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('EQUIPE', 'EQUIPEMENT', 'EMPLOYE');

-- CreateEnum
CREATE TYPE "TodoPriority" AS ENUM ('BASSE', 'NORMALE', 'HAUTE');

-- CreateEnum
CREATE TYPE "TodoStatus" AS ENUM ('A_FAIRE', 'EN_COURS', 'FAIT');

-- CreateEnum
CREATE TYPE "ReminderChannel" AS ENUM ('APP', 'EMAIL');

-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('NOTE', 'APPEL', 'COURRIEL', 'REUNION', 'CONVERSION', 'AUTRE');

-- CreateEnum
CREATE TYPE "ChangeOrderStatus" AS ENUM ('BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('BROUILLON', 'ENVOYE', 'RECU', 'ANNULE');

-- CreateEnum
CREATE TYPE "PunchStatus" AS ENUM ('A_FAIRE', 'FAIT');

-- CreateEnum
CREATE TYPE "DocCategorie" AS ENUM ('FACTURE', 'SOUMISSION', 'RAPPORT', 'PHOTO', 'AUTRE');

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ACTIF', 'PASSIF', 'CAPITAUX', 'PRODUITS', 'CHARGES');

-- CreateEnum
CREATE TYPE "SoldeNormal" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "JournalStatut" AS ENUM ('BROUILLON', 'COMPTABILISE');

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('MANUEL', 'OUVERTURE', 'FACTURE_CLIENT', 'PAIEMENT_RECU', 'FACTURE_FOURNISSEUR', 'PAIEMENT_EMIS', 'DEPENSE', 'DEPENSE_FIXE', 'MAIN_OEUVRE', 'AMORTISSEMENT', 'REMISE_TAXES', 'CONTREPASSATION');

-- CreateEnum
CREATE TYPE "ProjectSecteur" AS ENUM ('PAYSAGEMENT', 'EXCAVATION', 'PAVAGE', 'CONSTRUCTION', 'AUTRE');

-- CreateEnum
CREATE TYPE "InvoiceStatut" AS ENUM ('BROUILLON', 'ENVOYEE', 'PAYEE', 'EN_RETARD', 'ANNULEE');

-- CreateEnum
CREATE TYPE "PaymentSens" AS ENUM ('RECU', 'EMIS');

-- CreateEnum
CREATE TYPE "BillStatut" AS ENUM ('BROUILLON', 'A_PAYER', 'PAYEE', 'EN_RETARD', 'ANNULEE');

-- CreateEnum
CREATE TYPE "FrequenceRecurrence" AS ENUM ('MENSUEL', 'TRIMESTRIEL', 'SEMESTRIEL', 'ANNUEL');

-- CreateEnum
CREATE TYPE "MethodeAmortissement" AS ENUM ('LINEAIRE', 'DEGRESSIF');

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('AUTO', 'CAMION', 'REMORQUE', 'EQUIPEMENT');

-- CreateEnum
CREATE TYPE "VehicleStatut" AS ENUM ('ACTIF', 'VENDU', 'HORS_SERVICE');

-- CreateEnum
CREATE TYPE "AdPlatform" AS ENUM ('META', 'GOOGLE');

-- CreateEnum
CREATE TYPE "ContentPostStatus" AS ENUM ('IDEE', 'BROUILLON', 'PLANIFIE', 'PUBLIE');

-- CreateEnum
CREATE TYPE "ContentPlateforme" AS ENUM ('FACEBOOK', 'INSTAGRAM', 'GOOGLE_BUSINESS', 'SITE_WEB', 'AUTRE');

-- CreateEnum
CREATE TYPE "TypePiece" AS ENUM ('CUISINE', 'SALLE_DE_BAIN');

-- CreateEnum
CREATE TYPE "EtatMesure" AS ENUM ('CONFIRMEE', 'ESTIMEE', 'NON_MESUREE');

-- CreateEnum
CREATE TYPE "DirectionMur" AS ENUM ('E', 'S', 'O', 'N');

-- CreateEnum
CREATE TYPE "CoinMur" AS ENUM ('DEBUT', 'FIN');

-- CreateEnum
CREATE TYPE "RelationPlacement" AS ENUM ('CENTRE_SUR', 'A_GAUCHE_DE', 'A_DROITE_DE');

-- CreateEnum
CREATE TYPE "TypeElementPiece" AS ENUM ('FENETRE', 'PORTE', 'OUVERTURE', 'RADIATEUR', 'VENTILATION', 'PLOMBERIE', 'ARMOIRE_BASSE', 'ARMOIRE_HAUTE', 'ILOT', 'PENINSULE', 'EVIER', 'LAVE_VAISSELLE', 'CUISINIERE', 'HOTTE', 'REFRIGERATEUR', 'GARDE_MANGER', 'BAIN', 'DOUCHE', 'VANITE', 'TOILETTE', 'LINGERIE', 'NICHE');

-- CreateEnum
CREATE TYPE "ChatCanalType" AS ENUM ('CANAL', 'PRIVE');

-- CreateEnum
CREATE TYPE "PermisStatut" AS ENUM ('NOUVEAU', 'A_VISITER', 'CONTACTE', 'LEAD', 'IGNORE');

-- CreateTable
CREATE TABLE "Campagne" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "objectif" TEXT,
    "sujet" TEXT NOT NULL,
    "corps" TEXT NOT NULL,
    "estHtml" BOOLEAN NOT NULL DEFAULT false,
    "relanceJours" INTEGER,
    "relanceSujet" TEXT,
    "relanceCorps" TEXT,
    "statut" "CampagneStatut" NOT NULL DEFAULT 'BROUILLON',
    "envoiPlanifieAt" TIMESTAMP(3),
    "lanceeAt" TIMESTAMP(3),
    "analyseIa" TEXT,
    "analyseIaAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campagne_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampagneDestinataire" (
    "id" TEXT NOT NULL,
    "campagneId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "clientId" TEXT,
    "sousTraitantId" TEXT,
    "referrerId" TEXT,
    "statut" "DestinataireStatut" NOT NULL DEFAULT 'EN_ATTENTE',
    "envoyeAt" TIMESTAMP(3),
    "relanceEnvoyeAt" TIMESTAMP(3),
    "erreur" TEXT,

    CONSTRAINT "CampagneDestinataire_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadEntreprise" (
    "id" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "companyNameNorm" TEXT NOT NULL,
    "legalName" TEXT,
    "neq" TEXT,
    "rbqLicense" TEXT,
    "rbqSubcategories" TEXT[],
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "facebook" TEXT,
    "instagram" TEXT,
    "linkedin" TEXT,
    "webEnrichedAt" TIMESTAMP(3),
    "address" TEXT,
    "city" TEXT,
    "region" TEXT,
    "postalCode" TEXT,
    "source" "LeadEntrepriseSource" NOT NULL,
    "status" "LeadEntrepriseStatus" NOT NULL DEFAULT 'NEW',
    "aiScore" INTEGER,
    "aiNotes" TEXT,
    "aiSegment" TEXT,
    "scrapedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadEntreprise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScrapeRun" (
    "id" TEXT NOT NULL,
    "source" "LeadEntrepriseSource" NOT NULL,
    "params" JSONB,
    "statut" TEXT NOT NULL DEFAULT 'EN_COURS',
    "stats" JSONB,
    "erreurs" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ScrapeRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SousTraitant" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "contactNom" TEXT,
    "specialite" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "facebook" TEXT,
    "instagram" TEXT,
    "linkedin" TEXT,
    "ville" TEXT,
    "statut" "SousTraitantStatut" NOT NULL DEFAULT 'NOUVEAU',
    "tarifs" TEXT,
    "notes" TEXT,
    "dernierContactAt" TIMESTAMP(3),
    "rappelContactAt" TIMESTAMP(3),
    "emailOptOut" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SousTraitant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Referrer" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "agence" TEXT,
    "type" TEXT NOT NULL DEFAULT 'Courtier immobilier',
    "phone" TEXT,
    "email" TEXT,
    "ville" TEXT,
    "statut" "ReferrerStatut" NOT NULL DEFAULT 'NOUVEAU',
    "commission" TEXT,
    "nbReferences" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "dernierContactAt" TIMESTAMP(3),
    "rappelContactAt" TIMESTAMP(3),
    "emailOptOut" BOOLEAN NOT NULL DEFAULT false,
    "interesseAt" TIMESTAMP(3),
    "appelPrevuAt" TIMESTAMP(3),
    "interesseMessage" TEXT,
    "website" TEXT,
    "googlePlaceId" TEXT,
    "webVerifieAt" TIMESTAMP(3),
    "derniereReponseAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Referrer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'OFFICE',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ClientType" NOT NULL DEFAULT 'RESIDENTIEL',
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "city" TEXT,
    "postalCode" TEXT,
    "notes" TEXT,
    "rdvAt" TIMESTAMP(3),
    "statut" TEXT NOT NULL DEFAULT 'ACTIF',
    "emailOptOut" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "clientId" TEXT,
    "stage" "LeadStage" NOT NULL DEFAULT 'NOUVEAU',
    "archivedAt" TIMESTAMP(3),
    "valeurEstimee" DECIMAL(12,2),
    "source" "LeadSource",
    "description" TEXT,
    "address" TEXT,
    "city" TEXT,
    "postalCode" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "rdvAt" TIMESTAMP(3),
    "rdvType" TEXT,
    "civilite" TEXT,
    "assignedToId" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "phone" TEXT,
    "consentSource" TEXT,
    "consentAt" TIMESTAMP(3),
    "optOut" BOOLEAN NOT NULL DEFAULT false,
    "engagementStatus" TEXT NOT NULL DEFAULT 'NOUVEAU',
    "qualificationScore" INTEGER,
    "qualificationData" JSONB,
    "chatGuid" TEXT,
    "lastContactedAt" TIMESTAMP(3),
    "followupCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "numero" TEXT,
    "name" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "leadId" TEXT,
    "status" "ProjectStatus" NOT NULL DEFAULT 'PLANIFIE',
    "secteur" "ProjectSecteur",
    "dateDebut" TIMESTAMP(3),
    "dateFin" TIMESTAMP(3),
    "budget" DECIMAL(12,2),
    "address" TEXT,
    "city" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "geofenceRayonM" INTEGER,
    "notifClient" BOOLEAN NOT NULL DEFAULT true,
    "heureArrivee" TEXT NOT NULL DEFAULT '07:00',
    "paye" BOOLEAN NOT NULL DEFAULT false,
    "payeAt" TIMESTAMP(3),
    "rappelsPaiement" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "responsableId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quote" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "titre" TEXT,
    "clientId" TEXT,
    "leadId" TEXT,
    "projectId" TEXT,
    "status" "QuoteStatus" NOT NULL DEFAULT 'BROUILLON',
    "dateValidite" TIMESTAMP(3),
    "notes" TEXT,
    "sousTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tps" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tvq" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "pdfCustomPath" TEXT,
    "signedAt" TIMESTAMP(3),
    "signedName" TEXT,
    "signaturePath" TEXT,
    "signedIp" TEXT,
    "signedOptions" JSONB,
    "estimationDetails" JSONB,
    "aiDraft" JSONB,
    "typeSoumission" "TypeSoumission",

    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuoteLineItem" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantite" DECIMAL(12,2) NOT NULL DEFAULT 1,
    "prixUnitaire" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "montant" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "ordre" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "QuoteLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Folder" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "parentId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientId" TEXT,
    "projectId" TEXT,
    "leadId" TEXT,

    CONSTRAINT "Folder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FolderShare" (
    "id" TEXT NOT NULL,
    "folderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "FolderShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "cheminFichier" TEXT NOT NULL,
    "type" TEXT,
    "taille" INTEGER,
    "categorie" "DocCategorie" NOT NULL DEFAULT 'AUTRE',
    "folderId" TEXT,
    "clientId" TEXT,
    "leadId" TEXT,
    "projectId" TEXT,
    "scheduleTaskId" TEXT,
    "dailyLogId" TEXT,
    "uploadedById" TEXT,
    "prisLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Activity" (
    "id" TEXT NOT NULL,
    "type" "ActivityType" NOT NULL DEFAULT 'NOTE',
    "contenu" TEXT NOT NULL,
    "clientId" TEXT,
    "leadId" TEXT,
    "projectId" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "lien" "ContactLien" NOT NULL DEFAULT 'PRINCIPAL',
    "email" TEXT,
    "telephone" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "leadId" TEXT,
    "clientId" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "entityType" "AuditEntity" NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" "AuditAction" NOT NULL,
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "changes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleTask" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "dateDebut" TIMESTAMP(3) NOT NULL,
    "dateFin" TIMESTAMP(3) NOT NULL,
    "dureeJours" INTEGER NOT NULL DEFAULT 1,
    "progression" INTEGER NOT NULL DEFAULT 0,
    "isMilestone" BOOLEAN NOT NULL DEFAULT false,
    "parentTaskId" TEXT,
    "couleur" TEXT,
    "assignedToUserId" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduleTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskDependency" (
    "id" TEXT NOT NULL,
    "predecessorId" TEXT NOT NULL,
    "successorId" TEXT NOT NULL,
    "type" "DependencyType" NOT NULL DEFAULT 'FS',
    "lagJours" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TaskDependency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Resource" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "type" "ResourceType" NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "coutHoraire" DECIMAL(10,2),
    "pinHash" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Resource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskAssignment" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,

    CONSTRAINT "TaskAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleBaseline" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "dateDebut" TIMESTAMP(3) NOT NULL,
    "dateFin" TIMESTAMP(3) NOT NULL,
    "label" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleBaseline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Todo" (
    "id" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "description" TEXT,
    "echeance" TIMESTAMP(3),
    "priorite" "TodoPriority" NOT NULL DEFAULT 'NORMALE',
    "statut" "TodoStatus" NOT NULL DEFAULT 'A_FAIRE',
    "assignedToId" TEXT,
    "createdById" TEXT,
    "clientId" TEXT,
    "leadId" TEXT,
    "projectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Todo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TodoAssignation" (
    "todoId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TodoAssignation_pkey" PRIMARY KEY ("todoId","userId")
);

-- CreateTable
CREATE TABLE "Reminder" (
    "id" TEXT NOT NULL,
    "rappelAt" TIMESTAMP(3) NOT NULL,
    "canal" "ReminderChannel" NOT NULL DEFAULT 'APP',
    "envoye" BOOLEAN NOT NULL DEFAULT false,
    "message" TEXT,
    "todoId" TEXT,
    "leadId" TEXT,
    "quoteId" TEXT,
    "projectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyLog" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "meteo" TEXT,
    "equipePresente" TEXT,
    "travauxRealises" TEXT,
    "heures" DECIMAL(8,2),
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeClockEntry" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "clockIn" TIMESTAMP(3) NOT NULL,
    "clockOut" TIMESTAMP(3),
    "projectId" TEXT,
    "taskId" TEXT,
    "method" "PunchMethod" NOT NULL DEFAULT 'MOBILE',
    "clockInLat" DOUBLE PRECISION,
    "clockInLng" DOUBLE PRECISION,
    "clockOutLat" DOUBLE PRECISION,
    "clockOutLng" DOUBLE PRECISION,
    "clockInPhoto" TEXT,
    "clockOutPhoto" TEXT,
    "withinGeofence" BOOLEAN,
    "heuresTravaillees" DECIMAL(8,2),
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeClockEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeClockBreak" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL,
    "fin" TIMESTAMP(3),
    "paye" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "TimeClockBreak_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeOrder" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "quoteId" TEXT,
    "numero" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "montant" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "impactEcheancierJours" INTEGER NOT NULL DEFAULT 0,
    "status" "ChangeOrderStatus" NOT NULL DEFAULT 'BROUILLON',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostCode" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetItem" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "costCodeId" TEXT,
    "poste" TEXT NOT NULL,
    "montantBudgete" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "montantReel" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fournisseur" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "montant" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'BROUILLON',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "POLineItem" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantite" DECIMAL(12,2) NOT NULL DEFAULT 1,
    "prixUnitaire" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "montant" DECIMAL(12,2) NOT NULL DEFAULT 0,

    CONSTRAINT "POLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PunchListItem" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "statut" "PunchStatus" NOT NULL DEFAULT 'A_FAIRE',
    "assignedToId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PunchListItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "sousType" TEXT,
    "soldeNormal" "SoldeNormal" NOT NULL,
    "parentId" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "tauxTps" DECIMAL(8,5) NOT NULL DEFAULT 0,
    "tauxTvq" DECIMAL(8,5) NOT NULL DEFAULT 0,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "compteTpsAPercevoirId" TEXT,
    "compteTpsCtiId" TEXT,
    "compteTvqAPercevoirId" TEXT,
    "compteTvqRtiId" TEXT,

    CONSTRAINT "TaxCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL,
    "sourceType" "SourceType" NOT NULL DEFAULT 'MANUEL',
    "sourceId" TEXT,
    "statut" "JournalStatut" NOT NULL DEFAULT 'BROUILLON',
    "reversalOfId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL,
    "journalEntryId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "description" TEXT,
    "projectId" TEXT,
    "taxCodeId" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcctSequence" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AcctSequence_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "projectId" TEXT,
    "quoteId" TEXT,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateEcheance" TIMESTAMP(3),
    "statut" "InvoiceStatut" NOT NULL DEFAULT 'BROUILLON',
    "sousTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tps" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tvq" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantite" DECIMAL(12,2) NOT NULL DEFAULT 1,
    "prixUnitaire" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "montant" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "compteProduitId" TEXT NOT NULL,
    "taxCodeId" TEXT,
    "projectId" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "sens" "PaymentSens" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "montant" DECIMAL(12,2) NOT NULL,
    "compteBanqueId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "billId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "courriel" TEXT,
    "telephone" TEXT,
    "adresse" TEXT,
    "modalitesPaiement" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "numeroFournisseur" TEXT,
    "vendorId" TEXT NOT NULL,
    "projectId" TEXT,
    "vehicleId" TEXT,
    "purchaseOrderId" TEXT,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateEcheance" TIMESTAMP(3),
    "statut" "BillStatut" NOT NULL DEFAULT 'BROUILLON',
    "sousTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tps" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tvq" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillLine" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantite" DECIMAL(12,2) NOT NULL DEFAULT 1,
    "prixUnitaire" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "montant" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "compteId" TEXT NOT NULL,
    "taxCodeId" TEXT,
    "projectId" TEXT,
    "ordre" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BillLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vendorId" TEXT,
    "compteId" TEXT NOT NULL,
    "montant" DECIMAL(12,2) NOT NULL,
    "tps" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tvq" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxCodeId" TEXT,
    "projectId" TEXT,
    "vehicleId" TEXT,
    "odometre" INTEGER,
    "litres" DECIMAL(8,2),
    "compteBanqueId" TEXT NOT NULL,
    "receiptDocumentId" TEXT,
    "recurringExpenseId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringExpense" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "compteId" TEXT NOT NULL,
    "montant" DECIMAL(12,2) NOT NULL,
    "taxCodeId" TEXT,
    "compteBanqueId" TEXT NOT NULL,
    "vendorId" TEXT,
    "projectId" TEXT,
    "frequence" "FrequenceRecurrence" NOT NULL DEFAULT 'MENSUEL',
    "prochaineDate" TIMESTAMP(3) NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAsset" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "categorie" TEXT,
    "coutAcquisition" DECIMAL(12,2) NOT NULL,
    "dateAcquisition" TIMESTAMP(3) NOT NULL,
    "methodeAmortissement" "MethodeAmortissement" NOT NULL DEFAULT 'LINEAIRE',
    "tauxOuDuree" DECIMAL(8,4) NOT NULL,
    "valeurResiduelle" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "compteActifId" TEXT NOT NULL,
    "compteAmortCumuleId" TEXT NOT NULL,
    "compteDotationId" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FixedAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "type" "VehicleType" NOT NULL DEFAULT 'CAMION',
    "statut" "VehicleStatut" NOT NULL DEFAULT 'ACTIF',
    "plaque" TEXT,
    "annee" INTEGER,
    "vin" TEXT,
    "marque" TEXT,
    "modele" TEXT,
    "odometre" INTEGER,
    "prixAchat" DECIMAL(12,2),
    "dateAchat" TIMESTAMP(3),
    "vendorId" TEXT,
    "fixedAssetId" TEXT,
    "notes" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodClosing" (
    "id" TEXT NOT NULL,
    "dateCloture" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "closedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PeriodClosing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankAccount" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "numeroCompte" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankTransaction" (
    "id" TEXT NOT NULL,
    "bankAccountId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,
    "rapproche" BOOLEAN NOT NULL DEFAULT false,
    "journalEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadMessage" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'SMS',
    "direction" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appointment" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "projectId" TEXT,
    "dateHeure" TIMESTAMP(3) NOT NULL,
    "dureeMin" INTEGER NOT NULL DEFAULT 30,
    "type" TEXT NOT NULL DEFAULT 'VISITE_SOUMISSION',
    "adresse" TEXT,
    "googleEventId" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'CONFIRME',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Soumission" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "quoteId" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'ENVOYEE',
    "montant" DECIMAL(12,2),
    "envoyeeAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Soumission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduledJob" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "runAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduledJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvailabilityRule" (
    "id" TEXT NOT NULL,
    "jourSemaine" INTEGER NOT NULL,
    "heureDebut" TEXT NOT NULL,
    "heureFin" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AvailabilityRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AdInsight" (
    "id" TEXT NOT NULL,
    "platform" "AdPlatform" NOT NULL,
    "date" DATE NOT NULL,
    "campaignId" TEXT NOT NULL,
    "campaignName" TEXT NOT NULL,
    "spend" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "leads" INTEGER NOT NULL DEFAULT 0,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdInsight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentPost" (
    "id" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "plateforme" "ContentPlateforme" NOT NULL DEFAULT 'FACEBOOK',
    "statut" "ContentPostStatus" NOT NULL DEFAULT 'IDEE',
    "datePrevue" TIMESTAMP(3),
    "contenu" TEXT,
    "hashtags" TEXT,
    "projectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'landing',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FichePiece" (
    "id" TEXT NOT NULL,
    "type" "TypePiece" NOT NULL,
    "nom" TEXT NOT NULL,
    "hauteurPlafondMm" INTEGER,
    "hauteurPlafondEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "clientId" TEXT,
    "leadId" TEXT,
    "projectId" TEXT,
    "mesureLe" TIMESTAMP(3),
    "mesureParId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FichePiece_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MurPiece" (
    "id" TEXT NOT NULL,
    "ficheId" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "direction" "DirectionMur" NOT NULL,
    "longueurMm" INTEGER,
    "longueurEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "nom" TEXT,
    "note" TEXT,

    CONSTRAINT "MurPiece_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElementPiece" (
    "id" TEXT NOT NULL,
    "ficheId" TEXT NOT NULL,
    "type" "TypeElementPiece" NOT NULL,
    "nom" TEXT,
    "murId" TEXT,
    "positionMm" INTEGER,
    "positionEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "coin" "CoinMur",
    "relation" "RelationPlacement",
    "referenceId" TEXT,
    "xMm" INTEGER,
    "yMm" INTEGER,
    "xyEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "rotation" INTEGER,
    "largeurMm" INTEGER,
    "largeurEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "profondeurMm" INTEGER,
    "profondeurEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "hauteurMm" INTEGER,
    "hauteurEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "hauteurSolMm" INTEGER,
    "hauteurSolEtat" "EtatMesure" NOT NULL DEFAULT 'NON_MESUREE',
    "note" TEXT,
    "varianteId" TEXT,

    CONSTRAINT "ElementPiece_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VariantePiece" (
    "id" TEXT NOT NULL,
    "ficheId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "partirDeZero" BOOLEAN NOT NULL DEFAULT false,
    "finiArmoires" TEXT,
    "finiComptoir" TEXT,
    "finiPlancher" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VariantePiece_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VarianteMurRetire" (
    "varianteId" TEXT NOT NULL,
    "murId" TEXT NOT NULL,

    CONSTRAINT "VarianteMurRetire_pkey" PRIMARY KEY ("varianteId","murId")
);

-- CreateTable
CREATE TABLE "VarianteElementRetire" (
    "varianteId" TEXT NOT NULL,
    "elementId" TEXT NOT NULL,

    CONSTRAINT "VarianteElementRetire_pkey" PRIMARY KEY ("varianteId","elementId")
);

-- CreateTable
CREATE TABLE "PartageFichier" (
    "id" TEXT NOT NULL,
    "jeton" TEXT NOT NULL,
    "documentId" TEXT,
    "folderId" TEXT,
    "clientId" TEXT,
    "categorie" "DocCategorie",
    "telechargement" BOOLEAN NOT NULL DEFAULT false,
    "expireLe" TIMESTAMP(3),
    "revoqueLe" TIMESTAMP(3),
    "creeParId" TEXT,
    "vues" INTEGER NOT NULL DEFAULT 0,
    "derniereVueLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartageFichier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatCanal" (
    "id" TEXT NOT NULL,
    "type" "ChatCanalType" NOT NULL,
    "nom" TEXT,
    "sujet" TEXT,
    "creeParId" TEXT,
    "archiveLe" TIMESTAMP(3),
    "dernierMessageLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatCanal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMembre" (
    "canalId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "luJusqua" TIMESTAMP(3),
    "sourdine" BOOLEAN NOT NULL DEFAULT false,
    "courrielLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMembre_pkey" PRIMARY KEY ("canalId","userId")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "canalId" TEXT NOT NULL,
    "auteurId" TEXT,
    "texte" TEXT NOT NULL,
    "parentId" TEXT,
    "nbReponses" INTEGER NOT NULL DEFAULT 0,
    "derniereReponseLe" TIMESTAMP(3),
    "modifieLe" TIMESTAMP(3),
    "supprimeLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatPieceJointe" (
    "messageId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,

    CONSTRAINT "ChatPieceJointe_pkey" PRIMARY KEY ("messageId","documentId")
);

-- CreateTable
CREATE TABLE "ChatReaction" (
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatReaction_pkey" PRIMARY KEY ("messageId","userId","emoji")
);

-- CreateTable
CREATE TABLE "ChatMention" (
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "ChatMention_pkey" PRIMARY KEY ("messageId","userId")
);

-- CreateTable
CREATE TABLE "PushAbonnement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "appareil" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushAbonnement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteVue" (
    "id" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "majLe" TIMESTAMP(3) NOT NULL,
    "session" TEXT NOT NULL,
    "visiteur" TEXT NOT NULL,
    "chemin" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "referent" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "appareil" TEXT NOT NULL,
    "dureeMs" INTEGER NOT NULL DEFAULT 0,
    "defilement" INTEGER NOT NULL DEFAULT 0,
    "formulaire" BOOLEAN NOT NULL DEFAULT false,
    "appel" BOOLEAN NOT NULL DEFAULT false,
    "leadId" TEXT,

    CONSTRAINT "SiteVue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PermisSignal" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "dateDelivrance" TIMESTAMP(3) NOT NULL,
    "adresse" TEXT NOT NULL,
    "codePostal" TEXT,
    "arrondissement" TEXT,
    "domaine" TEXT NOT NULL,
    "typePermis" TEXT,
    "raison" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "signal" TEXT NOT NULL,
    "statut" "PermisStatut" NOT NULL DEFAULT 'NOUVEAU',
    "leadId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PermisSignal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferrerMessage" (
    "id" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "canal" TEXT NOT NULL,
    "sens" TEXT NOT NULL,
    "sujet" TEXT,
    "corps" TEXT NOT NULL,
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferrerMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntentePartenaire" (
    "id" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "modele" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'ENVOYEE',
    "champs" JSONB,
    "htmlSigne" TEXT,
    "signataireNom" TEXT,
    "signaturePath" TEXT,
    "signeeIp" TEXT,
    "envoyeeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signeeAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EntentePartenaire_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CampagneDestinataire_campagneId_statut_idx" ON "CampagneDestinataire"("campagneId", "statut");

-- CreateIndex
CREATE UNIQUE INDEX "LeadEntreprise_neq_key" ON "LeadEntreprise"("neq");

-- CreateIndex
CREATE UNIQUE INDEX "LeadEntreprise_rbqLicense_key" ON "LeadEntreprise"("rbqLicense");

-- CreateIndex
CREATE UNIQUE INDEX "LeadEntreprise_phone_key" ON "LeadEntreprise"("phone");

-- CreateIndex
CREATE INDEX "LeadEntreprise_status_idx" ON "LeadEntreprise"("status");

-- CreateIndex
CREATE INDEX "LeadEntreprise_region_idx" ON "LeadEntreprise"("region");

-- CreateIndex
CREATE INDEX "LeadEntreprise_source_idx" ON "LeadEntreprise"("source");

-- CreateIndex
CREATE INDEX "LeadEntreprise_aiScore_idx" ON "LeadEntreprise"("aiScore");

-- CreateIndex
CREATE INDEX "LeadEntreprise_companyNameNorm_city_idx" ON "LeadEntreprise"("companyNameNorm", "city");

-- CreateIndex
CREATE INDEX "Referrer_statut_idx" ON "Referrer"("statut");

-- CreateIndex
CREATE INDEX "Referrer_googlePlaceId_idx" ON "Referrer"("googlePlaceId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Lead_stage_idx" ON "Lead"("stage");

-- CreateIndex
CREATE INDEX "Lead_engagementStatus_idx" ON "Lead"("engagementStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Project_numero_key" ON "Project"("numero");

-- CreateIndex
CREATE INDEX "Project_status_idx" ON "Project"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Quote_numero_key" ON "Quote"("numero");

-- CreateIndex
CREATE INDEX "Quote_status_idx" ON "Quote"("status");

-- CreateIndex
CREATE INDEX "Folder_parentId_idx" ON "Folder"("parentId");

-- CreateIndex
CREATE INDEX "Folder_clientId_idx" ON "Folder"("clientId");

-- CreateIndex
CREATE INDEX "Folder_projectId_idx" ON "Folder"("projectId");

-- CreateIndex
CREATE INDEX "Folder_leadId_idx" ON "Folder"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "FolderShare_folderId_userId_key" ON "FolderShare"("folderId", "userId");

-- CreateIndex
CREATE INDEX "Activity_clientId_idx" ON "Activity"("clientId");

-- CreateIndex
CREATE INDEX "Activity_leadId_idx" ON "Activity"("leadId");

-- CreateIndex
CREATE INDEX "Activity_projectId_idx" ON "Activity"("projectId");

-- CreateIndex
CREATE INDEX "Contact_leadId_idx" ON "Contact"("leadId");

-- CreateIndex
CREATE INDEX "Contact_clientId_idx" ON "Contact"("clientId");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_userId_idx" ON "AuditLog"("userId");

-- CreateIndex
CREATE INDEX "ScheduleTask_projectId_idx" ON "ScheduleTask"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "TaskDependency_predecessorId_successorId_key" ON "TaskDependency"("predecessorId", "successorId");

-- CreateIndex
CREATE UNIQUE INDEX "Resource_userId_key" ON "Resource"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TaskAssignment_taskId_resourceId_key" ON "TaskAssignment"("taskId", "resourceId");

-- CreateIndex
CREATE INDEX "Todo_assignedToId_idx" ON "Todo"("assignedToId");

-- CreateIndex
CREATE INDEX "Todo_statut_idx" ON "Todo"("statut");

-- CreateIndex
CREATE INDEX "TodoAssignation_userId_idx" ON "TodoAssignation"("userId");

-- CreateIndex
CREATE INDEX "Reminder_rappelAt_idx" ON "Reminder"("rappelAt");

-- CreateIndex
CREATE INDEX "Reminder_envoye_idx" ON "Reminder"("envoye");

-- CreateIndex
CREATE INDEX "TimeClockEntry_resourceId_idx" ON "TimeClockEntry"("resourceId");

-- CreateIndex
CREATE INDEX "TimeClockEntry_clockIn_idx" ON "TimeClockEntry"("clockIn");

-- CreateIndex
CREATE INDEX "TimeClockEntry_projectId_idx" ON "TimeClockEntry"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "CostCode_projectId_code_key" ON "CostCode"("projectId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Account_numero_key" ON "Account"("numero");

-- CreateIndex
CREATE INDEX "Account_type_idx" ON "Account"("type");

-- CreateIndex
CREATE INDEX "Account_numero_idx" ON "Account"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "TaxCode_code_key" ON "TaxCode"("code");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_numero_key" ON "JournalEntry"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_reversalOfId_key" ON "JournalEntry"("reversalOfId");

-- CreateIndex
CREATE INDEX "JournalEntry_sourceType_sourceId_idx" ON "JournalEntry"("sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "JournalEntry_date_idx" ON "JournalEntry"("date");

-- CreateIndex
CREATE INDEX "JournalEntry_statut_idx" ON "JournalEntry"("statut");

-- CreateIndex
CREATE INDEX "JournalLine_accountId_idx" ON "JournalLine"("accountId");

-- CreateIndex
CREATE INDEX "JournalLine_projectId_idx" ON "JournalLine"("projectId");

-- CreateIndex
CREATE INDEX "JournalLine_journalEntryId_idx" ON "JournalLine"("journalEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_numero_key" ON "Invoice"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_quoteId_key" ON "Invoice"("quoteId");

-- CreateIndex
CREATE INDEX "Invoice_clientId_idx" ON "Invoice"("clientId");

-- CreateIndex
CREATE INDEX "Invoice_statut_idx" ON "Invoice"("statut");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_numero_key" ON "Payment"("numero");

-- CreateIndex
CREATE INDEX "Payment_sens_idx" ON "Payment"("sens");

-- CreateIndex
CREATE INDEX "Payment_invoiceId_idx" ON "Payment"("invoiceId");

-- CreateIndex
CREATE INDEX "Payment_billId_idx" ON "Payment"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_numero_key" ON "Bill"("numero");

-- CreateIndex
CREATE INDEX "Bill_vendorId_idx" ON "Bill"("vendorId");

-- CreateIndex
CREATE INDEX "Bill_statut_idx" ON "Bill"("statut");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_numero_key" ON "Expense"("numero");

-- CreateIndex
CREATE INDEX "Expense_projectId_idx" ON "Expense"("projectId");

-- CreateIndex
CREATE INDEX "Expense_vehicleId_idx" ON "Expense"("vehicleId");

-- CreateIndex
CREATE INDEX "Expense_date_idx" ON "Expense"("date");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_fixedAssetId_key" ON "Vehicle"("fixedAssetId");

-- CreateIndex
CREATE INDEX "Vehicle_statut_idx" ON "Vehicle"("statut");

-- CreateIndex
CREATE INDEX "PeriodClosing_dateCloture_idx" ON "PeriodClosing"("dateCloture");

-- CreateIndex
CREATE INDEX "BankTransaction_bankAccountId_idx" ON "BankTransaction"("bankAccountId");

-- CreateIndex
CREATE INDEX "BankTransaction_rapproche_idx" ON "BankTransaction"("rapproche");

-- CreateIndex
CREATE INDEX "LeadMessage_leadId_idx" ON "LeadMessage"("leadId");

-- CreateIndex
CREATE INDEX "Appointment_leadId_idx" ON "Appointment"("leadId");

-- CreateIndex
CREATE INDEX "Soumission_leadId_idx" ON "Soumission"("leadId");

-- CreateIndex
CREATE INDEX "ScheduledJob_status_runAt_idx" ON "ScheduledJob"("status", "runAt");

-- CreateIndex
CREATE INDEX "AvailabilityRule_jourSemaine_idx" ON "AvailabilityRule"("jourSemaine");

-- CreateIndex
CREATE INDEX "AdInsight_platform_date_idx" ON "AdInsight"("platform", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AdInsight_platform_date_campaignId_key" ON "AdInsight"("platform", "date", "campaignId");

-- CreateIndex
CREATE INDEX "ContentPost_statut_idx" ON "ContentPost"("statut");

-- CreateIndex
CREATE INDEX "ContentPost_datePrevue_idx" ON "ContentPost"("datePrevue");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_email_key" ON "WaitlistEntry"("email");

-- CreateIndex
CREATE INDEX "FichePiece_clientId_idx" ON "FichePiece"("clientId");

-- CreateIndex
CREATE INDEX "FichePiece_leadId_idx" ON "FichePiece"("leadId");

-- CreateIndex
CREATE INDEX "FichePiece_projectId_idx" ON "FichePiece"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "MurPiece_ficheId_ordre_key" ON "MurPiece"("ficheId", "ordre");

-- CreateIndex
CREATE INDEX "ElementPiece_ficheId_idx" ON "ElementPiece"("ficheId");

-- CreateIndex
CREATE INDEX "ElementPiece_varianteId_idx" ON "ElementPiece"("varianteId");

-- CreateIndex
CREATE UNIQUE INDEX "VariantePiece_ficheId_ordre_key" ON "VariantePiece"("ficheId", "ordre");

-- CreateIndex
CREATE INDEX "VarianteMurRetire_murId_idx" ON "VarianteMurRetire"("murId");

-- CreateIndex
CREATE INDEX "VarianteElementRetire_elementId_idx" ON "VarianteElementRetire"("elementId");

-- CreateIndex
CREATE UNIQUE INDEX "PartageFichier_jeton_key" ON "PartageFichier"("jeton");

-- CreateIndex
CREATE INDEX "PartageFichier_documentId_idx" ON "PartageFichier"("documentId");

-- CreateIndex
CREATE INDEX "PartageFichier_folderId_idx" ON "PartageFichier"("folderId");

-- CreateIndex
CREATE INDEX "PartageFichier_clientId_idx" ON "PartageFichier"("clientId");

-- CreateIndex
CREATE INDEX "ChatCanal_type_idx" ON "ChatCanal"("type");

-- CreateIndex
CREATE INDEX "ChatMembre_userId_idx" ON "ChatMembre"("userId");

-- CreateIndex
CREATE INDEX "ChatMessage_canalId_createdAt_idx" ON "ChatMessage"("canalId", "createdAt");

-- CreateIndex
CREATE INDEX "ChatMessage_parentId_idx" ON "ChatMessage"("parentId");

-- CreateIndex
CREATE INDEX "ChatPieceJointe_documentId_idx" ON "ChatPieceJointe"("documentId");

-- CreateIndex
CREATE INDEX "ChatMention_userId_idx" ON "ChatMention"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PushAbonnement_endpoint_key" ON "PushAbonnement"("endpoint");

-- CreateIndex
CREATE INDEX "PushAbonnement_userId_idx" ON "PushAbonnement"("userId");

-- CreateIndex
CREATE INDEX "SiteVue_creeLe_idx" ON "SiteVue"("creeLe");

-- CreateIndex
CREATE INDEX "SiteVue_session_idx" ON "SiteVue"("session");

-- CreateIndex
CREATE INDEX "SiteVue_leadId_idx" ON "SiteVue"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "PermisSignal_numero_key" ON "PermisSignal"("numero");

-- CreateIndex
CREATE INDEX "PermisSignal_dateDelivrance_idx" ON "PermisSignal"("dateDelivrance");

-- CreateIndex
CREATE INDEX "PermisSignal_signal_idx" ON "PermisSignal"("signal");

-- CreateIndex
CREATE INDEX "PermisSignal_statut_idx" ON "PermisSignal"("statut");

-- CreateIndex
CREATE INDEX "PermisSignal_leadId_idx" ON "PermisSignal"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "ReferrerMessage_providerId_key" ON "ReferrerMessage"("providerId");

-- CreateIndex
CREATE INDEX "ReferrerMessage_referrerId_createdAt_idx" ON "ReferrerMessage"("referrerId", "createdAt");

-- CreateIndex
CREATE INDEX "EntentePartenaire_referrerId_idx" ON "EntentePartenaire"("referrerId");

-- CreateIndex
CREATE INDEX "EntentePartenaire_statut_idx" ON "EntentePartenaire"("statut");

-- AddForeignKey
ALTER TABLE "Campagne" ADD CONSTRAINT "Campagne_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampagneDestinataire" ADD CONSTRAINT "CampagneDestinataire_campagneId_fkey" FOREIGN KEY ("campagneId") REFERENCES "Campagne"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_responsableId_fkey" FOREIGN KEY ("responsableId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteLineItem" ADD CONSTRAINT "QuoteLineItem_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolderShare" ADD CONSTRAINT "FolderShare_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolderShare" ADD CONSTRAINT "FolderShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_scheduleTaskId_fkey" FOREIGN KEY ("scheduleTaskId") REFERENCES "ScheduleTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_dailyLogId_fkey" FOREIGN KEY ("dailyLogId") REFERENCES "DailyLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleTask" ADD CONSTRAINT "ScheduleTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleTask" ADD CONSTRAINT "ScheduleTask_parentTaskId_fkey" FOREIGN KEY ("parentTaskId") REFERENCES "ScheduleTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleTask" ADD CONSTRAINT "ScheduleTask_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_predecessorId_fkey" FOREIGN KEY ("predecessorId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_successorId_fkey" FOREIGN KEY ("successorId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resource" ADD CONSTRAINT "Resource_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBaseline" ADD CONSTRAINT "ScheduleBaseline_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Todo" ADD CONSTRAINT "Todo_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Todo" ADD CONSTRAINT "Todo_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Todo" ADD CONSTRAINT "Todo_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Todo" ADD CONSTRAINT "Todo_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Todo" ADD CONSTRAINT "Todo_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TodoAssignation" ADD CONSTRAINT "TodoAssignation_todoId_fkey" FOREIGN KEY ("todoId") REFERENCES "Todo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TodoAssignation" ADD CONSTRAINT "TodoAssignation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_todoId_fkey" FOREIGN KEY ("todoId") REFERENCES "Todo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyLog" ADD CONSTRAINT "DailyLog_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyLog" ADD CONSTRAINT "DailyLog_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeClockEntry" ADD CONSTRAINT "TimeClockEntry_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeClockEntry" ADD CONSTRAINT "TimeClockEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeClockEntry" ADD CONSTRAINT "TimeClockEntry_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ScheduleTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeClockEntry" ADD CONSTRAINT "TimeClockEntry_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeClockBreak" ADD CONSTRAINT "TimeClockBreak_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "TimeClockEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeOrder" ADD CONSTRAINT "ChangeOrder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeOrder" ADD CONSTRAINT "ChangeOrder_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostCode" ADD CONSTRAINT "CostCode_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetItem" ADD CONSTRAINT "BudgetItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetItem" ADD CONSTRAINT "BudgetItem_costCodeId_fkey" FOREIGN KEY ("costCodeId") REFERENCES "CostCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "POLineItem" ADD CONSTRAINT "POLineItem_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PunchListItem" ADD CONSTRAINT "PunchListItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PunchListItem" ADD CONSTRAINT "PunchListItem_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxCode" ADD CONSTRAINT "TaxCode_compteTpsAPercevoirId_fkey" FOREIGN KEY ("compteTpsAPercevoirId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxCode" ADD CONSTRAINT "TaxCode_compteTpsCtiId_fkey" FOREIGN KEY ("compteTpsCtiId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxCode" ADD CONSTRAINT "TaxCode_compteTvqAPercevoirId_fkey" FOREIGN KEY ("compteTvqAPercevoirId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxCode" ADD CONSTRAINT "TaxCode_compteTvqRtiId_fkey" FOREIGN KEY ("compteTvqRtiId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_taxCodeId_fkey" FOREIGN KEY ("taxCodeId") REFERENCES "TaxCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_compteProduitId_fkey" FOREIGN KEY ("compteProduitId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_taxCodeId_fkey" FOREIGN KEY ("taxCodeId") REFERENCES "TaxCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_compteBanqueId_fkey" FOREIGN KEY ("compteBanqueId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_compteId_fkey" FOREIGN KEY ("compteId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_taxCodeId_fkey" FOREIGN KEY ("taxCodeId") REFERENCES "TaxCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_compteId_fkey" FOREIGN KEY ("compteId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_taxCodeId_fkey" FOREIGN KEY ("taxCodeId") REFERENCES "TaxCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_compteBanqueId_fkey" FOREIGN KEY ("compteBanqueId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recurringExpenseId_fkey" FOREIGN KEY ("recurringExpenseId") REFERENCES "RecurringExpense"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_compteId_fkey" FOREIGN KEY ("compteId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_taxCodeId_fkey" FOREIGN KEY ("taxCodeId") REFERENCES "TaxCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_compteBanqueId_fkey" FOREIGN KEY ("compteBanqueId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_compteActifId_fkey" FOREIGN KEY ("compteActifId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_compteAmortCumuleId_fkey" FOREIGN KEY ("compteAmortCumuleId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_compteDotationId_fkey" FOREIGN KEY ("compteDotationId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_fixedAssetId_fkey" FOREIGN KEY ("fixedAssetId") REFERENCES "FixedAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodClosing" ADD CONSTRAINT "PeriodClosing_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadMessage" ADD CONSTRAINT "LeadMessage_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Soumission" ADD CONSTRAINT "Soumission_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPost" ADD CONSTRAINT "ContentPost_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FichePiece" ADD CONSTRAINT "FichePiece_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FichePiece" ADD CONSTRAINT "FichePiece_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FichePiece" ADD CONSTRAINT "FichePiece_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FichePiece" ADD CONSTRAINT "FichePiece_mesureParId_fkey" FOREIGN KEY ("mesureParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MurPiece" ADD CONSTRAINT "MurPiece_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementPiece" ADD CONSTRAINT "ElementPiece_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementPiece" ADD CONSTRAINT "ElementPiece_murId_fkey" FOREIGN KEY ("murId") REFERENCES "MurPiece"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementPiece" ADD CONSTRAINT "ElementPiece_referenceId_fkey" FOREIGN KEY ("referenceId") REFERENCES "ElementPiece"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementPiece" ADD CONSTRAINT "ElementPiece_varianteId_fkey" FOREIGN KEY ("varianteId") REFERENCES "VariantePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VariantePiece" ADD CONSTRAINT "VariantePiece_ficheId_fkey" FOREIGN KEY ("ficheId") REFERENCES "FichePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VarianteMurRetire" ADD CONSTRAINT "VarianteMurRetire_varianteId_fkey" FOREIGN KEY ("varianteId") REFERENCES "VariantePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VarianteMurRetire" ADD CONSTRAINT "VarianteMurRetire_murId_fkey" FOREIGN KEY ("murId") REFERENCES "MurPiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VarianteElementRetire" ADD CONSTRAINT "VarianteElementRetire_varianteId_fkey" FOREIGN KEY ("varianteId") REFERENCES "VariantePiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VarianteElementRetire" ADD CONSTRAINT "VarianteElementRetire_elementId_fkey" FOREIGN KEY ("elementId") REFERENCES "ElementPiece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartageFichier" ADD CONSTRAINT "PartageFichier_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartageFichier" ADD CONSTRAINT "PartageFichier_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartageFichier" ADD CONSTRAINT "PartageFichier_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartageFichier" ADD CONSTRAINT "PartageFichier_creeParId_fkey" FOREIGN KEY ("creeParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatCanal" ADD CONSTRAINT "ChatCanal_creeParId_fkey" FOREIGN KEY ("creeParId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMembre" ADD CONSTRAINT "ChatMembre_canalId_fkey" FOREIGN KEY ("canalId") REFERENCES "ChatCanal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMembre" ADD CONSTRAINT "ChatMembre_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_canalId_fkey" FOREIGN KEY ("canalId") REFERENCES "ChatCanal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatPieceJointe" ADD CONSTRAINT "ChatPieceJointe_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatPieceJointe" ADD CONSTRAINT "ChatPieceJointe_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatReaction" ADD CONSTRAINT "ChatReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatReaction" ADD CONSTRAINT "ChatReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMention" ADD CONSTRAINT "ChatMention_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMention" ADD CONSTRAINT "ChatMention_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushAbonnement" ADD CONSTRAINT "PushAbonnement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PermisSignal" ADD CONSTRAINT "PermisSignal_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferrerMessage" ADD CONSTRAINT "ReferrerMessage_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "Referrer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntentePartenaire" ADD CONSTRAINT "EntentePartenaire_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "Referrer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

