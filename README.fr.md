<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/battlefield-logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/battlefield-logo-light.png">
    <img src="assets/battlefield-logo-light.png" alt="Battlefield Management" width="360">
  </picture>
</h1>

<p align="center"><a href="https://battlefieldmanagement.com"><b>battlefieldmanagement.com</b></a> · Site officiel</p>

<p align="center"><b>Français</b> · <a href="README.md">English</a></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-Sustainable%20Use%201.0-F26419" alt="Licence : Sustainable Use License 1.0"></a>
  <img src="https://img.shields.io/badge/Next.js-14-black?logo=nextdotjs" alt="Next.js 14">
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16">
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white" alt="Docker Compose">
  <img src="https://img.shields.io/badge/auto--h%C3%A9berg%C3%A9-oui-2E7D32" alt="Auto-hébergé">
  <img src="https://img.shields.io/badge/langue-Fran%C3%A7ais%20(Qu%C3%A9bec)-0055A4" alt="Français (Québec)">
  <img src="https://img.shields.io/badge/MCP-Claude-D97757" alt="Connecteur MCP pour Claude">
  <img src="https://img.shields.io/badge/IA-apporte%20ta%20cl%C3%A9-6E56CF" alt="IA : apporte ta propre clé">
</p>

<p align="center"><b>Prends le contrôle du terrain. Leads, soumissions, chantiers, équipe et comptabilité dans un seul poste de commande, auto-hébergé.</b></p>

## Le mot de Maverick

Salut à tous,

Moi, c'est Maverick, jeune entrepreneur en terrassement et rénovation. Mon parcours entrepreneurial a commencé il y a plusieurs années, mais depuis deux ans, j'opère principalement dans les domaines mentionnés plus haut. La gestion de ma compagnie était facile au début, quand c'était juste moi. Mais au fur et à mesure que la demande et mon entreprise ont grandi, je n'avais aucun système pour gérer mes leads, soumissions, projets et paiements. J'ai essayé Jobber, mais très peu satisfait de leur service et du prix exorbitant, j'ai annulé mon abonnement. Pendant quelque temps, je faisais tout sur Excel et sur papier, mais le tout était très long et peu efficace.

Il y a un an, je me suis acheté un serveur personnel pour gosser sur mes projets. C'est en même temps que j'ai découvert le vibe coding! Alors je me suis lancé la mission de créer mon propre système pour gérer ma compagnie selon mes besoins. D'où vient le nom Battlefield Management : chaque jour en tant qu'entrepreneur est un combat, du moins pour moi. Au début, le logiciel était très simple : une façon pour moi de keep track de mes leads, clients, projets et horaires. Puis, au fur et à mesure que je l'utilisais, j'ajoutais ce que je voulais avoir.

Alors voici la première version de mon logiciel CRM/ERP. Le tout n'est pas parfait et est entièrement vibe codé : Opus 5.5 et Fable 5.2 ont travaillé overtime là-dessus!

Je l'offre ici gratuitement pour usage personnel et pour votre entreprise, si vous voulez l'héberger vous-même! La prise en main complète et la version payante s'en viennent bientôt, mais si vous voulez un abonnement tout de suite, écrivez-moi pis je vais regarder ce que je peux faire. Si vous avez des questions ou des améliorations à proposer, n'hésitez surtout pas à me contacter à info@battlefieldmanagement.com.

Bon succès à tous! Si vous l'utilisez, envoyez-moi des photos de vous en train de l'utiliser!

<p align="center">
  <img src="assets/app-tableau-de-bord.webp" alt="Capture du tableau de bord « Ma journée » avec des données fictives : signé ce mois, à encaisser, en retard, file d'appels et les 7 prochains jours de rendez-vous et de débuts de chantier." width="820">
</p>

Battlefield Management est un CRM et un logiciel de gestion de chantiers pour les entrepreneurs en rénovation et en
construction du Québec. Il couvre tout le cycle, du premier clic sur une pub jusqu'à la fin de la garantie : une IA
répond à tes leads la nuit, tu envoies une soumission en trois gammes le soir même, le client signe en ligne, le projet
se planifie tout seul et chaque coût atterrit dans son chantier. Le tout tourne sur ton serveur, en français, et se
pilote au complet depuis Claude grâce au connecteur MCP intégré.

