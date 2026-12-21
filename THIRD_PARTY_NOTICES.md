# Third-party notices

[Français](THIRD_PARTY_NOTICES.fr.md) · **English**

Battlefield Management is distributed under the Sustainable Use License 1.0 (see [LICENSE](LICENSE)).
That license covers **only the original code in this repository**. The components below remain under their own
licenses, which we thank and respect.

> The versions shown are the ranges declared in the `package.json` files; the exact installed version is pinned by
> the `package-lock.json` files. The full text of each license is in the corresponding package
> (`node_modules/<package>/LICENSE`) or on the project's website.

---

## 1. Application dependencies (`app/package.json`)

### Runtime

| Package | Version | License | Project |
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
| sharp | ^0.35.3 | Apache-2.0 (libvips binaries: LGPL-3.0-or-later) | https://github.com/lovell/sharp |
| sonner | ^1.7.1 | MIT | https://github.com/emilkowalski/sonner |
| tailwind-merge | ^2.5.5 | MIT | https://github.com/dcastil/tailwind-merge |
| tailwindcss-animate | ^1.0.7 | MIT | https://github.com/jamiebuilds/tailwindcss-animate |
| three | ^0.186.1 | MIT | https://github.com/mrdoob/three.js |
| three-gpu-pathtracer | 0.0.27 | MIT | https://github.com/gkjohnson/three-gpu-pathtracer |
| three-mesh-bvh | 0.10.0 | MIT | https://github.com/gkjohnson/three-mesh-bvh |
| unzipper | ^0.12.5 | MIT | https://github.com/ZJONSSON/node-unzipper |
| xlsx (SheetJS Community Edition) | 0.20.3 | Apache-2.0 | https://git.sheetjs.com/sheetjs/sheetjs |
| zod | ^3.24.1 | MIT | https://github.com/colinhacks/zod |

### Development and build

| Package | Version | License | Project |
|---|---|---|---|
| @types/bcryptjs, @types/node, @types/qrcode, @types/react, @types/react-big-calendar, @types/react-dom, @types/three, @types/unzipper | see package.json | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| autoprefixer | ^10.4.20 | MIT | https://github.com/postcss/autoprefixer |
| eslint | ^8.57.1 | MIT | https://github.com/eslint/eslint |
| eslint-config-next | ^14.2.35 | MIT | https://github.com/vercel/next.js |
| jszip | ^3.10.1 | MIT or GPL-3.0-or-later (dual; used here under MIT) | https://github.com/Stuk/jszip |
| postcss | ^8.4.49 | MIT | https://github.com/postcss/postcss |
| prisma | ^5.22.0 | Apache-2.0 | https://github.com/prisma/prisma |
| tailwindcss | ^3.4.17 | MIT | https://github.com/tailwindlabs/tailwindcss |
| tsx | ^4.19.2 | MIT | https://github.com/privatenumber/tsx |
| typescript | ^5 | Apache-2.0 | https://github.com/microsoft/TypeScript |
| vitest | ^2.1.9 | MIT | https://github.com/vitest-dev/vitest |

## 2. Companion services in the repository

| Folder | Package | Version | License | Project |
|---|---|---|---|---|
| `rendu3d/` | playwright (with Chromium) | 1.55.0 | Apache-2.0 (Chromium: BSD-3-Clause and others) | https://github.com/microsoft/playwright |
| `terminal-bridge/` | @lydell/node-pty | ^1.2.0-beta.12 | MIT | https://github.com/lydell/node-pty (fork of https://github.com/microsoft/node-pty) |
| `terminal-bridge/` | tmux (host tool) | — | ISC | https://github.com/tmux/tmux |

## 3. Docker image (system packages, not redistributed in this repository)

The image is built from `node:20-alpine` and installs, at build time, Alpine packages under their own licenses:
Node.js (MIT), PostgreSQL 16 client (`psql`, `pg_dump`: PostgreSQL License), poppler-utils (`pdftoppm`, `pdfinfo`:
GPL-2.0-or-later), FFmpeg (LGPL-2.1-or-later / GPL depending on the build), fontconfig (MIT), DejaVu fonts (Bitstream
Vera free license / public domain), su-exec (MIT), OpenSSL (Apache-2.0). These tools are called as separate programs;
they are not linked to the application code.

## 4. Integrated self-hosted services (optional, not included)

The CRM can connect to these programs, installed separately by the user. None of their files are included in this
repository.

