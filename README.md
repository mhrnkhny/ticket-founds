# Ticket Monitor

Monitors Iranian train, flight and bus ticket sellers for seat availability and alerts you on Telegram when a
**real, verified** match for your whole group appears.

> Example: _Train, Tehran → Mashhad, 2026-12-08, 6 adults, providers MrBilit + Ghasedak24, checked every 15 minutes._
> If only 4 seats are free, that is reported as **partial**, never as available.

The system distinguishes seven states and never guesses: `AVAILABLE`, `PARTIAL`, `SOLD_OUT` (only when the provider
says so explicitly), `NOT_OPENED`, `UNKNOWN` (empty pages, unknown seat counts), `PROVIDER_UNAVAILABLE`
and `PROVIDER_ERROR`. An error or an empty result is never treated as sold out.

## Features

- **Persian RTL dashboard** (Next.js 16, Tailwind v4, shadcn/ui): overview, requests (search, filter, create, edit,
  pause/resume, delete, manual "check now"), request details (latest results, availability history, search
  history, failures, notifications), providers (status, reliability, enable/disable), availability history,
  notifications (delivery status, manual resend), system health (worker runs, delays, storage), settings.
- **Real provider integrations, verified live on 2026-11-26** (see [docs/PROVIDERS.md](docs/PROVIDERS.md)):

  | Provider   | Train | Flight | Bus | Status                                        |
  | ---------- | :---: | :----: | :-: | --------------------------------------------- |
  | Alibaba    |  ✅   |   ✅   | ✅  | Operational                                   |
  | MrBilit    |  ✅   |   ✅   | ✅  | Operational                                   |
  | Ghasedak24 |  ✅   |   —    |  —  | Operational                                   |
  | Safar724   |   —   |   —    | ✅  | Operational                                   |
  | Raja       |  ⛔   |   —    |  —  | Blocked (403 + CAPTCHA-gated search)          |
  | Flytoday   |  ⛔   |   ⛔   | ⛔  | Not integrated (robots.txt disallows its API) |