> **Apporte ta propre IA.** Le CRM ne fournit aucun modèle d'IA et n'inclut aucun crédit. Chaque entreprise branche
> sa propre clé (OpenRouter, Anthropic, Replicate…) ou son propre serveur (Whisper) et paie directement son
> fournisseur. Sans clé, le CRM fonctionne au complet, simplement sans les fonctions IA. Voir [Modèles IA](#modèles-ia).

**Gratuit pour ton entreprise.** Tu peux l'installer et l'utiliser pour faire rouler ta propre entreprise, sans frais.
Tu ne peux pas le revendre ni l'offrir comme service à d'autres entreprises. Voir [Licence](#licence).

_English version: [README.md](README.md)._

L'entreprise fictive des données d'exemple s'appelle **Exemple Construction** : renomme-la et règle ta propre identité
dans l'application (voir [Identité de l'entreprise](#identité-de-lentreprise)).

## Sommaire

- [Le mot de Maverick](#le-mot-de-maverick)
- [Installer](#installer)
- [Installer avec un agent IA](#installer-avec-un-agent-ia)
- [Comment ça marche](#comment-ça-marche)
- [Fonctionnalités](#fonctionnalités)
- [Piloter avec Claude (MCP)](#piloter-avec-claude-mcp)
- [Modèles IA](#modèles-ia)
- [Intégrations optionnelles](#intégrations-optionnelles)
- [Comparatif](#comparatif)
- [Ce qui quitte votre serveur](#ce-qui-quitte-votre-serveur)
- [Sécurité](#sécurité)
- [Développement et tests](#développement-et-tests)
- [Sauvegardes](#sauvegardes)
- [FAQ](#faq)
- [Feuille de route](#feuille-de-route)
- [Contribuer](#contribuer)
- [Licence](#licence)

## Installer

Prérequis : Docker et Docker Compose v2, 4 Go de RAM libres (la construction de l'image en demande davantage : la
vérification de types utilise jusqu'à 8 Go).

```bash
git clone https://github.com/HaWINey/battlefield-management && cd battlefield-management && cp .env.example .env && docker compose up -d
```

Avant le premier `docker compose up`, remplis au minimum ces variables dans `.env` :

| Variable | Valeur |
|---|---|
| `POSTGRES_PASSWORD` | un mot de passe fort |
| `AUTH_SECRET` | `openssl rand -base64 32` (ne plus jamais le changer ensuite) |
| `APP_ENCRYPTION_KEY` | `openssl rand -base64 32` (nécessaire pour la 2FA) |
| `INTAKE_SECRET` | `openssl rand -hex 32` (appels machine : tâches périodiques, formulaire du site) |
| `AUTH_URL` | `http://localhost:3010` en local, sinon l'URL publique (`https://crm.example.com`) |
| `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` | le premier compte super-administrateur |

Étape par étape, en construisant l'image toi-même :

```bash
git clone https://github.com/HaWINey/battlefield-management && cd battlefield-management
cp .env.example .env          # puis remplir les variables ci-dessus
docker compose up -d --build
docker compose logs -f crm-app
```

Au démarrage, `docker-entrypoint.sh` fait tout seul :

1. attend PostgreSQL ;
2. sauvegarde la base (`pg_dump`) dans `./backups/demarrage/` si elle contient déjà des données ;
3. applique les migrations (`prisma migrate deploy`) ; elles créent aussi l'organisation de départ
   « Exemple Construction » (`org_principale`) ;
4. vérifie que le schéma de l'image correspond à la base (sinon arrêt) ;
5. lance le seed idempotent (`prisma/seed.ts`) qui crée le super-administrateur à partir de `SUPERADMIN_EMAIL` et
   `SUPERADMIN_PASSWORD` (le mot de passe n'est utilisé qu'à la création, jamais réappliqué).

L'application écoute sur **http://127.0.0.1:3010** (variable `APP_PORT`). Pour un accès public (téléphone au
chantier), place-la derrière un proxy inverse HTTPS (Caddy, nginx, Traefik, tunnel Cloudflare…) et mets `AUTH_URL` à
jour.

Commandes utiles :

```bash
# Relancer le seed à la main
docker compose exec crm-app tsx prisma/seed.ts

# Catalogue de départ de l'estimateur et plan comptable (scripts ponctuels, image « outils »)
scripts/crm-script.sh app/prisma/seed-estimateur.ts --go
scripts/crm-script.sh app/prisma/seed-accounting.ts

# Inviter un administrateur de la plateforme par courriel (lien d'activation 72 h)
scripts/crm-script.sh app/prisma/creer-admin-plateforme.ts admin@example.com "Prénom Nom"
```

> Les scripts de `scripts/` supposent l'image « outils » (étape `build` du Dockerfile, taguée `crm-outils:latest`) et
> un fichier `.env` à la racine du dépôt ; adapte les chemins à ton installation.

Rôles PostgreSQL recommandés en production (à appliquer une fois, voir les fichiers) :
`migrations-manuelles/2026-11-16-crm-app.sql` (RLS, puis `DATABASE_URL_APP`) et
`migrations-manuelles/2026-11-15-mcp-readonly.sql` (puis `DATABASE_URL_MCP_READONLY`).

### Identité de l'entreprise

L'identité se règle **dans l'application**, par organisation :

- **Fiche de l'entreprise** (`/admin/entreprise`, aussi dans Réglages) : nom commercial, raison sociale, NEQ, licence
  RBQ, numéros de TPS/TVQ, adresse, téléphones, courriel, site Web, représentant légal, signature des communications,
  conditions de paiement, virement Interac, garantie par défaut. Ces données alimentent les PDF, contrats, factures,
  courriels et pages publiques.
- **Paramètres › Marque** : logo, couleurs, police, arrondis et signature des messages.
- **Réglages** : créneaux de rendez-vous, relances, modèles de messages, rabais de signature, etc.
- **Paramètres › Intégrations** : comptes Google, Meta, Postiz, ChatbotX de chaque entreprise.

Quelques variables d'environnement complètent les textes générés hors interface : `ENTREPRISE_NOM`,
`ENTREPRISE_TELEPHONE`, `ENTREPRISE_DESCRIPTION`, `ASSISTANT_PRENOM` (prénom de l'assistante IA des leads),
`SIGNATAIRE_SOUMISSIONS`, `DOMAINES_INTERNES`, `SITE_URL` et `ADRESSE_POSTALE_OPERATRICE` (exigée par la LCAP dans les
courriels commerciaux). Voir `.env.example`.

### Tâches périodiques

Pas de conteneur worker : un minuteur externe (cron de l'hôte, n8n, systemd…) appelle les routes de travail avec
l'en-tête `x-worker-secret` égal à `INTAKE_SECRET`.

```cron
* * * * *     curl -s -X POST http://127.0.0.1:3010/api/worker/poll     -H "x-worker-secret: $INTAKE_SECRET"
* * * * *     curl -s -X POST http://127.0.0.1:3010/api/worker/jobs     -H "x-worker-secret: $INTAKE_SECRET"
0 3 * * *     curl -s -X POST http://127.0.0.1:3010/api/worker/ads-sync -H "x-worker-secret: $INTAKE_SECRET"
```

- `poll` : messages entrants, réponses de l'assistante IA, relances, notifications de chantier, tâches quotidiennes.
- `jobs` : file des envois programmés (courriels, textos, infolettre…).
- `ads-sync` : statistiques des campagnes Meta / Google Ads.
- Autres routes dans `app/src/app/api/worker/` (classement des courriels, imports de courriels).

`scripts/appel-worker.sh <route>` fait cet appel en lisant le secret dans `.env`.

## Installer avec un agent IA

Un agent de code (Claude Code, Codex, Cursor…) peut faire presque toute l'installation. Les secrets et les comptes
chez les fournisseurs restent ton travail : un agent ne doit jamais inventer ni voir passer tes vraies clés.

Ce que l'agent peut faire :

```bash
git clone https://github.com/HaWINey/battlefield-management && cd battlefield-management
cp .env.example .env
# générer les secrets internes et les écrire dans .env
sed -i "s|^AUTH_SECRET=.*|AUTH_SECRET=$(openssl rand -base64 32)|" .env
sed -i "s|^APP_ENCRYPTION_KEY=.*|APP_ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env
sed -i "s|^INTAKE_SECRET=.*|INTAKE_SECRET=$(openssl rand -hex 32)|" .env
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
docker compose up -d --build
docker compose logs crm-app | tail -50     # chercher la fin du seed, puis http://127.0.0.1:3010
```

Ce que toi seul peux faire :

1. Choisir `SUPERADMIN_EMAIL` et `SUPERADMIN_PASSWORD`, et `AUTH_URL` (ton domaine public).
2. Créer les applications OAuth et les comptes chez les fournisseurs que tu veux brancher (Google Cloud pour Gmail et
   Agenda, Meta for Developers, Google Ads, Twilio, OpenRouter ou Anthropic…) et coller leurs clés dans `.env`.
3. Mettre en place le proxy HTTPS et le minuteur des [tâches périodiques](#tâches-périodiques).
4. Te connecter, remplir la fiche de l'entreprise et activer la 2FA.

Toutes les intégrations sont facultatives : sans elles, le CRM démarre et fonctionne, simplement sans envois réels.

## Comment ça marche

```mermaid
flowchart LR
    U[Bureau, iPad, téléphone<br/>au chantier] -->|HTTPS| A
    C[Claude<br/>claude.ai, Desktop] -->|MCP + OAuth 2.1<br/>/api/mcp| A
    F[Formulaire du site] -->|/api/lead + Turnstile| A
    A[crm-app<br/>Next.js 14] --> P[(crm-postgres<br/>PostgreSQL 16 + RLS)]
    A --> S[(Fichiers<br/>disque ou S3/MinIO)]
    T[Minuteur externe<br/>cron, n8n, systemd] -->|/api/worker/*| A
    A -.optionnel.-> R[crm-rendu3d<br/>rendu GPU]
    A -.optionnel.-> X[Postiz · ChatbotX<br/>OSRM · Whisper]
    A -.optionnel.-> E[Services externes<br/>IA, Twilio, Gmail, Meta, Google]
```

```
.
├── app/                     Application Next.js 14 (App Router, TypeScript)
│   ├── src/app/             Pages, routes API (/api/*), connecteur MCP (/api/mcp), OAuth (/oauth, /.well-known)
│   ├── src/lib/             Logique métier (leads, soumissions, compta, planification, intégrations…)
│   ├── src/lib/config/variables.ts   Catalogue de toutes les variables d'environnement (vérifié au démarrage)
│   ├── prisma/              schema.prisma, migrations versionnées, seed et scripts ponctuels
│   └── public/              Fichiers statiques (modèles et textures 3D sous licence CC0)
├── rendu3d/                 Service optionnel de rendu 3D sans écran (Playwright + Chromium, GPU)
├── terminal-bridge/         Pont optionnel vers un terminal tmux de l'hôte (page /terminal des super-admins)
├── migrations-manuelles/    SQL à appliquer à la main (rôles PostgreSQL lecture seule / RLS, retours arrière)
├── scripts/                 Outils d'exploitation (images, migrations, staging, tests d'intégration)
├── Dockerfile               Image multi-étapes (types + tests + build, puis image d'exécution légère)
├── docker-entrypoint.sh     Démarrage : attente de la base, sauvegarde, migrations, contrôle d'écart, seed
├── docker-compose.yml       crm-postgres + crm-app (+ crm-rendu3d optionnel)
└── docker-compose.staging.yml  Copie isolée pour essayer une image sans aucun envoi réel
```

- **Application** : Next.js 14, React 18, Tailwind CSS, Auth.js v5, Prisma 5, Zod.
- **Base** : PostgreSQL 16, Row Level Security par organisation (rôle `crm_app`), rôles lecture seule pour l'outil SQL
  du connecteur MCP (`mcp_readonly`) et pour le portail des sous-traitants (`crm_portail`).
- **Fichiers** : disque local (volume `crm_uploads`) ou stockage compatible S3 (AWS S3, MinIO).
- **Tâches de fond** : un minuteur externe appelle les routes `/api/worker/*` (voir plus haut).

## Fonctionnalités

<p align="center">
  <img src="assets/app-leads.webp" alt="Capture du tableau des leads avec des données fictives : colonnes Nouveau, Contacté, Appelé pas répondu, RDV booké, valeur estimée par colonne." width="820">
</p>

**Leads et IA**

<p align="center">
  <img src="assets/app-fiche-lead-texto-ia.webp" alt="Capture d'une fiche de lead avec des données fictives : la demande, les détails, les quatre étapes (mesures, matériaux, rendu IA, soumission) et la conversation texto répondue par l'assistante IA." width="820">
</p>

- Tout arrive dans la même liste : texto, formulaire, pub ou courriel. Tableau Kanban en piles par type, étapes,
  temps passé dans chaque colonne, doublons et fusion.
- Assistante IA des leads : elle répond par courriel puis par texto, relance à intervalles espacés, respecte les
  heures de silence, qualifie et réserve le rendez-vous dans les créneaux libres. Mode semi-automatique avec
  approbation humaine.
- Formulaire public (`/api/lead`) protégé par Cloudflare Turnstile, liste blanche et limites.
- Transcription des messages vocaux MMS (Whisper auto-hébergé).

**Soumissions et signature**
- Estimateur : catalogue de matériaux, taux de production, fiche pièce par pièce, quantités calculées.
- Soumission en trois gammes avec tes prix et ton logo, PDF détaillé, prête le soir même.
- Page de signature en ligne : options au choix, rabais, modalités de paiement, copie signée envoyée au client,
  nombre d'ouvertures du lien.
- Rendus IA à partir des photos du client.

**Contrats et garanties**
- Contrat et garantie par type de travaux, validés avant le premier envoi ; avenants.
- Service après-vente : demandes de service, garanties actives et dates d'échéance.

**Projets et Gantt**

<p align="center">
  <img src="assets/app-planification.webp" alt="Capture du calendrier de planification multi-chantiers avec des données fictives : tâches du Gantt de deux chantiers sur la semaine, initiales de l'équipe, filtres d'agendas." width="820">
</p>

- Démarrage automatique à la signature : plan, tâches, liste d'achat, budget interne (prévu vs réel).
- Gantt avec dépendances et chemin critique, calendrier d'équipe, indisponibilités, temps de route entre chantiers,
  météo de chantier.
- Suivi public du projet pour le client, rentabilité par chantier.

**Comptabilité**
- Partie double : factures tirées de la soumission, paiements, comptes clients et fournisseurs, récurrents et
  amortissement, rapprochement bancaire, clôture de période.
- Rapport de TPS et TVQ, états financiers (résultats, bilan, balance, grand livre, flux de trésorerie).
- Scanner IA de reçus et de factures, IA comptable qui repère doublons et anomalies.

**Terrain et mobile**
- Portail employé mobile : pointage, kiosque à NIP, journal de chantier, photos, camion, inspections,
  santé-sécurité, urgence.
- Relevé de mesures et croquis de pièces, ruban à mesurer Bluetooth.
- Notifications push et cloche de notifications.

**Configurateur 3D**
- Configurateur de cuisine et de salle de bain partagé avec le client : finis, options, rendus réalistes
  (service GPU optionnel `crm-rendu3d`).

**Porte-à-porte**
- Carte hors ligne (PMTiles), territoires, revisites, vendeurs et commissions (iPhone `/terrain`, iPad).

**Marketing, pubs et infolettre**

- Campagnes Meta et Google Ads synchronisées, formulaires Lead Ads importés comme leads, Conversions API.
- Entonnoir complet : dépense, visites, demandes, soumissions, contrats.
- Infolettre hebdomadaire, publication sur les réseaux sociaux (Postiz), Messenger / Instagram (ChatbotX).

**Portail des sous-traitants et partenaires**
- Demandes de prix aux sous-traitants avec réponses analysées par IA, portail en lecture restreinte.
- Référencement de partenaires (designers, courtiers), fournisseurs et catalogue.

**Multi-entreprise**
- Chaque organisation a ses données (Row Level Security PostgreSQL), sa marque, ses livres et ses réglages.
- Rôles (super-admin, admin, bureau, chantier, vendeur porte-à-porte…), 2FA, journal d'audit.
- Tableau de bord « Ma journée », bilan de l'entonnoir.
- Environnement `staging` sans aucun envoi réel.

## Piloter avec Claude (MCP)

Le CRM expose un serveur **MCP** (Model Context Protocol) sur `/api/mcp` : plusieurs centaines d'outils (leads,
clients, soumissions, projets, Gantt, comptabilité, marketing, configurateur 3D…) et un pont générique vers les
actions de l'interface. Tu demandes « prépare la soumission de la cuisine », Claude lit le dossier et fait le travail
dans le CRM.

- **OAuth 2.1** (découverte par `/.well-known/oauth-authorization-server` et `/.well-known/oauth-protected-resource`) :
  dans claude.ai ou Claude Desktop, ajoute un connecteur personnalisé avec l'URL `https://<ton-crm>/api/mcp` et
  connecte-toi avec un compte admin. Le jeton est limité à l'entreprise du compte.
- **Jeton statique** (`MCP_TOKEN`) pour un client qui ne gère pas l'OAuth.
- `MCP_WRITE_ENABLED=false` rend tous les outils en lecture seule.
- Les actions sensibles (envois aux clients, argent, suppressions) créent une **demande d'approbation** dans le CRM
  au lieu de s'exécuter.
- L'outil `requete_sql` n'est actif que si `DATABASE_URL_MCP_READONLY` pointe vers le rôle lecture seule.

## Modèles IA

**Apporte ta propre IA** : le CRM n'inclut aucun modèle ni crédit. Tu crées ton compte chez le fournisseur de ton
choix, tu colles ta clé dans `.env` et tu paies ta consommation directement à ce fournisseur.

Une seule couche IA (`app/src/lib/llm.ts`) choisit le fournisseur selon `LLM_PROVIDER` :

| Fournisseur | Variables | Notes |
|---|---|---|
| OpenRouter (défaut) | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | donne accès à la plupart des modèles du marché, texte et vision |
| Anthropic (Claude, API directe) | `LLM_PROVIDER=claude`, `ANTHROPIC_API_KEY`, `AI_MODEL` | API Messages |
| Replicate | `REPLICATE_API_TOKEN`, `REPLICATE_MODEL` | rendus IA à partir de photos, budget mensuel `RENDU_BUDGET_MENSUEL_USD` |
| Whisper auto-hébergé | `WHISPER_URL`, `WHISPER_API_KEY` | transcription des vocaux, reste sur ton réseau |

Chaque appel passe par un délai maximal, un nouvel essai en cas de surcharge et un journal de coûts cumulé par mois.
Sans clé, les fonctions IA sont simplement inactives.

## Intégrations optionnelles

Toutes sont **désactivées tant que leurs variables sont vides** ; l'application fonctionne sans elles.

| Intégration | Sert à | Variables |
|---|---|---|
| Gmail / Google Agenda (OAuth) | envoi et lecture des courriels, rendez-vous | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GMAIL_FROM`, `GOOGLE_CALENDAR_ID` |
| Twilio | textos entrants / sortants, MMS | `TWILIO_*`, `SMS_ENABLED`, `QUIET_HOURS` |
| OpenRouter / Anthropic | assistante des leads, analyses, lecture de factures | `OPENROUTER_API_KEY`, `LLM_PROVIDER`, `ANTHROPIC_API_KEY` |
| Replicate | rendus IA | `REPLICATE_API_TOKEN` |
| Whisper (auto-hébergé) | transcription des vocaux MMS | `WHISPER_URL`, `WHISPER_API_KEY` |
| Meta (Ads, Lead Ads, CAPI) | campagnes, leads Facebook / Instagram, conversions | `META_*` |
| Google Ads | campagnes | `GOOGLE_ADS_*` |
| Google Places / Maps / Routes | recherche de partenaires, images satellite, trajets | `GOOGLE_PLACES_API_KEY` |
| Cloudflare Turnstile | anti-robot du formulaire public et du visualiseur | `TURNSTILE_*`, `SITE_INTAKE_SECRET` |
| Postiz (auto-hébergé) | publication sur les réseaux sociaux (`/publier`) | `POSTIZ_*` |
| ChatbotX (auto-hébergé) | Messenger / Instagram | `CHATBOTX_*`, `CHATBOT_RDV_TOKEN` |
| n8n (auto-hébergé) | minuteur des tâches, automatisations | `INTAKE_SECRET` |
| OSRM (auto-hébergé) | temps de route entre chantiers | `OSRM_URL` |
| S3 / MinIO | stockage des fichiers | `STORAGE_DRIVER=s3`, `S3_*` |
| Web Push (VAPID) | notifications sur téléphone | `VAPID_*` |
| Rendu 3D GPU | captures du configurateur sans navigateur | profil `rendu3d`, `RENDU3D_URL` |
| Open-Meteo / MET Norway, Photon | météo des chantiers, géocodage (sans clé) | `WEATHER_*` |
| Données Québec, RBQ | permis de construction, registre des entrepreneurs | `PERMIS_*`, `SCRAPER_*` |

Service GPU optionnel :

```bash
docker compose --profile rendu3d up -d     # puis RENDU3D_URL=http://crm-rendu3d:8095 dans .env
```

Pour joindre un Postiz ou un n8n qui tourne dans un autre projet Compose, ajoute son réseau externe au service
`crm-app` (exemple commenté en bas de `docker-compose.yml`).

## Comparatif

| | Battlefield Management | Jobber | Buildertrend | Houzz Pro | Excel + courriels |
|---|---|---|---|---|---|
| Hébergement | chez toi (Docker), tes données restent chez toi | infonuagique (SaaS) | infonuagique (SaaS) | infonuagique (SaaS) | tes fichiers |
| Code source | disponible (Sustainable Use License) | fermé | fermé | fermé | sans objet |
| Langue | français (Québec) d'abord | surtout anglais | surtout anglais | surtout anglais | au choix |
| TPS / TVQ, RBQ, NEQ, LCAP | intégrés | à configurer | à configurer | à configurer | à la main |
| IA qui répond aux leads par texto | oui, avec heures de silence et approbation | variable selon le forfait | variable | variable | non |
| Pilotage par Claude (MCP) | oui, tout le CRM | non | non | non | non |
| Comptabilité en partie double | intégrée | via intégration externe | via intégration externe | partielle | non |
| Maturité, soutien | jeune projet, soutien communautaire | produit établi, soutien commercial | produit établi, soutien commercial | produit établi, soutien commercial | aucun |

Comparaison qualitative, sans prix : vérifie les fonctions et les forfaits actuels sur le site de chaque éditeur.
Les noms cités appartiennent à leurs propriétaires respectifs.

## Ce qui quitte votre serveur

Le CRM et sa base tournent chez toi. Seuls les services que tu actives reçoivent des données, et seulement ce dont ils
ont besoin :

| Qui le reçoit | Quoi | Quand |
|---|---|---|
| Fournisseur IA (OpenRouter ou Anthropic) | texte des messages des leads, contexte du dossier utile à la réponse, pièces analysées (factures, reçus, photos) | à chaque réponse IA, analyse ou lecture de document |
| Replicate | photo du client et consigne du rendu | à chaque rendu IA demandé |
| Twilio | numéro du destinataire et texte du texto / MMS | à chaque envoi ou réception de texto |
| Google (Gmail, Agenda) | courriels envoyés et lus, rendez-vous | selon les tâches périodiques et les envois |
| Meta (Graph, CAPI) | statistiques de campagnes ; pour la CAPI, événements de conversion (identifiants hachés) | synchro quotidienne et à chaque conversion |
| Google Ads | requêtes de statistiques | synchro quotidienne |
| Google Places / Maps / Routes | adresses et recherches de lieux | à la demande |
| Cloudflare Turnstile | jeton anti-robot du visiteur du formulaire | à chaque envoi du formulaire public |
| Open-Meteo, MET Norway, Photon | coordonnées ou adresse du chantier (sans clé) | affichage de la météo, géocodage |
| Données Québec, RBQ | requêtes publiques de permis et de licences | à la demande |
| Sites de quincailleries | recherches de produits pour les prix de l'estimateur | à la demande |

Rien ne part sans clé configurée. Avec `APP_ENV=staging` ou `test`, aucun envoi réel (courriel, texto, Meta, Postiz,
ChatbotX) : tout est seulement journalisé. Le projet n'a pas de télémétrie.

## Sécurité

- **Approbation des actions sortantes.** Par le connecteur MCP, tout ce qui envoie quelque chose dehors, touche à
  l'argent ou supprime crée une action en attente ; seule la page `/securite/approbations` l'exécute. L'assistante
  des leads a aussi un mode semi-automatique avec approbation humaine.
- **Isolation par entreprise.** Row Level Security PostgreSQL avec le rôle `crm_app` ; un jeton MCP ne voit que
  l'entreprise de son compte.
- **SQL en lecture seule pour Claude.** `requete_sql` tourne dans une transaction `READ ONLY`, limitée à 5 s, sur le
  rôle `mcp_readonly`, et sous RLS.
- **Comptes.** 2FA (`APP_ENCRYPTION_KEY`), rôles, journal d'audit.
- **Formulaire public.** Turnstile, liste blanche, limites de débit.
- **Exposition.** Le port publié n'écoute que sur `127.0.0.1` : passe par un proxy HTTPS.
- **Avant la production.** Essaie chaque nouvelle version en `APP_ENV=staging` (`docker-compose.staging.yml`).

Vulnérabilités : **ne pas ouvrir d'issue publique**, voir [SECURITY.md](SECURITY.fr.md).

## Développement et tests

```bash
cd app
npm ci
# PostgreSQL local (par exemple un conteneur postgres:16 dont le port 5432 est publié)
export DATABASE_URL="postgresql://crm:motdepasse@localhost:5432/crm?schema=public"
export AUTH_SECRET="dev-seulement"
npx prisma migrate deploy
npm run db:seed
npm run dev            # http://localhost:3000
```

- Modifier le schéma : éditer `app/prisma/schema.prisma`, puis créer une migration
  (`npx prisma migrate dev --name <nom>` ou `scripts/nouvelle-migration.sh <nom>`). L'image refuse de démarrer si le
  schéma et la base divergent.
- Toute nouvelle variable d'environnement doit être déclarée dans `app/src/lib/config/variables.ts` (un test le
  vérifie) et ajoutée à `.env.example`.
- `APP_ENV=staging` ou `test` : aucun envoi réel, seulement journalisé.

```bash
cd app
npm test               # tests unitaires (Vitest)
npm run typecheck      # tsc --noEmit
npm run lint
npm run check          # les trois
```

Tests d'intégration (`*.int.test.ts`, base PostgreSQL et MinIO jetables) : `scripts/tests-integration.sh`. La
construction de l'image Docker exécute aussi `tsc` et `vitest` : un test rouge bloque l'image.

## Sauvegardes

- Base : volume `crm_pgdata`. Une sauvegarde `pg_dump` est faite à chaque démarrage dans `./backups/demarrage/`
  (15 gardées). À la main :
  `docker compose exec crm-postgres pg_dump -U crm -Fc crm > crm-$(date +%F).dump`
- Fichiers téléversés : volume `crm_uploads` (ou ton bucket S3).
- Tuiles de la carte porte-à-porte : `./tuiles/` (hors Git, voir `app/scripts/pap/README-tuiles.md`).

## FAQ

**C'est gratuit ?** Oui, même pour faire rouler ton entreprise. Ce qui est interdit : le vendre, le revendre ou
l'offrir comme service payant à d'autres. Voir [Licence](#licence).

**Est-ce que j'ai besoin d'une clé IA ?** Non pour démarrer. Le CRM ne fournit pas d'IA : tu apportes ta propre clé
et tu paies ton fournisseur directement. Sans clé, les fonctions IA sont inactives et le reste fonctionne. Une clé
OpenRouter suffit pour la plupart des fonctions.

**Mes données partent-elles ailleurs ?** Seulement vers les services que tu actives. Voir
[Ce qui quitte votre serveur](#ce-qui-quitte-votre-serveur).

**L'IA peut-elle envoyer n'importe quoi à mes clients ?** Non. Les heures de silence sont respectées, le mode
semi-automatique demande ton approbation, et par le connecteur MCP les envois, l'argent et les suppressions passent
par une demande d'approbation.

**Je peux le mettre en anglais ?** L'interface est en français (Québec) seulement pour l'instant.

**Je peux gérer plusieurs entreprises ?** Oui : chaque organisation a ses données, sa marque et ses livres, isolés par
Row Level Security.

**Ça marche sur téléphone ?** Oui : l'application Web est pensée pour le bureau, l'iPad et le téléphone au chantier
(portail employé, porte-à-porte, notifications push).

**Je peux importer mes clients existants ?** Il n'y a pas encore d'assistant d'import dans l'interface ; le plus
simple est de les créer par le connecteur MCP (Claude lit ton fichier et crée les fiches) ou par un script Prisma.

## Feuille de route

- Données de démonstration complètes pour essayer sans rien configurer.
- Intégration continue publique (types, lint, tests) sur chaque pull request.
- Guide d'installation pas à pas avec un proxy HTTPS.
- Documentation des outils MCP.
- Traduction anglaise de l'interface, si la demande est là.

## Contribuer

Les issues, idées et pull requests sont les bienvenues. Lis [CONTRIBUTING.md](CONTRIBUTING.fr.md) : aucun secret ni
donnée réelle dans les commits, une migration Prisma avec tout changement de schéma, et `cd app && npm run check` doit
passer. En contribuant, tu acceptes que ta contribution soit distribuée sous la Sustainable Use License 1.0 et
puisse être reconcédée sous d'autres conditions par le propriétaire du projet.

Battlefield Management repose sur de nombreux projets libres : Next.js, React, PostgreSQL, Prisma, Auth.js, Tailwind
CSS, Radix UI, three.js, MapLibre GL, Protomaps, react-pdf, pdf-lib, SheetJS, docx, sharp, Playwright, Vitest… et
s'intègre à des services auto-hébergés (Postiz, ChatbotX, n8n, OSRM, Whisper, MinIO). Les modèles et textures 3D
viennent de Poly Haven et ambientCG (CC0) ; les polices Montserrat et Poppins sont sous licence SIL OFL 1.1. Liste
complète, versions et licences : **[THIRD_PARTY_NOTICES.fr.md](THIRD_PARTY_NOTICES.fr.md)**.

## Licence

**Sustainable Use License 1.0** : texte complet (en anglais, seul texte qui fait foi) dans [LICENSE](LICENSE). C'est
la licence créée par n8n.

Ce projet est **à source disponible** (_source-available_) : ce n'est **pas** une licence open source au sens de
l'OSI, parce qu'elle limite la revente.

- ✅ **Permis, gratuitement** : installer, utiliser et modifier le CRM pour **faire fonctionner ta propre entreprise**
  (usage interne), ou pour un usage personnel ou non commercial. Partager le code gratuitement, à des fins non
  commerciales.
- ❌ **Interdit** : vendre ou revendre le CRM ou une version modifiée, l'intégrer à un produit payant, ou l'héberger et
  l'offrir comme service (SaaS) à d'autres entreprises.
- Toute copie doit garder le texte de la licence et l'avis de droit d'auteur ; une version modifiée doit le dire
  clairement.

Pour un autre usage (revente, service hébergé, partenariat), contacte le propriétaire du projet par GitHub (ouvre une
discussion ou une issue intitulée « Licence » sur ce dépôt).

Les composants tiers restent sous leur propre licence (voir [THIRD_PARTY_NOTICES.fr.md](THIRD_PARTY_NOTICES.fr.md)).
