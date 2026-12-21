/**
 * Actions du CRM VOLONTAIREMENT non pilotables par le MCP (plan 18). couverture.test.ts (bloquant au build) exige que
 * TOUTE action serveur soit soit dans le catalogue (importée par un module de modules/), soit ici avec sa raison.
 * Nouvelle fonction du CRM = l'ajouter au catalogue ; ne l'exclure que pour une raison de la liste ci-dessous.
 */

/** Dossiers entiers exclus (préfixe du chemin sous src/, sans extension). */
export const DOSSIERS_EXCLUS: Record<string, string> = {
  "app/(portail)/": "portail des sous-traitants (gens de l'extérieur)",
  "app/portail-activation/": "page publique d'activation",
  "app/partenaire/": "page publique des partenaires",
  "app/fournisseur/": "page publique des fournisseurs",
  "app/sous-traitant/": "page publique des sous-traitants",
  "app/infolettre/": "page publique de l'infolettre",
  "app/invitation/": "page publique d'invitation",
  "app/oauth/": "autorisation OAuth du connecteur",
  "app/(auth)/": "connexion",
  "app/(app)/admin/(console)/": "console de la plateforme",
  "app/(app)/admin/utilisateurs/": "comptes et rôles",
  "app/(app)/admin/gmail/": "boîte Gmail connectée (jetons)",
  "app/(app)/parametres/integrations/": "intégrations et jetons",
  "app/(app)/securite/": "2FA et approbations IA",
  "lib/actions/auth": "déconnexion",
  "lib/actions/organisation": "changement d'entreprise de la session",
  "lib/actions/cles-api": "clés de l'API publique (jetons) : créer ou révoquer un identifiant, jamais par le MCP",
  "app/(app)/terminal/": "TERMINAL DU SERVEUR : jamais pilotable par le MCP (décision de l'admin, 2026-11-21)",
  "app/api/terminal/": "TERMINAL DU SERVEUR : jamais pilotable par le MCP (décision de l'admin, 2026-11-21)",
  "app/v/": "page publique de la carte d'affaires QR des vendeurs du porte-à-porte (visiteurs sans compte)",
  "app/(app)/demarrage/": "assistant de démarrage de l'interface (étapes à cocher ; l'invitation de membres = comptes)",
};

/** Actions exclues une à une : « chemin sous src/ sans extension#nomExporté » → raison. */
export const ACTIONS_EXCLUES: Record<string, string> = {
  "app/(app)/estimations/historique/actions-donnees#supprimerToutAction": "efface tout l'historique : trop destructeur pour un agent",
  "app/(app)/fiches/croquis-actions#ajouterPhotoMur": "exige un fichier téléversé (photo)",
  "app/(app)/fiches/[id]/croquis/methodes/plan-actions#pagePlanPdf": "exige un fichier téléversé (PDF de plan) ; le rend seulement en image, rien n'est enregistré",
  "app/(app)/parametres/marque/actions#deposerFichierMarque": "exige un fichier téléversé",
  "app/(app)/admin/entreprise/actions#deposerSpecimenCheque": "exige un fichier téléversé (spécimen de chèque)",
  "app/(app)/marketing/actions#createContentPost": "doublon de l'outil MCP enregistrer_script",
  "app/(app)/marketing/actions#setContentPostStatus": "doublon de l'outil MCP enregistrer_script",
  "app/(app)/documents/postiz-actions#envoyerAPostiz": "doublon de l'outil MCP fichier_vers_postiz",
  "app/(app)/documents/actions#peutVoirDossier": "aide interne de contrôle d'accès (reçoit l'utilisateur), pas une action",
  "app/(app)/dashboard/weather-actions#updateWeatherLocation": "préférence d'affichage de la météo du tableau de bord",
  "lib/actions/menu#enregistrerPagesMasquees": "préférence d'affichage personnelle : pages de la barre latérale de l'utilisateur",
  "lib/actions/timeclock#clockIn": "poinçon mobile de l'utilisateur lui-même (GPS/photo) ; saisie déléguée = timeclock.createEntry",
  "lib/actions/timeclock#clockOut": "poinçon mobile de l'utilisateur lui-même (GPS/photo) ; saisie déléguée = timeclock.updateEntry",
  "lib/actions/timeclock#startBreak": "pause du poinçon mobile de l'utilisateur lui-même",
  "lib/actions/timeclock#endBreak": "pause du poinçon mobile de l'utilisateur lui-même",
  "lib/actions/timeclock#kioskPunch": "kiosque à NIP (tablette)",
  "server/pap/terrain#commencerQuartAction": "poinçon mobile de l'utilisateur lui-même (quart de porte-à-porte : sa feuille de temps + GPS du téléphone) ; quarts lus par pap.resumeQuart / pap.equipe",
  "app/(app)/parametres/integrations/actions#revoquerMcpAction": "jetons : révocation des jetons du connecteur Claude (sécurité ; un connecteur ne coupe ni ne rétablit ses propres accès)",
  "app/(app)/widgets/telephone/actions#creerLienWidgets": "jetons : crée un lien de lecture des widgets dont le jeton secret n'est montré qu'une fois, à la personne, sur son écran (jamais par le connecteur) ; lecture et révocation = widgets.jetonsLister / widgets.jetonRevoquer",
  "app/(app)/equipe/kiosques/actions#codeAppareilKiosque": "jetons : rend un code d'appairage secret (usage unique, 10 min) d'une tablette de pointage, montré seulement à l'écran de l'ADMIN ; création sans code, liste et révocation = equipe.kiosqueCreer / equipe.kiosquesLister / equipe.kiosqueRevoquer",
  "server/pap/terrain#terminerQuartAction": "poinçon mobile de l'utilisateur lui-même (fin du quart de porte-à-porte : feuille de temps + GPS du téléphone)",
};
