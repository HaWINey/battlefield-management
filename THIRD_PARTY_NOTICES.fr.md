# Avis de tiers

**Français** · [English](THIRD_PARTY_NOTICES.md)

Battlefield Management est distribué sous la Sustainable Use License 1.0 (voir [LICENSE](LICENSE)).
Cette licence couvre **uniquement le code original de ce dépôt**. Les composants ci-dessous restent sous leur propre
licence, que nous remercions et respectons.

> Les versions indiquées sont les plages déclarées dans les `package.json` ; la version exacte installée est fixée
> par les fichiers `package-lock.json`. Le texte complet de chaque licence se trouve dans le paquet correspondant
> (`node_modules/<paquet>/LICENSE`) ou sur le site du projet.

---

## 1. Dépendances de l'application (`app/package.json`)

### Exécution

| Paquet | Version | Licence | Projet |
|---|---|---|---|
| @aws-sdk/client-s3 | 3.1160.0 | Apache-2.0 | https://github.com/aws/aws-sdk-js-v3 |
| @aws-sdk/s3-request-presigner | 3.1160.0 | Apache-2.0 | https://github.com/aws/aws-sdk-js-v3 |
| @prisma/client | ^5.22.0 | Apache-2.0 | https://github.com/prisma/prisma |
| @protomaps/basemaps | ^5.7.2 | BSD-3-Clause | https://github.com/protomaps/basemaps |
| @radix-ui/react-checkbox | ^1.1.2 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-dialog | ^1.1.2 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-label | ^2.1.0 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-slot | ^1.1.0 | MIT | https://github.com/radix-ui/primitives |
| @radix-ui/react-tabs | ^1.1.1 | MIT | https://github.com/radix-ui/primitives |
| @react-pdf/renderer | ^4.1.6 | MIT | https://github.com/diegomura/react-pdf |
| @turf/area | ^7.4.0 | MIT | https://github.com/Turfjs/turf |
| @turf/helpers | ^7.4.0 | MIT | https://github.com/Turfjs/turf |
| @turf/simplify | ^7.4.0 | MIT | https://github.com/Turfjs/turf |
| @xterm/addon-fit | ^0.11.0 | MIT | https://github.com/xtermjs/xterm.js |
| @xterm/xterm | ^6.0.0 | MIT | https://github.com/xtermjs/xterm.js |
| bcryptjs | ^2.4.3 | MIT | https://github.com/dcodeIO/bcrypt.js |
| class-variance-authority | ^0.7.1 | Apache-2.0 | https://github.com/joe-bell/cva |
| clsx | ^2.1.1 | MIT | https://github.com/lukeed/clsx |
| csv-parse | ^7.0.1 | MIT | https://github.com/adaltas/node-csv |
| date-fns | ^3.6.0 | MIT | https://github.com/date-fns/date-fns |
| docx | ^9.7.1 | MIT | https://github.com/dolanmiu/docx |
| exif-reader | ^2.0.3 | MIT | https://github.com/devongovett/exif-reader |
| gantt-task-react | ^0.3.9 | MIT | https://github.com/MaTeMaTuK/gantt-task-react |
| googleapis | ^173.0.0 | Apache-2.0 | https://github.com/googleapis/google-api-nodejs-client |
| heic-decode | ^2.1.0 | ISC | https://github.com/catdad-experiments/heic-decode |
| lucide-react | ^0.468.0 | ISC | https://github.com/lucide-icons/lucide |
| mammoth | ^1.8.0 | BSD-2-Clause | https://github.com/mwilliamson/mammoth.js |
| maplibre-gl | ^5.24.1 | BSD-3-Clause | https://github.com/maplibre/maplibre-gl-js |
| next | ^14.2.21 | MIT | https://github.com/vercel/next.js |
| next-auth (Auth.js) | ^5.0.0-beta.25 | ISC | https://github.com/nextauthjs/next-auth |
| next-themes | ^0.4.4 | MIT | https://github.com/pacocoursey/next-themes |
| pdf-lib | ^1.17.1 | MIT | https://github.com/Hopding/pdf-lib |
| pdf-parse | ^1.1.1 | MIT | https://gitlab.com/autokent/pdf-parse |
| pmtiles | ^4.5.0 | BSD-3-Clause | https://github.com/protomaps/PMTiles |
| qrcode | ^1.5.4 | MIT | https://github.com/soldair/node-qrcode |
| react | ^18.3.1 | MIT | https://github.com/facebook/react |
| react-big-calendar | ^1.15.0 | MIT | https://github.com/jquense/react-big-calendar |
| react-dom | ^18.3.1 | MIT | https://github.com/facebook/react |
| sharp | ^0.35.3 | Apache-2.0 (binaires libvips : LGPL-3.0-or-later) | https://github.com/lovell/sharp |
| sonner | ^1.7.1 | MIT | https://github.com/emilkowalski/sonner |
| tailwind-merge | ^2.5.5 | MIT | https://github.com/dcastil/tailwind-merge |
| tailwindcss-animate | ^1.0.7 | MIT | https://github.com/jamiebuilds/tailwindcss-animate |
| three | ^0.186.1 | MIT | https://github.com/mrdoob/three.js |
| three-gpu-pathtracer | 0.0.27 | MIT | https://github.com/gkjohnson/three-gpu-pathtracer |
| three-mesh-bvh | 0.10.0 | MIT | https://github.com/gkjohnson/three-mesh-bvh |
| unzipper | ^0.12.5 | MIT | https://github.com/ZJONSSON/node-unzipper |
| xlsx (SheetJS Community Edition) | 0.20.3 | Apache-2.0 | https://git.sheetjs.com/sheetjs/sheetjs |
| zod | ^3.24.1 | MIT | https://github.com/colinhacks/zod |

