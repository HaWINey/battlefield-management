/**
 * Pont MCP — module documents (plan 18) : navigateur de Fichiers (dossiers, classement, documents texte / tableau créés
 * dans le CRM, liens publics de partage). Voir modules/leads.ts pour le modèle.
 *
 * Déjà couvert ailleurs : fichiers_crm (photos / vidéos seulement) et fichier_vers_postiz (lib/mcp/outils-marketing.ts).
 * Téléversement (vidéothèque, phase 1) : en deux étapes par un lien à usage unique (documents.televerserPreparer puis
 * documents.televerserConfirmer), ou depuis un lien https (documents.importerUrl) — lib/fichiers/televersement-jeton.ts.
 */
import {
  chercherDestinations,
  classerDocuments,
  contenuDossier,
  createFolder,
  creerArborescence,
  deleteFolder,
  moveDocuments,
  moveFolder,
  renameDocument,
  renameFolder,
  setDocumentCategorie,
  shareFolder,
} from "@/app/(app)/documents/actions";
import { creerDocumentVide, sauverDocument } from "@/app/(app)/documents/edition-actions";
import { creerLien, liensDe, revoquerLien } from "@/app/(app)/documents/partage-actions";
import { confirmerTeleversementFichier, importerFichierUrl, preparerTeleversementFichier } from "@/app/(app)/documents/televersement-actions";
import { deleteDocument, noterDocument } from "@/lib/actions/documents";
import { pagePermise } from "@/lib/securite/permissions";
import { lireEmplacement, CATEGORIES } from "@/lib/fichiers/emplacements";
import { S, liste, nombre, str, strOu, booleen, type ActionMcp } from "../types";

type Cat = (typeof CATEGORIES)[number];

/** Types acceptés par le téléversement par lien (lib/fichiers/signature.ts). */
const TYPES_TELEVERSEMENT = ["video/mp4", "video/quicktime", "image/jpeg", "image/png"] as const;

const EMPLACEMENT =
  "Emplacement du navigateur de Fichiers : accueil | recents | non-classes | dossiers | clients | prospects | client:<id> | client:<id>:<CAT> | lead:<id> | lead:<id>:<CAT> | dossier:<id> | cat:<CAT> (CAT = SOUMISSION, PHOTO, FACTURE, RAPPORT, AUTRE). Voir documents.destinations.";

/** Utilisateur courant (acteur MCP) avec accès à la page Fichiers, comme app/(app)/documents/page.tsx. */
async function utilisateurFichiers() {
  const { requireUser } = await import("@/lib/session");
  const user = await requireUser();
  if (!pagePermise(user.role, "/documents")) throw new Error("Accès refusé : ton rôle n'a pas la page Fichiers.");
  return user;
}

