# Deployment (zero budget)

Target: **Neon Free** (Postgres) + **Vercel Hobby** (web) + **GitHub Actions** (worker) + **Telegram Bot API**.
None of these require payment. Do not enable paid add-ons without deciding to.

> **Deployed 2026-11-26:** production at <https://ticket-monitor-black.vercel.app> (Vercel project `ticket-monitor`,
> Git-connected, Node 24, Corepack on for pnpm 11), database on Neon project `ticket-monitor` (`aws-us-east-1`,
> Postgres 18, migrations applied, providers seeded), GitHub secrets `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`,
> `TELEGRAM_CHAT_ID` set, Monitor workflow enabled and a manual run succeeded against Neon. The steps below are how
> it was done (and how to redo it elsewhere).

## 1. Neon

1. Create a project at <https://console.neon.tech> (region close to Vercel's function region, e.g. Frankfurt or
   US East). Postgres 17.
2. In **Connection details** copy two strings:
   - **Pooled** (host contains `-pooler`) → `DATABASE_URL`
   - **Direct** (pooling off) → `DIRECT_DATABASE_URL`
     Both must include `?sslmode=require`.
3. Apply migrations and seed providers from your machine:
   ```bash
   DIRECT_DATABASE_URL='postgresql://…direct…' pnpm db:migrate
   DATABASE_URL='postgresql://…pooled…' pnpm db:seed
   ```
4. Free-tier monitoring: the dashboard's **سلامت سیستم** page shows database size against the ~0.5 GB allowance;
   Neon's console shows compute hours. Retention keeps the database small (see DATABASE.md).

## 2. Vercel (web only)

1. Push this repository to GitHub, then **Add New → Project** in Vercel and import it.
2. **Root Directory:** `apps/web` (Vercel detects Next.js and pnpm). `apps/web/vercel.json` sets the build command
   `pnpm --dir ../.. db:generate && pnpm --dir ../.. db:migrate && pnpm build`: the Prisma client is generated
   explicitly (Vercel restores `node_modules` from cache, so `postinstall` does not always run) and migrations are
   applied on every deploy (idempotent).
3. Environment variables (Production, and Preview if you use it):

   | Variable                 | Value                                                                                |
   | ------------------------ | ------------------------------------------------------------------------------------ |
   | `DATABASE_URL`           | Neon pooled URL                                                                      |
   | `DIRECT_DATABASE_URL`    | Neon direct URL (used by the build's migrate step)                                   |
   | `AUTH_SECRET`            | `openssl rand -base64 48`                                                            |
   | `NEXT_PUBLIC_APP_URL`    | `https://<your-project>.vercel.app` (exact origin; used for CSRF checks and cookies) |
   | `ADMIN_BOOTSTRAP_SECRET` | `openssl rand -hex 16` — remove after creating the admin                             |
   | `ADMIN_EMAIL`            | optional: only this e-mail may use `/setup`                                          |
   | `TELEGRAM_BOT_TOKEN`     | from BotFather (needed for "test message" and manual checks)                         |
   | `TELEGRAM_CHAT_ID`       | optional if set in Settings                                                          |
   | `LOG_LEVEL`              | `info`                                                                               |

   Also set `ENABLE_EXPERIMENTAL_COREPACK=1` so Vercel uses the pnpm version pinned in `packageManager`.
   Never set `ENABLE_TEST_PROVIDERS` in production (the app refuses to start if it is `true` on Vercel production).

4. Deploy, open `/setup`, create the administrator, then delete `ADMIN_BOOTSTRAP_SECRET` and redeploy.
5. Notes: no background process runs on Vercel. The only provider calls from Vercel are the bounded manual
   "check now" requests (≤ 45 s, `maxDuration = 60`). Secure cookies are enabled automatically for `https://` URLs.

## 3. GitHub Actions (worker)

1. Repository → **Settings → Secrets and variables → Actions → New repository secret**:
   `DATABASE_URL` (Neon **pooled**), `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (optional if set in the dashboard).
2. The workflow `.github/workflows/monitor.yml` is active once it is on the **default branch** (`main`).
   Run it once manually: **Actions → Monitor → Run workflow**. Check the run log and the dashboard's System Health.
3. Scheduled runs are best-effort (see WORKER.md); GitHub disables schedules after 60 days of repository inactivity —
   re-enable them on the Actions tab.
4. **Budget:** the schedule is every 15 minutes to stay inside Neon Free (details in WORKER.md → Free-tier budget).
   The repository is public, so Actions minutes are free.
5. `ci.yml` runs formatting, lint, typecheck, unit, migration drift check, integration, production build and E2E on
   every push/PR to `main`.

## 4. Telegram

1. @BotFather → `/newbot` → token → `TELEGRAM_BOT_TOKEN` (Vercel + GitHub secret).
2. Message your bot, open `https://api.telegram.org/bot<TOKEN>/getUpdates`, copy `result[].message.chat.id`.
   For a channel: add the bot as admin and use `@channelname` or the `-100…` id.
3. Dashboard → **تنظیمات** → save the chat id → **ارسال پیام آزمایشی**.

## 5. Local / self-hosted

- Without Docker: any PostgreSQL 15+, then the README's local setup.
- With Docker: `docker compose up -d postgres` (database only) or `docker compose --profile app up --build`
  (database + web dev server + continuous worker; reads `.env`).
- A permanent worker anywhere: `DATABASE_URL=… pnpm worker:continuous`. It can run alongside GitHub Actions;
  leases prevent double checks.

## Environment matrix

| Variable                                 |     Vercel     | GitHub Actions  |   Local   |
| ---------------------------------------- | :------------: | :-------------: | :-------: |
| `DATABASE_URL`                           |       ✅       |       ✅        |    ✅     |
| `DIRECT_DATABASE_URL`                    |       ✅       |        —        |    ✅     |
| `TEST_DATABASE_URL`                      |       —        |     CI only     |   tests   |
| `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL`     |       ✅       |        —        |    ✅     |
| `ADMIN_BOOTSTRAP_SECRET`, `ADMIN_EMAIL`  | bootstrap only |        —        | bootstrap |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |       ✅       |       ✅        | optional  |
| `WORKER_*`, `MONITOR_*`                  |       —        | set in workflow | optional  |
| `LOG_LEVEL`                              |       ✅       |       ✅        | optional  |