### Développement et construction

| Paquet | Version | Licence | Projet |
|---|---|---|---|
| @types/bcryptjs, @types/node, @types/qrcode, @types/react, @types/react-big-calendar, @types/react-dom, @types/three, @types/unzipper | voir package.json | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| autoprefixer | ^10.4.20 | MIT | https://github.com/postcss/autoprefixer |
| eslint | ^8.57.1 | MIT | https://github.com/eslint/eslint |
| eslint-config-next | ^14.2.35 | MIT | https://github.com/vercel/next.js |
| jszip | ^3.10.1 | MIT ou GPL-3.0-or-later (au choix ; utilisée ici sous MIT) | https://github.com/Stuk/jszip |
| postcss | ^8.4.49 | MIT | https://github.com/postcss/postcss |
| prisma | ^5.22.0 | Apache-2.0 | https://github.com/prisma/prisma |
| tailwindcss | ^3.4.17 | MIT | https://github.com/tailwindlabs/tailwindcss |
| tsx | ^4.19.2 | MIT | https://github.com/privatenumber/tsx |
| typescript | ^5 | Apache-2.0 | https://github.com/microsoft/TypeScript |
| vitest | ^2.1.9 | MIT | https://github.com/vitest-dev/vitest |

## 2. Services annexes du dépôt