export const ACTIONS_DOCUMENTS: ActionMcp[] = [
  // ── Téléversement par lien à usage unique (vidéothèque, phase 1) ───────────
  {
    nom: "documents.televerserPreparer",
    module: "documents",
    outil: "fichier_televerser_preparer",
    categorie: "interne",
    description:
      "ÉTAPE 1 pour mettre un fichier (vidéo ou image) dans les Fichiers du CRM : annonce le fichier (nom, type, taille en octets) et reçoit un lien d'envoi à USAGE UNIQUE, valable 15 minutes, avec la commande curl prête à lancer depuis le dossier du fichier. Types permis : video/mp4, video/quicktime, image/jpeg, image/png ; 300 Mo au plus (au-delà de 90 Mo, la commande envoie le fichier en morceaux). Rangé par défaut dans le dossier « Vidéothèque » (créé au besoin) ; sinon dossierId, clientId, projectId ou leadId. Rien n'est rangé tant que fichier_televerser_confirmer n'est pas appelé. Aucun message envoyé.",
    schema: {
      type: "object",
      properties: {
        nom: S.texte("Nom du fichier, avec son extension (ex. Rose_Visite_terrain_9x16.mp4)"),
        mime: S.choix(TYPES_TELEVERSEMENT, "Type du fichier"),
        taille: S.nombre("Taille exacte en octets (wc -c < fichier)"),
        sha256: S.texte("Empreinte sha256 du fichier, 64 caractères hexadécimaux (facultatif : vérifiée à la confirmation)"),
        dossierId: S.id("Dossier de Fichiers (défaut : dossier « Vidéothèque »)"),
        clientId: S.id("Rattacher au client (facultatif)"),
        projectId: S.id("Rattacher au projet (facultatif)"),
        leadId: S.id("Rattacher au lead (facultatif)"),
      },
      required: ["nom", "mime", "taille"],
    },
    appeler: (a) =>
      preparerTeleversementFichier({
        nom: str(a.nom), mime: str(a.mime), taille: nombre(a.taille) ?? 0, sha256: strOu(a.sha256) ?? null,
        dossierId: strOu(a.dossierId) ?? null, clientId: strOu(a.clientId) ?? null, projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null,
      }),
  },
  {
    nom: "documents.televerserConfirmer",
    module: "documents",
    outil: "fichier_televerser_confirmer",
    categorie: "interne",
    description:
      "ÉTAPE 2, après la commande curl de fichier_televerser_preparer : vérifie le fichier reçu (taille annoncée, type réel lu de ses premiers octets, sha256 s'il a été fourni) et le range dans Fichiers. Pour une vidéo : durée et dimensions (ffprobe), lecture immédiate assurée (boîte moov mise en tête sans réencodage) et image d'aperçu JPEG tirée à 1 s, rangée à côté. Renvoie documentId, posterId, duree (secondes), dimensions et taille. Aucun message envoyé.",
    schema: { type: "object", properties: { uploadId: S.id("uploadId rendu par fichier_televerser_preparer") }, required: ["uploadId"] },
    appeler: (a) => confirmerTeleversementFichier(str(a.uploadId)),
  },
  {
    nom: "documents.importerUrl",
    module: "documents",
    outil: "fichier_importer_url",
    categorie: "interne",
    description:
      "Met dans Fichiers un fichier DÉJÀ en ligne, depuis un lien https public qui mène au fichier lui-même (vidéo MP4 / MOV ou image JPEG / PNG ; une page YouTube n'est pas un fichier). 300 Mo et 60 secondes au plus ; adresses internes refusées. Même résultat que fichier_televerser_confirmer : documentId, posterId, duree, dimensions, taille. Rangé par défaut dans le dossier « Vidéothèque ». Aucun message envoyé.",
    schema: {
      type: "object",
      properties: {
        url: S.texte("Lien https du fichier"),
        nom: S.texte("Nom à donner au fichier (facultatif : sinon celui du lien)"),
        dossierId: S.id("Dossier de Fichiers (défaut : dossier « Vidéothèque »)"),
        clientId: S.id("Rattacher au client (facultatif)"),
        projectId: S.id("Rattacher au projet (facultatif)"),
        leadId: S.id("Rattacher au lead (facultatif)"),
      },
      required: ["url"],
    },
    appeler: (a) =>
      importerFichierUrl({
        url: str(a.url), nom: strOu(a.nom) ?? null,
        dossierId: strOu(a.dossierId) ?? null, clientId: strOu(a.clientId) ?? null, projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null,
      }),
  },
  {
    nom: "documents.createFolder",
    module: "documents",
    outil: "dossier_creer",
    categorie: "interne",
    description: "Crée un dossier dans les Fichiers (à la racine de « Mes dossiers » ou dans un dossier parent ; un sous-dossier d'un dossier de client appartient au même client).",
    schema: { type: "object", properties: { nom: S.texte("Nom du dossier"), parentId: S.id("Dossier parent (vide = racine)") }, required: ["nom"] },
    appeler: (a) => createFolder(str(a.nom), strOu(a.parentId) ?? null),
  },
  {
    nom: "documents.creerArborescence",
    module: "documents",
    categorie: "interne",
    description:
      "Crée d'un coup une arborescence de dossiers (chemins relatifs, ex. « Chantier/Photos/Avant ») sous un dossier parent, ou à la racine d'un client / projet / prospect (`pour`). Crée toujours une nouvelle copie (rien n'est fusionné). Renvoie chemin → id.",
    schema: {
      type: "object",
      properties: {
        parentId: S.id("Dossier parent (vide = racine)"),
        dossiers: S.liste("Chemins de dossiers (ex. « Chantier/Photos »)"),
        clientId: S.id("Sans parent : appartient à ce client"),
        projectId: S.id("Sans parent : appartient à ce projet (prioritaire)"),
        leadId: S.id("Sans parent : appartient à ce prospect"),
      },
      required: ["dossiers"],
    },
    appeler: (a) => {
      const pour = { clientId: strOu(a.clientId), projectId: strOu(a.projectId), leadId: strOu(a.leadId) };
      return creerArborescence(strOu(a.parentId) ?? null, liste(a.dossiers), pour.clientId || pour.projectId || pour.leadId ? pour : undefined);
    },
  },
  {
    nom: "documents.renameFolder",
    module: "documents",
    categorie: "interne",
    description: "Renomme un dossier (admin, créateur, ou bureau pour un dossier de client).",
    schema: { type: "object", properties: { id: S.id("Dossier"), nom: S.texte("Nouveau nom") }, required: ["id", "nom"] },
    appeler: (a) => renameFolder(str(a.id), str(a.nom)),
  },
  {
    nom: "documents.moveFolder",
    module: "documents",
    categorie: "interne",
    description: "Déplace un dossier dans un autre (ou à la racine) — seulement parmi les dossiers du même client (ou parmi « Mes dossiers »), jamais dans lui-même.",
    schema: { type: "object", properties: { id: S.id("Dossier à déplacer"), parentId: S.id("Dossier de destination (vide = racine)") }, required: ["id"] },
    appeler: (a) => moveFolder(str(a.id), strOu(a.parentId) ?? null),
  },
  {
    nom: "documents.shareFolder",
    module: "documents",
    categorie: "interne",
    description:
      "Partage un dossier avec des membres de l'ÉQUIPE (comptes internes actifs seulement, jamais un sous-traitant ni un lien public) : REMPLACE la liste des personnes qui y ont accès (liste vide = plus de partage). Rien n'est envoyé.",
    schema: { type: "object", properties: { id: S.id("Dossier"), userIds: S.liste("Utilisateurs avec qui partager (remplace la liste)") }, required: ["id", "userIds"] },
    appeler: (a) => shareFolder(str(a.id), liste(a.userIds)),
  },
  {
    nom: "documents.deleteFolder",
    module: "documents",
    categorie: "suppression",
    description:
      "Supprime un dossier AVEC tout son contenu (sous-dossiers, fichiers, partages et liens publics) : définitif dans le CRM (fichiers récupérables 90 jours sur le NAS seulement). Voir documents.contenuDossier avant.",
    schema: { type: "object", properties: { id: S.id("Dossier") }, required: ["id"] },
    appeler: (a) => deleteFolder(str(a.id)),
  },
  {
    nom: "documents.moveDocuments",
    module: "documents",
    categorie: "interne",
    description: "Déplace des fichiers dans un dossier (ou à la racine). Dans un dossier de client, les fichiers non liés prennent le lien de ce client / projet / prospect.",
    schema: { type: "object", properties: { ids: S.liste("Fichiers (Document)"), folderId: S.id("Dossier de destination (vide = racine)") }, required: ["ids"] },
    appeler: (a) => moveDocuments(liste(a.ids), strOu(a.folderId) ?? null),
  },
  {
    nom: "documents.classerDocuments",
    module: "documents",
    outil: "fichiers_classer",
    categorie: "interne",
    description:
      "Classe des fichiers à un emplacement (comme « Classer dans… ») : dossier:<id> → rangés dans le dossier ; client:<id>[:CAT] / lead:<id>[:CAT] → reliés à ce client / prospect (et catégorie) ; cat:<CAT> → catégorie. Ne supprime rien. 500 fichiers max.",
    schema: { type: "object", properties: { ids: S.liste("Fichiers (Document)"), emplacement: S.texte(EMPLACEMENT) }, required: ["ids", "emplacement"] },
    appeler: (a) => classerDocuments(liste(a.ids), str(a.emplacement)),
  },
  {
    nom: "documents.setDocumentCategorie",
    module: "documents",
    categorie: "interne",
    description: "Change la catégorie d'un fichier (corrige le classement automatique).",
    schema: { type: "object", properties: { id: S.id("Fichier (Document)"), categorie: S.choix(CATEGORIES, "Catégorie") }, required: ["id", "categorie"] },
    appeler: (a) => setDocumentCategorie(str(a.id), str(a.categorie) as Cat),
  },
  {
    nom: "documents.renameDocument",
    module: "documents",
    categorie: "interne",
    description: "Renomme un fichier (bureau, ou la personne qui l'a ajouté) ; l'extension est gardée si on l'omet.",
    schema: { type: "object", properties: { id: S.id("Fichier (Document)"), nom: S.texte("Nouveau nom") }, required: ["id", "nom"] },
    appeler: (a) => renameDocument(str(a.id), str(a.nom)),
  },
  {
    nom: "documents.noter",
    module: "documents",
    categorie: "interne",
    description: "Écrit (ou retire, avec une note vide) la note de l'équipe sur une photo ou un fichier : ce qu'il faut remarquer ou surveiller (« fissure dans le coin nord », « tuyau derrière ce mur »). Interne, jamais montrée au client.",
    schema: { type: "object", properties: { id: S.id("Fichier (Document)"), note: S.texte("Note (vide = retirer)") }, required: ["id"] },
    appeler: (a) => noterDocument(str(a.id), str(a.note)),
  },
  {
    nom: "documents.deleteDocument",
    module: "documents",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un fichier du CRM (fiche, fichier, miniatures ; sauf si le fichier sert encore, ex. PDF d'un devis). Récupérable 90 jours sur le NAS seulement.",
    schema: { type: "object", properties: { id: S.id("Fichier (Document)") }, required: ["id"] },
    appeler: (a) => deleteDocument(str(a.id)),
  },
  {
    nom: "documents.edition_creerDocumentVide",
    module: "documents",
    categorie: "interne",
    description: "Crée un document texte (Markdown) ou un tableau (CSV) vide à un emplacement des Fichiers ; on le remplit ensuite par documents.edition_sauverDocument.",
    schema: {
      type: "object",
      properties: { emplacement: S.texte(EMPLACEMENT), genre: S.choix(["texte", "tableau"], "Défaut texte"), nom: S.texte("Nom du document") },
      required: ["emplacement", "nom"],
    },
    appeler: (a) => creerDocumentVide(str(a.emplacement), str(a.genre) === "tableau" ? "tableau" : "texte", str(a.nom)),
  },
  {
    nom: "documents.edition_sauverDocument",
    module: "documents",
    categorie: "interne",
    description:
      "REMPLACE tout le contenu d'un document texte / tableau créé dans le CRM (2 Mo max). `version` = celle lue par documents.lireDocument (refus si modifié ailleurs entre-temps) ; sans version, la version actuelle est relue (écrase).",
    schema: { type: "object", properties: { id: S.id("Document"), contenu: S.texte("Nouveau contenu complet"), version: S.texte("Version lue par documents.lireDocument") }, required: ["id", "contenu"] },
    appeler: async (a) => {
      const id = str(a.id);
      let version = str(a.version);
      if (!version) {
        const { lireDocument } = await import("@/lib/fichiers/edition");
        version = (await lireDocument(await utilisateurFichiers(), id)).version;
      }
      return sauverDocument(id, typeof a.contenu === "string" ? a.contenu : str(a.contenu), version);
    },
  },
  {
    nom: "documents.partage_creerLien",
    module: "documents",
    categorie: "sortant",
    description:
      "Crée un LIEN PUBLIC de partage (accessible sans compte par quiconque a l'adresse) vers un fichier, un dossier ou un client / une section d'un client ; lecture seule ou téléchargement permis, durée 7, 30, 90 jours ou sans fin. Renvoie l'adresse.",
    schema: {
      type: "object",
      properties: {
        documentId: S.id("Fichier à partager"),
        emplacement: S.texte("Ou : dossier:<id>, client:<id> ou client:<id>:<CAT>"),
        telechargement: S.bool("Permettre le téléchargement (défaut non)"),
        jours: { type: "number", enum: [7, 30, 90], description: "Durée en jours ; absent = sans fin" },
      },
    },
    appeler: (a) =>
      creerLien({ documentId: strOu(a.documentId), emplacement: strOu(a.emplacement) }, booleen(a.telechargement), nombre(a.jours) ?? null),
  },
  {
    nom: "documents.partage_revoquerLien",
    module: "documents",
    categorie: "interne",
    description: "Révoque un lien public de partage (l'adresse cesse de fonctionner). id = celui de documents.liensPartage.",
    schema: { type: "object", properties: { id: S.id("Lien de partage") }, required: ["id"] },
    appeler: (a) => revoquerLien(str(a.id)),
  },
  // ── Lectures ──
  {
    nom: "documents.contenuDossier",
    module: "documents",
    categorie: "lecture",
    description: "Ce que la suppression d'un dossier emporterait : nombre de sous-dossiers et de fichiers.",
    schema: { type: "object", properties: { id: S.id("Dossier") }, required: ["id"] },
    appeler: (a) => contenuDossier(str(a.id)),
  },
  {
    nom: "documents.parcourir",
    module: "documents",
    outil: "fichiers_parcourir",
    categorie: "lecture",
    description:
      "Contenu d'un emplacement des Fichiers (dossiers, fichiers de tout type, soumissions) comme le navigateur : nom, id, catégorie, date, ajouté par, taille, modifiable / éditable dans le CRM. Avec `recherche` : résultats dans TOUT ce qui est accessible. 50 éléments max.",
    schema: { type: "object", properties: { emplacement: S.texte(`${EMPLACEMENT} Défaut : accueil.`), recherche: S.texte("Mot cherché dans les noms (tous les Fichiers)") } },
    appeler: async (a) => {
      const user = await utilisateurFichiers();
      const { vueEmplacement } = await import("@/lib/fichiers/explorateur");
      const v = await vueEmplacement(user, lireEmplacement(str(a.emplacement)), str(a.recherche));
      const elements = v.elements.slice(0, 50).map((e) =>
        e.genre === "dossier"
          ? { genre: e.genre, emplacement: e.cle, nom: e.nom, detail: e.detail, dossierId: e.libre?.id }
          : e.genre === "fichier"
            ? { genre: e.genre, id: e.id, nom: e.nom, mime: e.mime, taille: e.taille, categorie: e.categorie, date: e.date, ajoutePar: e.ajoutePar, origine: e.origine, modifiable: e.modifiable, editable: e.editable }
            : { genre: e.genre, id: e.id, nom: e.nom, statut: e.statut, total: e.total, date: e.date, origine: e.origine },
      );
      return { emplacement: v.cle, titre: v.titre, fil: v.fil, total: v.elements.length, tronque: v.tronque || v.elements.length > 50, elements };
    },
  },
  {
    nom: "documents.destinations",
    module: "documents",
    categorie: "lecture",
    description: "Cherche des emplacements où classer des fichiers (dossiers, clients, prospects) par nom ; renvoie la clé d'emplacement à passer à documents.classerDocuments.",
    schema: { type: "object", properties: { recherche: S.texte("Nom cherché (vide = premiers)") } },
    appeler: (a) => chercherDestinations(str(a.recherche)),
  },
  {
    nom: "documents.liensPartage",
    module: "documents",
    categorie: "lecture",
    description:
      "Liens publics de partage actifs (non révoqués ; expirés signalés) : d'un fichier, d'un emplacement (dossier:<id>, client:<id>[:CAT]) ou, sans argument, tous. Adresse, nom, téléchargement permis, expiration, vues, créé par.",
    schema: { type: "object", properties: { documentId: S.id("Fichier"), emplacement: S.texte("Ou : dossier:<id>, client:<id>, client:<id>:<CAT>") } },
    appeler: async (a) => {
      const documentId = strOu(a.documentId);
      const emplacement = strOu(a.emplacement);
      const l = await liensDe(documentId || emplacement ? { documentId, emplacement } : null);
      return l.slice(0, 50);
    },
  },
  {
    nom: "documents.lireDocument",
    module: "documents",
    categorie: "lecture",
    description: "Lit le contenu d'un document texte (Markdown) ou d'un tableau (CSV) CRÉÉ DANS LE CRM, avec sa version (à passer à documents.edition_sauverDocument).",
    schema: { type: "object", properties: { id: S.id("Document") }, required: ["id"] },
    appeler: async (a) => {
      const { lireDocument } = await import("@/lib/fichiers/edition");
      const r = await lireDocument(await utilisateurFichiers(), str(a.id));
      return { id: r.doc.id, nom: r.doc.nom, genre: r.genre, version: r.version, contenu: r.contenu.slice(0, 200_000), tronque: r.contenu.length > 200_000 };
    },
  },
];