- **Availability engine**: per-option passenger matching (adults + children need seats, infants don't), filters
  (price, departure time window, train wagon layout — compartment/open seating — and gender compartment where the
  provider reports it), second verification search
  before alerting, stale-result marking.
- **Worker** (standalone TypeScript): one-shot (GitHub Actions), continuous (local), manual and cleanup modes;
  due-time scheduling, lease locks in PostgreSQL, bounded concurrency, per-provider rate limits, timeouts,
  retries with jitter, retry budget, circuit breaker, crash recovery, heartbeats.
- **Daily Telegram summary** (runs, checks, each request's status) so silence is never mistaken for a failure.
- **Telegram** via a durable outbox: idempotent enqueue (unique dedupe key), retries with backoff, flood-control
  handling, crash reconciliation, manual resend, test message.
- **Security**: better-auth (scrypt hashes, DB sessions, DB-backed login rate limit), one-time `/setup`
  bootstrap guarded by a secret, CSRF origin checks, secrets only in env, log redaction.

## Architecture (short)

```
apps/web            Next.js 16 dashboard + REST API (Vercel)
workers/monitor     Standalone worker CLI (GitHub Actions / local)
packages/contracts  Domain types, Zod schemas, city catalog, time/Jalali helpers, Persian labels
packages/config     Env validation + structured logger with secret redaction
packages/database   Prisma 7 client (pg driver adapter) + storage report
packages/providers  Provider adapters + registry (no core logic)
packages/monitoring Availability engine, scheduling, reliability, runner, request service, retention
packages/notifications  Telegram client, Persian HTML messages, outbox dispatcher
prisma/             schema.prisma + SQL migrations (incl. CHECK constraints)
```

The web app and the worker run **the same engine** (`@tm/monitoring.runCycle`). Details:
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Prerequisites

- Node.js ≥ 22.12 (developed on 24) and pnpm 11 (`corepack enable`)
- PostgreSQL 15+ — Docker is the easiest (`docker compose up -d postgres`)

## Local setup

```bash
pnpm install                      # also generates the Prisma client
cp .env.example .env              # then fill AUTH_SECRET and ADMIN_BOOTSTRAP_SECRET:
#   openssl rand -base64 48       → AUTH_SECRET
#   openssl rand -hex 16          → ADMIN_BOOTSTRAP_SECRET
docker compose up -d postgres     # Postgres 17 on localhost:5433 (+ a ticket_monitor_test database)
pnpm db:migrate                   # apply migrations
pnpm db:seed                      # providers + default settings (no fake data)
pnpm dev                          # http://localhost:3000 → /setup creates the first admin
```

Run the worker in another terminal:

```bash
pnpm worker:once                  # one cycle (what GitHub Actions runs)
pnpm worker:continuous            # keep checking every WORKER_LOOP_INTERVAL_MS
pnpm --filter @tm/worker check --request=<id> [--provider=mrbilit]   # one request now
pnpm --filter @tm/worker verify-providers --date=2026-12-08           # live check of every adapter
pnpm cron:setup                    # external 15-minute scheduler (docs/WORKER.md)
```

Everything in containers instead: `docker compose --profile app up --build` (web on :3000, continuous worker).

## Commands

| Command                   | What it does                                                         |
| ------------------------- | -------------------------------------------------------------------- |
| `pnpm dev`                | Next.js dev server                                                   |
| `pnpm build`              | Production build (all packages)                                      |
| `pnpm lint` / `typecheck` | ESLint / TypeScript strict                                           |
| `pnpm format:check`       | Prettier                                                             |
| `pnpm test`               | Unit tests (Vitest)                                                  |
| `pnpm test:integration`   | Engine tests against real PostgreSQL (`TEST_DATABASE_URL`)           |
| `pnpm test:e2e`           | Playwright, after `pnpm --filter @tm/web build`                      |
| `pnpm db:migrate`         | `prisma migrate deploy`                                              |
| `pnpm db:migrate:dev`     | create a new migration (development only)                            |
| `pnpm db:validate`        | schema validation + migration status + drift check                   |
| `pnpm db:seed`            | sync providers, default settings (`-- --demo` adds a sample request) |

## Environment

See [.env.example](.env.example) (every variable is documented there) and the per-platform tables in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Configuration is validated at startup; the app refuses to start with a
readable list of what is missing.

## Deployment (zero budget)

Vercel Hobby (web) + Neon Free (Postgres) + GitHub Actions (worker every ~15 min, best-effort) + Telegram Bot API.
Step by step: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Why 15 and not 5 minutes: checks every 5 minutes keep Neon
Free awake around the clock (~180 of its 100 CU-hours a month); see [docs/WORKER.md](docs/WORKER.md#free-tier-budget).

## Telegram

1. Talk to [@BotFather](https://t.me/BotFather) → `/newbot` → copy the token into `TELEGRAM_BOT_TOKEN`.
2. **Private chat:** send any message to your bot. **Group:** add the bot to the group (no admin rights needed to
   post). **Channel:** add the bot as an administrator.
3. Dashboard → **تنظیمات** → **یافتن گفتگوها** lists the chats the bot saw in the last ~24 h → **انتخاب**.
   (Or set `TELEGRAM_CHAT_ID` / type the id; group ids are negative, e.g. `-100…`.)
4. **ارسال پیام آزمایشی** to confirm. If a group is later upgraded to a supergroup, the new id is picked up
   automatically on the next send.

Alerts are Persian-only (Persian digits and Jalali dates, no Latin fragments that would scramble right-to-left
text), list up to four matching options, and carry a **🛒 خرید از …** button that opens the provider's search page.

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Providers](docs/PROVIDERS.md) ·
[Worker](docs/WORKER.md) · [Deployment](docs/DEPLOYMENT.md) · [Security](docs/SECURITY.md) · [API](docs/API.md) ·
[Testing](docs/TESTING.md) · [Operations](docs/OPERATIONS.md) · [Roadmap & checklist](docs/ROADMAP.md)

## Troubleshooting

| Symptom                                            | Fix                                                                                    |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| App exits with `Invalid environment configuration` | The message lists each bad variable; compare with `.env.example`.                      |
| `/login` redirects to `/setup`                     | No admin yet. Set `ADMIN_BOOTSTRAP_SECRET` and complete `/setup`.                      |
| "تلاش‌های زیاد" on login                           | Login rate limit (5 tries / 5 min). Wait.                                              |
| Port 5432 already in use                           | Compose maps Postgres to `5433` (override with `POSTGRES_PORT`).                       |
| Worker never runs on GitHub                        | Schedules run only on the default branch and are disabled after 60 days of inactivity. |
| Provider shows `BLOCKED`                           | It returned 403/CAPTCHA. The worker backs off for 6 h; see docs/OPERATIONS.md.         |
| Notifications stay "در صف"                         | Telegram token/chat id missing; they are delivered once configured.                    |
