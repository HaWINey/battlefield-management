<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/battlefield-logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/battlefield-logo-light.png">
    <img src="assets/battlefield-logo-light.png" alt="Battlefield Management" width="360">
  </picture>
</h1>

<p align="center"><a href="https://battlefieldmanagement.com"><b>battlefieldmanagement.com</b></a> · Official website</p>

<p align="center"><a href="README.fr.md">Français</a> · <b>English</b></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Sustainable%20Use%201.0-F26419" alt="License: Sustainable Use License 1.0"></a>
  <img src="https://img.shields.io/badge/Next.js-14-black?logo=nextdotjs" alt="Next.js 14">
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16">
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white" alt="Docker Compose">
  <img src="https://img.shields.io/badge/self--hosted-yes-2E7D32" alt="Self-hosted">
  <img src="https://img.shields.io/badge/UI-French%20(Qu%C3%A9bec)-0055A4" alt="UI in French (Québec)">
  <img src="https://img.shields.io/badge/MCP-Claude-D97757" alt="MCP connector for Claude">
  <img src="https://img.shields.io/badge/AI-bring%20your%20own%20key-6E56CF" alt="AI: bring your own key">
</p>

<p align="center"><b>Take control of the field. Leads, quotes, job sites, crew and accounting in one self-hosted command post.</b></p>

## A word from Maverick

Hey everyone,

I'm Maverick, a young entrepreneur in landscaping and renovation. My entrepreneurial journey started several years ago, but for the past two years I've been working mainly in those two fields. Running my company was easy at first, when it was just me. But as demand and the business grew, I had no system to manage my leads, quotes, projects and payments. I tried Jobber, but I wasn't happy with the service or the crazy price, so I cancelled my subscription. For a while I did everything in Excel and on paper, but it was slow and inefficient.

A year ago, I bought myself a personal server to tinker with my projects, and that's when I discovered vibe coding! So I gave myself a mission: build my own system to run my company the way I need it. That's where the name Battlefield Management comes from: every day as an entrepreneur is a battle, at least for me. At first the software was very simple, just a way for me to keep track of my leads, clients, projects and schedule. Then, as I kept using it, I added whatever I wanted to have.

So here's the first version of my CRM/ERP software. It's not perfect and it's entirely vibe coded: Opus 5.5 and Fable 5.2 worked overtime on this one!

I'm offering it here for free, for personal use and for your business, if you want to host it yourself! Full onboarding and a paid version are coming soon, but if you want a subscription right now, write to me and I'll see what I can do. If you have questions or improvements to suggest, don't hesitate to reach out at info@battlefieldmanagement.com.

Good luck to all of you! If you use it, send me photos of you using it!

<p align="center">
  <img src="assets/app-tableau-de-bord.webp" alt="Screenshot of the “My day” dashboard with sample data: signed this month, to collect, overdue, call queue and the next 7 days of appointments and job starts." width="820">
</p>

Battlefield Management is a CRM and job-site management platform for renovation and construction contractors in
Québec. It covers the whole cycle, from the first click on an ad to the end of the warranty: an AI answers your leads
at night, you send a three-tier quote the same evening, the customer signs online, the project plans itself and every
cost lands in its job. Everything runs on your own server and can be fully driven from Claude through the built-in
MCP connector.

