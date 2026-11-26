# Database

PostgreSQL (Neon Free in production, Postgres 17 in Docker locally). Schema: [`prisma/schema.prisma`](../prisma/schema.prisma).
Migrations: [`prisma/migrations`](../prisma/migrations) — applied with `prisma migrate deploy` (never `db push`).

## Connections

| Variable              | Used by                              | Neon value                   |
| --------------------- | ------------------------------------ | ---------------------------- |
| `DATABASE_URL`        | web, worker (runtime)                | **pooled** URL (`…-pooler…`) |
| `DIRECT_DATABASE_URL` | `prisma migrate` (Vercel build, CLI) | **direct** URL               |

Prisma 7 uses the `pg` driver adapter; pool sizes are small (web 3, worker concurrency + 2) because Neon's pooler
multiplexes. `prisma.config.ts` reads `DIRECT_DATABASE_URL` (falls back to `DATABASE_URL` locally).

## Tables

| Table                                                           | Purpose                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`, `sessions`, `accounts`, `verifications`, `rate_limits` | better-auth. `users.role` prepared for multi-user.                                                                                                                                                                                                              |
| `monitoring_requests`                                           | What to watch: transport, route, dates (Tehran calendar), passengers, `filters` (JSONB), interval, status, notification policy, `expiresAt`, denormalised `latestStatus`. Owned by `userId` (tenant boundary for a future SaaS).                                |
| `providers`                                                     | Registry mirror + live health: enabled, verified/live `healthStatus`, failures, circuit breaker.                                                                                                                                                                |
| `monitoring_providers`                                          | The scheduled unit (request × provider × leg): `nextCheckAt`, `nextRetryAt`, `lastCheckedAt`, `lastSuccessfulCheckAt`, `consecutiveFailures`, lease (`lockedBy`, `lockedUntil`), latest state + fingerprint, episode start, provider-specific `config` (JSONB). |
| `search_executions`                                             | Every attempt: idempotent `executionId`, run, timings, status, result count, error code/message, verified flag, data source.                                                                                                                                    |
| `availability_snapshots`                                        | Normalised observations, written **only on change**: status, reason, best seats vs requested, lowest price (IRR), departure, booking URL, matched options (≤ 20), `source` (LIVE/FIXTURE), `executionId` reference. No raw provider bodies are stored.          |
| `notifications`                                                 | Telegram outbox: unique `dedupeKey`, type, rendered message, delivery status, attempts, `nextAttemptAt`, lease, `possibleDuplicate`, Telegram message id.                                                                                                       |
| `worker_runs`                                                   | Each cycle: trigger, GitHub run id, scheduled slot, start, heartbeat, finish, delay, counters, status.                                                                                                                                                          |
| `provider_health`                                               | Daily per-provider counters (success, failure, timeout, blocked, total duration).                                                                                                                                                                               |
| `app_settings`                                                  | Key/value: `app` (defaults, retention), `telegram` (chat id), `cleanup` (last run).                                                                                                                                                                             |

## Integrity

- Foreign keys with cascades from requests to their targets/executions/snapshots/notifications.
- Unique: `(requestId, providerId, leg)`, `executionId`, `notifications.dedupeKey`, `(providerId, day)`, `providers.slug`.
- CHECK constraints (raw SQL in the init migration): passenger rules (adults ≥ 1, infants ≤ adults, seated ≤ 9),
  origin ≠ destination, interval 5–1440, return ≥ departure, `filters` is an object, lease columns set together,
  non-negative counts/durations/prices, `SENT ⇒ sentAt`, finished runs have `finishedAt`.
- Indexes cover the hot paths: due selection (`nextCheckAt`), outbox (`deliveryStatus, nextAttemptAt`), history
  lists (`requestId/targetId, observedAt DESC`), retention (`observedAt`, `startedAt`, `createdAt`).

## Retention (automatic, daily, bounded)

| Data                           | Default   | Setting                     |
| ------------------------------ | --------- | --------------------------- |
| Availability snapshots         | 30 days   | `availabilityRetentionDays` |
| Search executions, worker runs | 7 days    | `executionRetentionDays`    |
| Sent/failed notifications      | 30 days   | `notificationRetentionDays` |
| Provider daily health          | 90 days   | fixed                       |
| Expired sessions               | on expiry | —                           |

The current state of every target lives on `monitoring_providers`, so pruning history never loses it.

## Seed data

`pnpm db:seed` upserts providers from the code registry and default settings (safe in production).
`pnpm db:seed -- --demo` additionally creates one real Tehran→Mashhad train request for the first admin.
No availability data is ever seeded.

## Backups

Neon Free keeps a short point-in-time restore window (check the current plan limits in the Neon console).
For a portable backup: `pg_dump "$DIRECT_DATABASE_URL" -Fc -f ticket-monitor.dump`; restore with `pg_restore`.
