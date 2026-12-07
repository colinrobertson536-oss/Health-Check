<p align="center">
  <h1 align="center">Health Check</h1>
</p>

<p align="center">
  A self-hosted WHOOP and heart history dashboard built on OpenVitals.
  <br />
  <a href="https://github.com/colinrobertson536-oss/Health-Check"><strong>Health Check on GitHub</strong></a> · <a href="https://github.com/zmeyer44/OpenVitals">OpenVitals upstream</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-blue" alt="License" /></a>
</p>


---

> **Actively maintained:** this project is public and I'll keep pushing updates to improve it. Issues and ideas are welcome.

## Install Health Check

Install [Node.js 22+](https://nodejs.org) and [Docker with Compose](https://docs.docker.com/compose/install/), then clone this repository with a GitHub account that has access.

```bash
git clone https://github.com/colinrobertson536-oss/Health-Check.git
cd Health-Check
node scripts/setup-local.mjs
docker compose --profile app up --build -d
```

The setup command creates an ignored `.env` with generated secrets. Compose starts Postgres, applies the included migrations, and starts the web app. Open [the local sign-up page](http://localhost:3000/register), create an account, complete the setup screens, then open **Heart**. Docker stores the database and uploaded files in named volumes.

To stop the app, run `docker compose --profile app down`. To update, pull the latest Git changes and repeat the Compose startup command. If a local port is already in use, set `WEB_PORT` or `POSTGRES_PORT` in `.env`. When changing the web port, also update `APP_URL` and `BETTER_AUTH_URL` to the new local origin.

### See live heart rate

1. On your phone, open WHOOP and go to the device icon → **Device Settings → Status**. Turn on **Heart Rate Broadcast**. [WHOOP device settings](https://support.whoop.com/s/article/Navigating-the-WHOOP-Mobile-App?language=en_US)
2. Open **Heart** in a browser with Web Bluetooth, such as Chrome on a supported desktop, with Bluetooth enabled. Use `http://localhost:3000` for a local install or an HTTPS URL for a hosted install. [Chrome Web Bluetooth support](https://developer.chrome.com/docs/capabilities/bluetooth)
3. Click **Pair Bluetooth** and choose your nearby band. If the band is missing, close the picker and click **Scan all devices**. Incoming BPM and its recent trace stay in the current browser tab.

In Brave, open `brave://flags/#brave-web-bluetooth-api`, set **Web Bluetooth API** to **Enabled**, and relaunch the browser before pairing. [Brave Web Bluetooth setting](https://github.com/brave/brave-core/pull/19470)

### Record with an iPhone

The iPhone recorder saves timestamped Bluetooth heart-rate readings while the phone is locked. Open the recorder to sync the saved readings, then use **Heart → Recorded heart rate** to examine a time window or download the selected day's CSV. [Install and use the iPhone recorder](apps/ios/README.md)

### Sync recorded WHOOP history

For recorded recovery, resting heart rate, HRV, and daily trends, create your own WHOOP developer app and follow the [WHOOP cloud setup guide](WHOOP_CLOUD_SETUP.md). Register the HTTPS callback for your own deployment and keep its client secret in that deployment's environment settings. After connecting under **Integrations**, open **Heart** to browse recorded days and see how recent readings compare with your personal history.

A clinician uses an ECG tracing to confirm AFib. The Heart page shows BPM and descriptive changes in your recorded readings. [AFib guideline](https://professional.heart.org/en/science-news/2023-acc-aha-accp-hrs-guideline-for-the-diagnosis-and-management-of-atrial-fibrillation)

## Screenshots

The Heart page, shown with generated demo data (not real readings).

![Recorded heart rate: day overview and 15-minute detail](docs/screenshots/heart-recorded.png)

![Heart visualizer with daily WHOOP metrics](docs/screenshots/heart-visualizer.png)

![Daily trends for resting heart rate, HRV, recovery and more](docs/screenshots/heart-trends.png)

## About OpenVitals

OpenVitals parses, normalizes, and tracks health records from any lab, provider, or format. Upload a PDF from Quest Diagnostics, sync your Whoop, or import a CSV — AI extracts every value, maps it to standard codes, and lets you track trends across years of results. Every observation traces back to its source with full provenance, confidence scoring, and a complete audit trail.

Health Check is self-hosted only: you run it on your own machine or your own cloud account, and your data stays in your database. There is no hosted instance and no Health Check account to sign up for.

## Features

- **AI-Powered Ingestion** — Upload lab PDFs, CSVs, images, or any medical document. AI parses and normalizes values, units, and codes automatically.
- **Full Provenance** — Every data point traces back to its source document, parser version, and confidence score. No black boxes.
- **AI Health Chat** — Ask questions about your health data and get answers grounded in your actual records, with citations to specific observations and dates.
- **Wearable Integration** — Connect Whoop (and more coming) to pull in recovery scores, HRV, sleep, and activity data alongside your lab work.
- **Scoped Sharing** — Create time-limited, category-filtered shares for your doctors. Your cardiologist sees lipids and vitals. Your nutritionist sees diet-related labs.
- **Medication Tracking** — Log medications and supplements, then correlate them against your biomarker trends over time.
- **Biomarker Dashboard** — Unified view of all health metrics with trend charts, optimal ranges, and status indicators.
- **13+ Data Categories** — Labs, vitals, medications, conditions, encounters, imaging, dental, immunizations, allergies, procedures, social history, family history, and wearable data.
- **Plugin SDK** — Extend with custom parsers, views, and analyzers.
- **Self-Hostable** — TypeScript end-to-end, Postgres, Drizzle ORM, tRPC. Run it yourself, read every line of code.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | [Next.js](https://nextjs.org) 16 (App Router, Turbopack) |
| Language | [TypeScript](https://www.typescriptlang.org) 5.9 |
| UI | [React](https://react.dev) 19, [Radix UI](https://www.radix-ui.com), [Tailwind CSS](https://tailwindcss.com) 4 |
| API | [tRPC](https://trpc.io) 11 (end-to-end type safety) |
| Database | [PostgreSQL](https://www.postgresql.org) 16, [Drizzle ORM](https://orm.drizzle.team) |
| Auth | [BetterAuth](https://www.better-auth.com) (email/password, Google OAuth) |
| AI | [Anthropic Claude](https://www.anthropic.com) via [Vercel AI SDK](https://sdk.vercel.ai) |
| Monorepo | [pnpm](https://pnpm.io) workspaces, [Turborepo](https://turbo.build) |
| File Storage | [Vercel Blob](https://vercel.com/docs/storage/vercel-blob) (production) / local filesystem (dev) |
| Charts | [Recharts](https://recharts.org) |
| E2E Tests | [Playwright](https://playwright.dev) |

## Project Structure

```
openvitals/
├── apps/
│   └── web/                     # Next.js frontend & API
│       ├── app/                 # App Router (auth, dashboard, marketing, onboarding)
│       ├── components/          # Shared React components
│       ├── features/            # Feature modules (AI chat, marketing, layout)
│       └── server/              # tRPC routers, auth config, integrations
├── packages/
│   ├── ai/                      # AI/Claude integration logic
│   ├── blob-storage/            # File storage abstraction
│   ├── common/                  # Shared types and utilities
│   ├── database/                # Drizzle schema, migrations, queries, seeds
│   ├── events/                  # Event system
│   ├── ingestion/               # Document parsing logic
│   ├── plugin-sdk/              # Plugin system SDK
│   └── sharing/                 # Data sharing utilities
└── services/
    └── ingestion-worker/        # Background worker for async document processing
```

## Native Development

### Prerequisites

- [Node.js](https://nodejs.org) >= 20
- [pnpm](https://pnpm.io) 9.15+
- [Docker](https://www.docker.com) (for PostgreSQL, or bring your own Postgres 16+ instance)

### 1. Clone the repository

```bash
git clone https://github.com/colinrobertson536-oss/Health-Check.git
cd Health-Check
```

### 2. Install dependencies

```bash
pnpm install
```

### 3. Start PostgreSQL

Using Docker Compose:

```bash
docker compose up -d
```

This starts a Postgres 16 instance on `localhost:5432` with database `openvitals`, user `postgres`, password `postgres`.

If you have your own Postgres instance, skip this step and set `DATABASE_URL` accordingly in the next step.

### 4. Configure environment variables

```bash
node scripts/setup-local.mjs
test -e apps/web/.env.local || cp .env apps/web/.env.local
```

The defaults in `.env.example` work with the Docker Compose database, and the setup script fills every blank secret. Keep the generated secrets in your local environment files. Update both files when changing local settings.

```bash
# Database — matches docker-compose.yml defaults
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/openvitals

# Auth
BETTER_AUTH_SECRET=<generated by scripts/setup-local.mjs>
BETTER_AUTH_URL=http://localhost:3000

# AI — set your model (requires an Anthropic API key configured in your AI gateway)
AI_DEFAULT_MODEL=claude-sonnet-4-20250514

# Storage — "local" stores uploads on disk in development
BLOB_STORAGE_PROVIDER=local

# Encryption — must be exactly 32 bytes
ENCRYPTION_KEY=<generated by scripts/setup-local.mjs>

# Ingestion worker
RENDER_WORKER_URL=http://localhost:4000
RENDER_WEBHOOK_SECRET=<generated by scripts/setup-local.mjs>

# App
APP_URL=http://localhost:3000
NODE_ENV=development
```

#### Optional services

These are not required for basic local development but enable additional features:

| Variable | Service | Purpose |
|----------|---------|---------|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth | "Sign in with Google" |
| `WHOOP_CLIENT_ID` / `WHOOP_CLIENT_SECRET` | Whoop API | Wearable data sync |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis | Rate limiting |
| `RESEND_API_KEY` | Resend | Transactional email |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Google Maps | Testing site locator |

### 5. Run database migrations

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/openvitals pnpm --filter @openvitals/database db:migrate
```

Optionally, seed the database with sample data:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/openvitals pnpm --filter @openvitals/database db:seed
```

### 6. Start the development servers

```bash
pnpm dev
```

This starts all services concurrently via Turborepo:

| Service | URL | Description |
|---------|-----|-------------|
| Web app | [http://localhost:3000](http://localhost:3000) | Next.js frontend & API |
| Ingestion worker | [http://localhost:4000](http://localhost:4000) | Background document processing |

### 7. Open the app

Visit [http://localhost:3000](http://localhost:3000) to create an account and start uploading health data.

## Useful Commands

```bash
pnpm dev              # Start all services in development mode
pnpm build            # Production build
pnpm lint             # Run linter across all packages
pnpm typecheck        # Type-check all packages
pnpm format           # Format code with Prettier

# Database
pnpm db:generate      # Generate a new migration after schema changes
pnpm db:migrate       # Apply pending migrations
pnpm db:seed          # Seed the database

# From packages/database
pnpm db:studio        # Open Drizzle Studio (visual database browser)

# From apps/web
pnpm test:e2e         # Run Playwright end-to-end tests
pnpm test:e2e:ui      # Run Playwright tests with interactive UI
```

## Deployment

The project includes a `render.yaml` for deploying the ingestion worker to [Render](https://render.com). The Next.js web app deploys to any platform that supports Node.js — [Vercel](https://vercel.com), Render, Railway, Fly.io, or a plain VPS.

For production deployments:

1. Set `BLOB_STORAGE_PROVIDER=vercel` and configure `BLOB_READ_WRITE_TOKEN` for file uploads.
2. Use a managed Postgres instance and set `DATABASE_URL`.
3. Set strong values for `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`, and `RENDER_WEBHOOK_SECRET`. In production the app and worker refuse to start the ingestion flow without `RENDER_WEBHOOK_SECRET`.
4. Set `BETTER_AUTH_URL` to your production origin. Set `APP_URL` to the same origin if your deployment does not provide `VERCEL_PROJECT_PRODUCTION_URL`.

## Contributing

Contributions are welcome. Please open an issue to discuss your idea before submitting a pull request.

## License

Health Check is a fork of OpenVitals and is licensed under the [GNU General Public License v3.0](LICENSE).

## Disclaimer

Health Check is a personal data viewer, not a medical device. It does not diagnose, treat, or monitor any condition, and nothing it shows is medical advice. Talk to a clinician about your health.