| Software | Role in the CRM | License | Project |
|---|---|---|---|
| PostgreSQL 16 (image `postgres:16-alpine`) | database | PostgreSQL License | https://github.com/postgres/postgres |
| Postiz | social media publishing (`/publier` iframe, public API) | AGPL-3.0 | https://github.com/gitroomhq/postiz-app |
| ChatbotX | Messenger / Instagram messaging, AI appointment-booking agent | MIT (except the "enterprise" folder, under a commercial license) | https://github.com/ChatbotXIO/ChatbotX |
| n8n | scheduled-job timer, automations | Sustainable Use License (fair-code) | https://github.com/n8n-io/n8n |
| OSRM | drive time between job sites | BSD-2-Clause | https://github.com/Project-OSRM/osrm-backend |
| Whisper (or any compatible server) | MMS voice-message transcription | MIT (OpenAI Whisper model) | https://github.com/openai/whisper |
| MinIO (or any S3 storage) | file storage | AGPL-3.0 | https://github.com/minio/minio |

## 5. Online services and open data

Called by the application when configured; subject to their providers' terms.

| Service / data | Use | Terms |
|---|---|---|
| Cloudflare Turnstile | bot protection for the public form and viewer | proprietary service, Cloudflare's terms |
| OpenRouter, API Anthropic, Replicate | AI models | each provider's terms |
| Twilio | text messages | Twilio's terms |
| Google (Gmail, Agenda, Ads, Places, Maps Static, Routes) | email, appointments, ads, maps | Google APIs terms |
| Meta (Graph API, Lead Ads, Conversions API) | ads and leads | Meta's terms |
| Photon (komoot) | address geocoding | Apache-2.0 software; data © OpenStreetMap (ODbL) — https://photon.komoot.io |
| Open-Meteo | weather forecasts | CC-BY 4.0 data — https://open-meteo.com |
| MET Norway (api.met.no) | weather forecasts | CC-BY 4.0 / NLOD data — https://api.met.no |
| OpenStreetMap via Protomaps (PMTiles tiles) | door-to-door base map | © OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright; Protomaps schema |
| Noto Sans fonts (tile glyphs, not in Git) | map labels | SIL OFL 1.1 — https://github.com/notofonts |
| Adresses Québec (RQA, MRNF) | door-to-door address reference | CC-BY 4.0 |
| Données Québec: RBQ registry, Québec City permits, property assessment rolls | prospecting | CC-BY 4.0 (per dataset) — https://www.donneesquebec.ca |

The attribution "© OpenStreetMap, Protomaps" and "Adresses : RQA, MRNF (CC-BY 4.0)" is shown on the map.

## 6. Files included in the repository

### 3D models, textures and lighting (`app/public/3d/`)

All under **CC0 1.0** (public domain). File-by-file details:
[`LICENCES-modeles.md`](app/public/3d/LICENCES-modeles.md),
[`LICENCES-textures.md`](app/public/3d/LICENCES-textures.md),
[`LICENCES-lumiere.md`](app/public/3d/LICENCES-lumiere.md).

- **Poly Haven** (https://polyhaven.com, license https://polyhaven.com/license): GLB models (stool, pendant light,
  chair, plants, board, fruit), White Plaster 02 and Oak Veneer 01 textures, HDRI environments
  "Small Empty Room 1" (Sergej Majboroda) and "Ballawley Park" (Savva Zakharov).
- **ambientCG** (https://ambientcg.com, license https://docs.ambientcg.com/license/): Marble 021, Concrete 034,
  Wood 049.

### Fonts (`app/src/lib/pdf/polices/`)

| Font | License | Project |
|---|---|---|
| Poppins (Regular, Medium, SemiBold, Bold) | SIL Open Font License 1.1 — © 2020 The Poppins Project Authors | https://github.com/itfoundry/Poppins |
| Montserrat (Regular, Medium, SemiBold, Bold) | SIL Open Font License 1.1 — © 2011 The Montserrat Project Authors | https://github.com/JulietaUla/Montserrat |

The OFL 1.1 license text is in [`app/src/lib/pdf/polices/OFL.txt`](app/src/lib/pdf/polices/OFL.txt).

## 7. Hardware and protocols

- **REEKON T1R** (Bluetooth tape measure): the CRM implements the connection sequence described in the REEKON SDK
  documentation; no SDK file is redistributed. REEKON is a trademark of its owner.
- **Model Context Protocol (MCP)**: open specification — https://github.com/modelcontextprotocol.

---

The names and trademarks mentioned (Google, Meta, Facebook, Instagram, Twilio, Cloudflare, Anthropic, Claude,
OpenRouter, QuickBooks, REEKON…) belong to their respective owners; mentioning them implies no affiliation.