> **Bring your own AI.** The CRM does not ship any AI model and includes no credits. Each company plugs in its own key
> (OpenRouter, Anthropic, Replicate…) or its own server (Whisper) and pays its provider directly. Without a key, the
> CRM works fully, just without the AI features. See [AI models](#ai-models).

**Free for your business.** You can install it and use it to run your own company at no cost. You may not sell it or
offer it as a service to other companies. See [License](#license).

> **Language.** The user interface, generated documents (quotes, contracts, invoices) and messages are in French
> (Québec) and built around Québec rules (GST/QST, RBQ, NEQ, Canada's anti-spam law). The code comments are mostly in
> French too.

The fictional company in the sample data is called **Exemple Construction**: rename it and set your own identity in
the app (see [Company identity](#company-identity)).

## Contents

- [A word from Maverick](#a-word-from-maverick)
- [Install](#install)
- [Install with an AI agent](#install-with-an-ai-agent)
- [How it works](#how-it-works)
- [Features](#features)
- [Drive it from Claude (MCP)](#drive-it-from-claude-mcp)
- [AI models](#ai-models)
- [Optional integrations](#optional-integrations)
- [Comparison](#comparison)
- [What leaves your server](#what-leaves-your-server)
- [Security](#security)
- [Development and tests](#development-and-tests)
- [Backups](#backups)
- [FAQ](#faq)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Install

Requirements: Docker and Docker Compose v2, 4 GB of free RAM (building the image needs more: type checking uses up
to 8 GB).

```bash
git clone https://github.com/HaWINey/battlefield-management && cd battlefield-management && cp .env.example .env && docker compose up -d
```

Before the first `docker compose up`, fill in at least these variables in `.env`:

| Variable | Value |
|---|---|
| `POSTGRES_PASSWORD` | a strong password |
| `AUTH_SECRET` | `openssl rand -base64 32` (never change it afterwards) |
| `APP_ENCRYPTION_KEY` | `openssl rand -base64 32` (required for 2FA) |
| `INTAKE_SECRET` | `openssl rand -hex 32` (machine calls: scheduled jobs, website form) |
| `AUTH_URL` | `http://localhost:3010` locally, otherwise the public URL (`https://crm.example.com`) |
| `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` | the first super-admin account |

Step by step, building the image yourself:

```bash
git clone https://github.com/HaWINey/battlefield-management && cd battlefield-management
cp .env.example .env          # then fill in the variables above
docker compose up -d --build
docker compose logs -f crm-app
```

On startup, `docker-entrypoint.sh` automatically:

1. waits for PostgreSQL;
2. backs up the database (`pg_dump`) to `./backups/demarrage/` if it already holds data;
3. applies the migrations (`prisma migrate deploy`); they also create the starting organization
   "Exemple Construction" (`org_principale`);
4. checks that the image schema matches the database (stops otherwise);
5. runs the idempotent seed (`prisma/seed.ts`), which creates the super-admin from `SUPERADMIN_EMAIL` and
   `SUPERADMIN_PASSWORD` (the password is only used at creation, never re-applied).

The app listens on **http://127.0.0.1:3010** (`APP_PORT`). For public access (phones on the job site), put it behind
an HTTPS reverse proxy (Caddy, nginx, Traefik, Cloudflare Tunnel…) and update `AUTH_URL`.

Useful commands:

```bash
# Re-run the seed manually
docker compose exec crm-app tsx prisma/seed.ts

# Starter estimator catalog and chart of accounts (one-off scripts, "tools" image)
scripts/crm-script.sh app/prisma/seed-estimateur.ts --go
scripts/crm-script.sh app/prisma/seed-accounting.ts

# Invite a platform administrator by email (72 h activation link)
scripts/crm-script.sh app/prisma/creer-admin-plateforme.ts admin@example.com "First Last"
```

> The scripts in `scripts/` assume the "tools" image (`build` stage of the Dockerfile, tagged `crm-outils:latest`) and
> a `.env` file at the repository root; adapt the paths to your setup.

Recommended PostgreSQL roles in production (apply once, see the files):
`migrations-manuelles/2026-11-16-crm-app.sql` (RLS, then `DATABASE_URL_APP`) and
`migrations-manuelles/2026-11-15-mcp-readonly.sql` (then `DATABASE_URL_MCP_READONLY`).

### Company identity

Identity is set **in the app**, per organization:

- **Company profile** (`/admin/entreprise`, also in Settings): trade name, legal name, NEQ, RBQ licence, GST/QST
  numbers, address, phones, email, website, legal representative, message signature, payment terms, Interac
  transfer, default warranty. This data feeds the PDFs, contracts, invoices, emails and public pages.
- **Parameters › Brand**: logo, colors, font, corner radius and message signature.
- **Settings**: appointment slots, follow-ups, message templates, signing discount, etc.
- **Parameters › Integrations**: each company's Google, Meta, Postiz and ChatbotX accounts.

A few environment variables complete the texts generated outside the UI: `ENTREPRISE_NOM`, `ENTREPRISE_TELEPHONE`,
`ENTREPRISE_DESCRIPTION`, `ASSISTANT_PRENOM` (first name of the leads AI assistant), `SIGNATAIRE_SOUMISSIONS`,
`DOMAINES_INTERNES`, `SITE_URL` and `ADRESSE_POSTALE_OPERATRICE` (required by Canada's anti-spam law in commercial
emails). See `.env.example`.

### Scheduled jobs

There is no worker container: an external timer (host cron, n8n, systemd…) calls the worker routes with the
`x-worker-secret` header set to `INTAKE_SECRET`.

```cron
* * * * *     curl -s -X POST http://127.0.0.1:3010/api/worker/poll     -H "x-worker-secret: $INTAKE_SECRET"
* * * * *     curl -s -X POST http://127.0.0.1:3010/api/worker/jobs     -H "x-worker-secret: $INTAKE_SECRET"
0 3 * * *     curl -s -X POST http://127.0.0.1:3010/api/worker/ads-sync -H "x-worker-secret: $INTAKE_SECRET"
```

- `poll`: incoming messages, AI assistant replies, follow-ups, job-site notifications, daily tasks.
- `jobs`: queue of scheduled sends (emails, texts, newsletter…).
- `ads-sync`: Meta / Google Ads campaign statistics.
- Other routes in `app/src/app/api/worker/` (email labelling, email imports).

`scripts/appel-worker.sh <route>` makes that call, reading the secret from `.env`.

## Install with an AI agent

A coding agent (Claude Code, Codex, Cursor…) can do almost all of the install. Secrets and provider accounts stay
your job: an agent should never invent or see your real keys.

What the agent can do:

```bash
git clone https://github.com/HaWINey/battlefield-management && cd battlefield-management
cp .env.example .env
# generate the internal secrets and write them to .env
sed -i "s|^AUTH_SECRET=.*|AUTH_SECRET=$(openssl rand -base64 32)|" .env
sed -i "s|^APP_ENCRYPTION_KEY=.*|APP_ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env
sed -i "s|^INTAKE_SECRET=.*|INTAKE_SECRET=$(openssl rand -hex 32)|" .env
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
docker compose up -d --build
docker compose logs crm-app | tail -50     # look for the end of the seed, then http://127.0.0.1:3010
```

What only you can do:

1. Choose `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` and `AUTH_URL` (your public domain).
2. Create the OAuth apps and provider accounts you want to connect (Google Cloud for Gmail and Calendar, Meta for
   Developers, Google Ads, Twilio, OpenRouter or Anthropic…) and paste their keys into `.env`.
3. Set up the HTTPS proxy and the timer for the [scheduled jobs](#scheduled-jobs).
4. Sign in, fill in the company profile and turn on 2FA.

Every integration is optional: without them, the CRM starts and works, just without real sends.

## How it works

```mermaid
flowchart LR
    U[Office, iPad, phone<br/>on the job site] -->|HTTPS| A
    C[Claude<br/>claude.ai, Desktop] -->|MCP + OAuth 2.1<br/>/api/mcp| A
    F[Website form] -->|/api/lead + Turnstile| A
    A[crm-app<br/>Next.js 14] --> P[(crm-postgres<br/>PostgreSQL 16 + RLS)]
    A --> S[(Files<br/>disk or S3/MinIO)]
    T[External timer<br/>cron, n8n, systemd] -->|/api/worker/*| A
    A -.optional.-> R[crm-rendu3d<br/>GPU rendering]
    A -.optional.-> X[Postiz · ChatbotX<br/>OSRM · Whisper]
    A -.optional.-> E[External services<br/>AI, Twilio, Gmail, Meta, Google]
```

```
.
├── app/                     Next.js 14 application (App Router, TypeScript)
│   ├── src/app/             Pages, API routes (/api/*), MCP connector (/api/mcp), OAuth (/oauth, /.well-known)
│   ├── src/lib/             Business logic (leads, quotes, accounting, scheduling, integrations…)
│   ├── src/lib/config/variables.ts   Catalog of every environment variable (checked at startup)
│   ├── prisma/              schema.prisma, versioned migrations, seed and one-off scripts
│   └── public/              Static files (CC0 3D models and textures)
├── rendu3d/                 Optional headless 3D rendering service (Playwright + Chromium, GPU)
├── terminal-bridge/         Optional bridge to a host tmux terminal (/terminal page for super-admins)
├── migrations-manuelles/    SQL to apply by hand (read-only / RLS PostgreSQL roles, rollbacks)
├── scripts/                 Operations tools (images, migrations, staging, integration tests)
├── Dockerfile               Multi-stage image (types + tests + build, then a slim runtime image)
├── docker-entrypoint.sh     Startup: wait for the DB, backup, migrations, drift check, seed
├── docker-compose.yml       crm-postgres + crm-app (+ optional crm-rendu3d)
└── docker-compose.staging.yml  Isolated copy to try an image without any real sends
```

- **Application**: Next.js 14, React 18, Tailwind CSS, Auth.js v5, Prisma 5, Zod.
- **Database**: PostgreSQL 16, Row Level Security per organization (`crm_app` role), read-only roles for the MCP SQL
  tool (`mcp_readonly`) and the subcontractor portal (`crm_portail`).
- **Files**: local disk (`crm_uploads` volume) or S3-compatible storage (AWS S3, MinIO).
- **Background jobs**: an external timer calls the `/api/worker/*` routes (see above).

## Features

<p align="center">
  <img src="assets/app-leads.webp" alt="Screenshot of the leads board with sample data: Kanban columns New, Contacted, Called no answer, Appointment booked, with estimated value per column." width="820">
</p>

**Leads and AI**

<p align="center">
  <img src="assets/app-fiche-lead-texto-ia.webp" alt="Screenshot of a lead file with sample data: the request, details, the four steps (measurements, materials, AI rendering, quote) and the text conversation answered by the AI assistant." width="820">
</p>

- Everything lands in the same list: text, form, ad or email. Kanban board grouped by type, stages, time spent in
  each column, duplicates and merging.
- Leads AI assistant: replies by email then by text, follows up at spaced intervals, respects quiet hours, qualifies
  and books the appointment in free slots. Semi-automatic mode with human approval.
- Public form (`/api/lead`) protected by Cloudflare Turnstile, allow-list and rate limits.
- Transcription of MMS voice messages (self-hosted Whisper).

**Quotes and e-signature**
- Estimator: materials catalog, production rates, room-by-room sheet, computed quantities.
- Three-tier quote with your prices and logo, detailed PDF, ready the same evening.
- Online signing page: optional items, discounts, payment schedule, signed copy sent to the customer, number of times
  the link was opened.
- AI renderings from the customer's photos.

**Contracts and warranties**
- Contract and warranty per type of work, validated before the first send; change orders.
- After-sales service: service requests, active warranties and expiry dates.

**Projects and Gantt**

<p align="center">
  <img src="assets/app-planification.webp" alt="Screenshot of the multi-site planning calendar with sample data: Gantt tasks of two job sites across the week, crew initials, calendar filters." width="820">
</p>

- Automatic kick-off at signature: plan, tasks, shopping list, internal budget (planned vs actual).
- Gantt with dependencies and critical path, crew calendar, time off, drive time between sites, job-site weather.
- Public project tracking page for the customer, profitability per job.

**Accounting**
- Double-entry: invoices generated from the quote, payments, receivables and payables, recurring entries and
  depreciation, bank reconciliation, period close.
- GST and QST report, financial statements (income statement, balance sheet, trial balance, general ledger, cash
  flow).
- AI scanner for receipts and invoices, AI bookkeeper that flags duplicates and anomalies.

**Field and mobile**
- Mobile employee portal: time clock, PIN kiosk, job-site log, photos, truck, inspections, health and safety,
  emergency.
- Measurements and room sketches, Bluetooth tape measure.
- Push notifications and notification bell.

**3D configurator**
- Kitchen and bathroom configurator shared with the customer: finishes, options, realistic renders (optional GPU
  service `crm-rendu3d`).

**Door-to-door**
- Offline map (PMTiles), territories, revisits, sales reps and commissions (iPhone `/terrain`, iPad).

**Marketing, ads and newsletter**

- Meta and Google Ads campaigns synced, Lead Ads forms imported as leads, Conversions API.
- Full funnel: spend, visits, requests, quotes, contracts.
- Weekly newsletter, social media publishing (Postiz), Messenger / Instagram (ChatbotX).

**Subcontractor and partner portal**
- Price requests to subcontractors with AI-analyzed replies, restricted read-only portal.
- Partner referrals (designers, brokers), suppliers and catalog.

**Multi-company**
- Each organization has its own data (PostgreSQL Row Level Security), brand, books and settings.
- Roles (super-admin, admin, office, field, door-to-door rep…), 2FA, audit log.
- "My day" dashboard, funnel review.
- `staging` environment with no real sends.

## Drive it from Claude (MCP)

The CRM exposes an **MCP** (Model Context Protocol) server at `/api/mcp`: several hundred tools (leads, clients,
quotes, projects, Gantt, accounting, marketing, 3D configurator…) and a generic bridge to the UI actions. You ask
"prepare the kitchen quote", Claude reads the file and does the work in the CRM.

- **OAuth 2.1** (discovery via `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource`):
  in claude.ai or Claude Desktop, add a custom connector with the URL `https://<your-crm>/api/mcp` and sign in with
  an admin account. The token is limited to that account's company.
- **Static token** (`MCP_TOKEN`) for clients that do not support OAuth.
- `MCP_WRITE_ENABLED=false` makes every tool read-only.
- Sensitive actions (sends to customers, money, deletions) create an **approval request** in the CRM instead of
  running.
- The `requete_sql` tool is only active if `DATABASE_URL_MCP_READONLY` points to the read-only role.

You use your own Claude account (or any MCP-compatible client): nothing is bundled.

## AI models

**Bring your own AI**: the CRM includes no model and no credits. You create an account with the provider of your
choice, paste your key into `.env` and pay for your usage directly to that provider.

A single AI layer (`app/src/lib/llm.ts`) picks the provider from `LLM_PROVIDER`:

| Provider | Variables | Notes |
|---|---|---|
| OpenRouter (default) | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | access to most models on the market, text and vision |
| Anthropic (Claude, direct API) | `LLM_PROVIDER=claude`, `ANTHROPIC_API_KEY`, `AI_MODEL` | Messages API |
| Replicate | `REPLICATE_API_TOKEN`, `REPLICATE_MODEL` | AI renderings from photos, monthly budget `RENDU_BUDGET_MENSUEL_USD` |
| Self-hosted Whisper | `WHISPER_URL`, `WHISPER_API_KEY` | voice-message transcription, stays on your network |

Every call goes through a timeout, a retry on overload and a monthly cost log. Without a key, the AI features are
simply inactive.

## Optional integrations

All of them are **off while their variables are empty**; the app works without them.

| Integration | Used for | Variables |
|---|---|---|
| Gmail / Google Calendar (OAuth) | sending and reading emails, appointments | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GMAIL_FROM`, `GOOGLE_CALENDAR_ID` |
| Twilio | inbound / outbound texts, MMS | `TWILIO_*`, `SMS_ENABLED`, `QUIET_HOURS` |
| OpenRouter / Anthropic | leads assistant, analyses, invoice reading | `OPENROUTER_API_KEY`, `LLM_PROVIDER`, `ANTHROPIC_API_KEY` |
| Replicate | AI renderings | `REPLICATE_API_TOKEN` |
| Whisper (self-hosted) | MMS voice transcription | `WHISPER_URL`, `WHISPER_API_KEY` |
| Meta (Ads, Lead Ads, CAPI) | campaigns, Facebook / Instagram leads, conversions | `META_*` |
| Google Ads | campaigns | `GOOGLE_ADS_*` |
| Google Places / Maps / Routes | partner search, satellite images, drive times | `GOOGLE_PLACES_API_KEY` |
| Cloudflare Turnstile | bot protection for the public form and viewer | `TURNSTILE_*`, `SITE_INTAKE_SECRET` |
| Postiz (self-hosted) | social media publishing (`/publier`) | `POSTIZ_*` |
| ChatbotX (self-hosted) | Messenger / Instagram | `CHATBOTX_*`, `CHATBOT_RDV_TOKEN` |
| n8n (self-hosted) | job timer, automations | `INTAKE_SECRET` |
| OSRM (self-hosted) | drive time between sites | `OSRM_URL` |
| S3 / MinIO | file storage | `STORAGE_DRIVER=s3`, `S3_*` |
| Web Push (VAPID) | phone notifications | `VAPID_*` |
| GPU 3D rendering | configurator captures without a browser | `rendu3d` profile, `RENDU3D_URL` |
| Open-Meteo / MET Norway, Photon | job-site weather, geocoding (no key) | `WEATHER_*` |
| Données Québec, RBQ | building permits, contractor registry | `PERMIS_*`, `SCRAPER_*` |

Optional GPU service:

```bash
docker compose --profile rendu3d up -d     # then RENDU3D_URL=http://crm-rendu3d:8095 in .env
```

To reach a Postiz or n8n running in another Compose project, add its external network to the `crm-app` service
(commented example at the bottom of `docker-compose.yml`).

## Comparison

| | Battlefield Management | Jobber | Buildertrend | Houzz Pro | Excel + email |
|---|---|---|---|---|---|
| Hosting | yours (Docker), your data stays with you | cloud (SaaS) | cloud (SaaS) | cloud (SaaS) | your files |
| Source code | available (Sustainable Use License) | closed | closed | closed | n/a |
| Language | French (Québec) first | mostly English | mostly English | mostly English | your choice |
| GST / QST, RBQ, NEQ, anti-spam law | built in | to configure | to configure | to configure | by hand |
| AI that answers leads by text | yes, with quiet hours and approval | depends on plan | varies | varies | no |
| Driven by Claude (MCP) | yes, the whole CRM | no | no | no | no |
| Double-entry accounting | built in | via external integration | via external integration | partial | no |
| Maturity, support | young project, community support | established product, commercial support | established product, commercial support | established product, commercial support | none |

Qualitative comparison, without prices: check current features and plans on each vendor's website. Names belong to
their respective owners.

## What leaves your server

The CRM and its database run on your machine. Only the services you turn on receive data, and only what they need:

| Who receives it | What | When |
|---|---|---|
| AI provider (OpenRouter or Anthropic) | text of lead messages, file context useful for the reply, analyzed documents (invoices, receipts, photos) | on every AI reply, analysis or document read |
| Replicate | customer photo and rendering instructions | on every requested AI rendering |
| Twilio | recipient number and text / MMS content | on every text sent or received |
| Google (Gmail, Calendar) | emails sent and read, appointments | per scheduled jobs and sends |
| Meta (Graph, CAPI) | campaign statistics; for CAPI, conversion events (hashed identifiers) | daily sync and on each conversion |
| Google Ads | statistics queries | daily sync |
| Google Places / Maps / Routes | addresses and place searches | on demand |
| Cloudflare Turnstile | the form visitor's anti-bot token | on every public form submission |
| Open-Meteo, MET Norway, Photon | job-site coordinates or address (no key) | weather display, geocoding |
| Données Québec, RBQ | public permit and licence queries | on demand |
| Hardware store websites | product searches for estimator prices | on demand |

Nothing leaves without a configured key. With `APP_ENV=staging` or `test`, there are no real sends (email, text,
Meta, Postiz, ChatbotX): everything is only logged. The project has no telemetry.

## Security

- **Approval of outbound actions.** Through the MCP connector, anything that sends something out, touches money or
  deletes creates a pending action; only the `/securite/approbations` page runs it. The leads assistant also has a
  semi-automatic mode with human approval.
- **Per-company isolation.** PostgreSQL Row Level Security with the `crm_app` role; an MCP token only sees its
  account's company.
- **Read-only SQL for Claude.** `requete_sql` runs in a `READ ONLY` transaction, limited to 5 s, on the
  `mcp_readonly` role, and under RLS.
- **Accounts.** 2FA (`APP_ENCRYPTION_KEY`), roles, audit log.
- **Public form.** Turnstile, allow-list, rate limits.
- **Exposure.** The published port only listens on `127.0.0.1`: go through an HTTPS proxy.
- **Before production.** Try every new version with `APP_ENV=staging` (`docker-compose.staging.yml`).

Vulnerabilities: **do not open a public issue**, see [SECURITY.md](SECURITY.md).

## Development and tests

```bash
cd app
npm ci
# Local PostgreSQL (for example a postgres:16 container with port 5432 published)
export DATABASE_URL="postgresql://crm:password@localhost:5432/crm?schema=public"
export AUTH_SECRET="dev-only"
npx prisma migrate deploy
npm run db:seed
npm run dev            # http://localhost:3000
```

- Changing the schema: edit `app/prisma/schema.prisma`, then create a migration
  (`npx prisma migrate dev --name <name>` or `scripts/nouvelle-migration.sh <name>`). The image refuses to start if
  the schema and the database diverge.
- Every new environment variable must be declared in `app/src/lib/config/variables.ts` (a test checks it) and added
  to `.env.example`.
- `APP_ENV=staging` or `test`: no real sends, only logged.

```bash
cd app
npm test               # unit tests (Vitest)
npm run typecheck      # tsc --noEmit
npm run lint
npm run check          # all three
```

Integration tests (`*.int.test.ts`, throwaway PostgreSQL and MinIO): `scripts/tests-integration.sh`. Building the
Docker image also runs `tsc` and `vitest`: a failing test blocks the image.

## Backups

- Database: `crm_pgdata` volume. A `pg_dump` backup is made on every startup in `./backups/demarrage/` (15 kept). By
  hand: `docker compose exec crm-postgres pg_dump -U crm -Fc crm > crm-$(date +%F).dump`
- Uploaded files: `crm_uploads` volume (or your S3 bucket).
- Door-to-door map tiles: `./tuiles/` (not in Git, see `app/scripts/pap/README-tuiles.md`).

## FAQ

**Is it free?** Yes, even to run your business. What is not allowed: selling it, reselling it or offering it as a
paid service to others. See [License](#license).

**Do I need an AI key?** Not to get started. The CRM does not provide AI: you bring your own key and pay your provider
directly. Without a key, the AI features are inactive and everything else works. An OpenRouter key covers most
features.

**Does my data go anywhere else?** Only to the services you turn on. See
[What leaves your server](#what-leaves-your-server).

**Can the AI send anything to my customers?** No. Quiet hours are respected, semi-automatic mode asks for your
approval, and through the MCP connector sends, money and deletions go through an approval request.

**Is there an English interface?** Not yet: the interface is in French (Québec) only for now.

**Can I manage several companies?** Yes: each organization has its own data, brand and books, isolated by Row Level
Security.

**Does it work on a phone?** Yes: the web app is designed for the office, the iPad and the phone on the job site
(employee portal, door-to-door, push notifications).

**Can I import my existing clients?** There is no import wizard in the UI yet; the simplest way is to create them
through the MCP connector (Claude reads your file and creates the records) or with a Prisma script.

## Roadmap

- Complete demo data to try it without configuring anything.
- Public continuous integration (types, lint, tests) on every pull request.
- Step-by-step install guide with an HTTPS proxy.
- Documentation of the MCP tools.
- English translation of the interface, if there is demand.

## Contributing

Issues, ideas and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md): no secrets or real data in
commits, a Prisma migration with every schema change, and `cd app && npm run check` must pass. By contributing, you
agree that your contribution is distributed under the Sustainable Use License 1.0 and may be relicensed under other
terms by the project owner.

Battlefield Management relies on many open source projects: Next.js, React, PostgreSQL, Prisma, Auth.js, Tailwind
CSS, Radix UI, three.js, MapLibre GL, Protomaps, react-pdf, pdf-lib, SheetJS, docx, sharp, Playwright, Vitest… and
integrates with self-hosted services (Postiz, ChatbotX, n8n, OSRM, Whisper, MinIO). The 3D models and textures come
from Poly Haven and ambientCG (CC0); the Montserrat and Poppins fonts are under the SIL OFL 1.1. Full list, versions
and licenses: **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)**.

## License

**Sustainable Use License 1.0**: full text in [LICENSE](LICENSE). It is the license created by n8n.

This project is **source-available**: it is **not** an OSI open source license, because it restricts resale.

- ✅ **Allowed, free of charge**: install, use and modify the CRM to **run your own business** (internal use), or for
  personal or non-commercial use. Share the code free of charge, for non-commercial purposes.
- ❌ **Not allowed**: selling or reselling the CRM or a modified version, bundling it into a paid product, or hosting
  it and offering it as a service (SaaS) to other companies.
- Every copy must keep the license text and the copyright notice; a modified version must say so clearly.

For any other use (resale, hosted service, partnership), contact the project owner through GitHub (open a discussion
or an issue titled "License" on this repository).

Third-party components remain under their own licenses (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
