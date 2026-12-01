# Run Health Check in the cloud with your WHOOP

Once it's deployed, your data flows like this, and none of it touches your computer:

```
Whoop band ──► Whoop phone app ──► Whoop cloud
                                     │  webhook (minutes after each sleep/recovery/workout is scored)
                                     ▼
                         OpenVitals on Vercel ──► Postgres (Neon)
                                     ▲
                    daily cron job ──┘  (backup sync + keeps the history backfill going)
```

When you first connect Whoop, the app **backfills your full Whoop history** (from 2016 onward, or `WHOOP_BACKFILL_START`). It covers recovery, HRV, resting HR, SpO2, strain, sleep duration and respiratory rate. A long history may take a couple of runs to finish. Each run saves its progress and the next one picks up from there. Press **Sync** on the Integrations page to speed it up.

Use your own database and WHOOP developer app for this deployment. For an on-device BPM display, follow the [Bluetooth setup](README.md#see-live-heart-rate).

---

## 1. Put the code on your GitHub

Make a copy of [Health Check](https://github.com/colinrobertson536-oss/Health-Check) in a GitHub repository you control, then clone your copy. Use it as the source repository for Vercel.

## 2. Create a database (Neon)

1. Sign up at https://neon.tech and create a project (Postgres 16).
2. Copy the **connection string** (starts with `postgresql://…`, with `?sslmode=require`).
3. Run the commands below from your checkout with Node.js 22+. Use the direct connection string for migrations.

```bash
npx --yes pnpm@9.15.4 install --frozen-lockfile
DATABASE_URL_UNPOOLED="<your direct Neon connection string>" npx --yes pnpm@9.15.4 --filter @openvitals/database db:migrate
```

## 3. Generate secrets

Run this three times and keep the outputs for `BETTER_AUTH_SECRET`, `CRON_SECRET` and `INTEGRATION_WEBHOOK_SECRET`:

```bash
openssl rand -hex 32
```

`ENCRYPTION_KEY` must be exactly 32 characters. It encrypts your Whoop tokens.

```bash
openssl rand -hex 16
```

## 4. Deploy to Vercel

1. Go to https://vercel.com/new and import your GitHub repo.
2. Set **Root Directory** to `apps/web`. Vercel detects Next.js + pnpm.
3. Add these environment variables (you'll fill in the Whoop ones in step 5, then redeploy):

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon connection string |
| `BETTER_AUTH_SECRET` | secret #1 |
| `CRON_SECRET` | secret #2 |
| `INTEGRATION_WEBHOOK_SECRET` | secret #3 |
| `ENCRYPTION_KEY` | the 32-char key |
| `BETTER_AUTH_URL` | `https://<your-app>.vercel.app` |
| `WHOOP_CLIENT_ID` | from step 5 |
| `WHOOP_CLIENT_SECRET` | from step 5 |
| `NODE_ENV` | `production` |

Enable Vercel's system environment variables so the app can use `VERCEL_PROJECT_PRODUCTION_URL`. Set `APP_URL` to your production origin if you need to override that domain.

Optional: `AI_GATEWAY_API_KEY` turns on the AI chat and document parsing. `BLOB_STORAGE_PROVIDER=vercel` + `BLOB_READ_WRITE_TOKEN` are only needed for uploading lab PDFs. Whoop doesn't need either.

4. Deploy and note your URL.

## 5. Register a Whoop developer app

1. Go to https://developer-dashboard.whoop.com, sign in with your Whoop account and create an app.
2. **Redirect URL:** `https://<your-app>.vercel.app/api/integrations/whoop/callback`
3. **Scopes:** read:recovery, read:cycles, read:sleep, read:workout, read:profile, read:body_measurement
   OpenVitals also requests `offline` when connecting so cloud sync can refresh its access.
4. **Webhook URL:** `https://<your-app>.vercel.app/api/integrations/whoop/webhook`, model version **v2**
5. **Privacy policy URL:** `https://<your-app>.vercel.app/privacy`
6. Copy the Client ID and Client Secret into Vercel (`WHOOP_CLIENT_ID`, `WHOOP_CLIENT_SECRET`), then **Redeploy**.

## 6. Connect your band

1. Open your Vercel URL, create an account, and go to **Integrations → Whoop → Connect**.
2. Approve access on Whoop's page. You're sent back, and the history backfill starts on the server.
3. Close your laptop. From then on:
   - New data arrives by **webhook** a few minutes after Whoop scores each sleep, recovery or workout. Your phone just needs to sync with the Whoop app as normal.
   - A **daily cron** (`/api/cron/sync-integrations`, 09:00 UTC) catches anything missed and keeps a large backfill moving. On Vercel Pro you can make it more frequent in `apps/web/vercel.json`.

## Troubleshooting

- **Check the cron by hand:**

```bash
curl -H "Authorization: Bearer <CRON_SECRET>" https://<your-app>.vercel.app/api/cron/sync-integrations
```

- **Webhooks returning 401:** `WHOOP_CLIENT_SECRET` in Vercel doesn't match the Whoop dashboard.
- **Sync errors** show on the Integrations page (`lastSyncError`). You can also find them in Vercel's **Logs** by searching `[sync]` or `[webhook/whoop]`.