| Dossier | Paquet | Version | Licence | Projet |
|---|---|---|---|---|
| `rendu3d/` | playwright (avec Chromium) | 1.55.0 | Apache-2.0 (Chromium : BSD-3-Clause et autres) | https://github.com/microsoft/playwright |
| `terminal-bridge/` | @lydell/node-pty | ^1.2.0-beta.12 | MIT | https://github.com/lydell/node-pty (fork de https://github.com/microsoft/node-pty) |
| `terminal-bridge/` | tmux (outil de l'hôte) | — | ISC | https://github.com/tmux/tmux |

## 3. Image Docker (paquets système, non redistribués dans ce dépôt)

L'image est construite à partir de `node:20-alpine` et installe, au moment de la construction, des paquets Alpine
sous leur propre licence : Node.js (MIT), PostgreSQL 16 client (`psql`, `pg_dump` : PostgreSQL License),
poppler-utils (`pdftoppm`, `pdfinfo` : GPL-2.0-or-later), FFmpeg (LGPL-2.1-or-later / GPL selon la compilation),
fontconfig (MIT), polices DejaVu (licence libre Bitstream Vera / domaine public), su-exec (MIT), OpenSSL
(Apache-2.0). Ces outils sont appelés comme programmes séparés ; ils ne sont pas liés au code de l'application.

## 4. Services auto-hébergés intégrés (optionnels, non inclus)

Le CRM peut se brancher à ces logiciels, installés séparément par l'utilisateur. Aucun de leurs fichiers n'est
inclus dans ce dépôt.

| Logiciel | Rôle dans le CRM | Licence | Projet |
|---|---|---|---|
| PostgreSQL 16 (image `postgres:16-alpine`) | base de données | PostgreSQL License | https://github.com/postgres/postgres |
| Postiz | publication sur les réseaux sociaux (iframe `/publier`, API publique) | AGPL-3.0 | https://github.com/gitroomhq/postiz-app |
| ChatbotX | messagerie Messenger / Instagram, agent IA de prise de rendez-vous | MIT (hors dossier « enterprise » sous licence commerciale) | https://github.com/ChatbotXIO/ChatbotX |
| n8n | minuteur des tâches périodiques, automatisations | Sustainable Use License (fair-code) | https://github.com/n8n-io/n8n |
| OSRM | temps de route entre chantiers | BSD-2-Clause | https://github.com/Project-OSRM/osrm-backend |
| Whisper (ou tout serveur compatible) | transcription des messages vocaux MMS | MIT (modèle OpenAI Whisper) | https://github.com/openai/whisper |
| MinIO (ou tout stockage S3) | stockage des fichiers | AGPL-3.0 | https://github.com/minio/minio |

## 5. Services en ligne et données ouvertes

Appelés par l'application lorsqu'ils sont configurés ; soumis aux conditions de leurs fournisseurs.

| Service / données | Usage | Conditions |
|---|---|---|
| Cloudflare Turnstile | anti-robot du formulaire public et du visualiseur | service propriétaire, conditions de Cloudflare |
| OpenRouter, API Anthropic, Replicate | modèles d'IA | conditions de chaque fournisseur |
| Twilio | textos | conditions de Twilio |
| Google (Gmail, Agenda, Ads, Places, Maps Static, Routes) | courriels, rendez-vous, publicités, cartes | conditions de Google APIs |
| Meta (Graph API, Lead Ads, Conversions API) | publicités et leads | conditions de Meta |
| Photon (komoot) | géocodage d'adresses | logiciel Apache-2.0 ; données © OpenStreetMap (ODbL) — https://photon.komoot.io |
| Open-Meteo | prévisions météo | données CC-BY 4.0 — https://open-meteo.com |
| MET Norway (api.met.no) | prévisions météo | données CC-BY 4.0 / NLOD — https://api.met.no |
| OpenStreetMap via Protomaps (tuiles PMTiles) | fond de carte du porte-à-porte | © contributeurs OpenStreetMap, ODbL 1.0 — https://www.openstreetmap.org/copyright ; schéma Protomaps |
| Polices Noto Sans (glyphes des tuiles, hors Git) | étiquettes de la carte | SIL OFL 1.1 — https://github.com/notofonts |
| Adresses Québec (RQA, MRNF) | référentiel d'adresses du porte-à-porte | CC-BY 4.0 |
| Données Québec : registre RBQ, permis de la Ville de Québec, rôles d'évaluation foncière | prospection | CC-BY 4.0 (selon chaque jeu de données) — https://www.donneesquebec.ca |

L'attribution « © OpenStreetMap, Protomaps » et « Adresses : RQA, MRNF (CC-BY 4.0) » est affichée sur la carte.

## 6. Fichiers inclus dans le dépôt

### Modèles, textures et éclairage 3D (`app/public/3d/`)

Tous sous **CC0 1.0** (domaine public). Détail fichier par fichier :
[`LICENCES-modeles.md`](app/public/3d/LICENCES-modeles.md),
[`LICENCES-textures.md`](app/public/3d/LICENCES-textures.md),
[`LICENCES-lumiere.md`](app/public/3d/LICENCES-lumiere.md).

- **Poly Haven** (https://polyhaven.com, licence https://polyhaven.com/license) : modèles GLB (tabouret, suspension,
  chaise, plantes, planche, fruits), textures White Plaster 02 et Oak Veneer 01, environnements HDRI
  « Small Empty Room 1 » (Sergej Majboroda) et « Ballawley Park » (Savva Zakharov).
- **ambientCG** (https://ambientcg.com, licence https://docs.ambientcg.com/license/) : Marble 021, Concrete 034,
  Wood 049.

### Polices (`app/src/lib/pdf/polices/`)

| Police | Licence | Projet |
|---|---|---|
| Poppins (Regular, Medium, SemiBold, Bold) | SIL Open Font License 1.1 — © 2020 The Poppins Project Authors | https://github.com/itfoundry/Poppins |
| Montserrat (Regular, Medium, SemiBold, Bold) | SIL Open Font License 1.1 — © 2011 The Montserrat Project Authors | https://github.com/JulietaUla/Montserrat |

Le texte de la licence OFL 1.1 est dans [`app/src/lib/pdf/polices/OFL.txt`](app/src/lib/pdf/polices/OFL.txt).

## 7. Matériel et protocoles

- **REEKON T1R** (ruban à mesurer Bluetooth) : le CRM implémente la séquence de connexion décrite dans la
  documentation du SDK REEKON ; aucun fichier du SDK n'est redistribué. REEKON est une marque de son propriétaire.
- **Model Context Protocol (MCP)** : spécification ouverte — https://github.com/modelcontextprotocol.

---

Les noms et marques cités (Google, Meta, Facebook, Instagram, Twilio, Cloudflare, Anthropic, Claude, OpenRouter,
QuickBooks, REEKON…) appartiennent à leurs propriétaires respectifs ; leur mention n'implique aucune affiliation.
