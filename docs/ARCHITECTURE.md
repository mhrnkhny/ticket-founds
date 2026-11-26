# Architecture

## Components

```
                ┌───────────────────────── Vercel (Hobby) ─────────────────────────┐
 Browser ─────► │ apps/web  Next.js 16 App Router                                 │
  (Persian RTL) │  • RSC pages (read via lib/queries.ts)                          │
                │  • /api/v1/* Route Handlers (auth + CSRF + Zod + envelope)      │
                │  • /api/auth/* better-auth                                      │
                │  • "Check now" → runCycle({ only: requestId }) (≤45 s, HTTP only)│
                └───────────────┬──────────────────────────────────────────────────┘
                                │ pooled connection (DATABASE_URL)
                         ┌──────▼──────┐
                         │ PostgreSQL  │  Neon Free (prod) / Docker (local)
                         └──────▲──────┘
                                │
   GitHub Actions (cron ~15 min) │            Telegram Bot API
   workers/monitor --mode=once ─┴──► runCycle ──► outbox dispatcher ──► sendMessage
   (or --mode=continuous on any machine)
```

| Package                  | Responsibility                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/contracts`     | Domain vocabulary (`TicketProvider`, `TicketOption`, statuses), typed errors, Zod schemas, cities, Tehran/Jalali time, Persian labels. Browser-safe.   |
| `packages/config`        | Env schemas for web/worker, `parseEnv` (lists problems without echoing values), JSON logger with redaction.                                            |
| `packages/database`      | Generated Prisma 7 client with the `pg` driver adapter, `createDb`, storage report.                                                                    |
| `packages/providers`     | One adapter per provider, shared HTTP/error classification, location code tables, registry.                                                            |
| `packages/monitoring`    | Availability engine, fingerprints, scheduling math, retries/timeouts/circuit breaker, `runCycle`, request service, settings, retention, provider sync. |
| `packages/notifications` | Telegram client, HTML-safe Persian messages, outbox dispatch/reconcile/requeue.                                                                        |
| `workers/monitor`        | CLI wiring: env, logger, signals, modes, seed, `verify-providers`.                                                                                     |
| `apps/web`               | Dashboard, API, auth, `/setup` bootstrap.                                                                                                              |

**Deviation from the suggested layout (justified):** the separate `validation` and `shared` packages were folded into
`contracts` because the Zod schemas _are_ the types (`z.infer`), and splitting them created two sources of truth.
The worker's suggested `core/processors/providers/...` folders are not created: all of that logic lives in
packages shared with the web app (no duplication); the worker is ~150 lines of wiring.
Internal packages export TypeScript source (no build step); Next.js transpiles them and the worker runs with `tsx`.

## Data flow of one check

1. `selectTargets` — due `(request × provider × leg)` rows, oldest `nextCheckAt` first, bounded by
   `WORKER_MAX_TARGETS_PER_RUN`. Requests must be `ACTIVE` and not expired; providers enabled.
2. `claimTarget` — atomic `UPDATE … WHERE lockedUntil IS NULL OR lockedUntil < now` (5-minute lease).
3. Circuit breaker — if the provider's circuit is open, record a `SKIPPED` execution and defer `nextCheckAt` to the
   end of the cooldown (deferred, never dropped).
4. `SearchExecution` row inserted with idempotency key `"<runId>:<targetId>"`.
5. Adapter search through the per-provider rate limiter, hard timeout (`withTimeout`, races the abort signal) and
   `withRetry` (transient errors only, exponential backoff + jitter, honours `Retry-After`, shared retry budget).
6. `evaluateAvailability` → status + reason + matched options (pure function).
7. If the result would produce a **new** alert, search once more a few seconds later and use that result
   (second verification).
8. One transaction: snapshot (only if the state fingerprint changed), execution result, target state
   (next check, failures, episode), outbox row (`createMany skipDuplicates` on the unique dedupe key),
   request aggregate status.
9. Provider health: daily counters, consecutive failures, circuit open/close. Request-scoped errors
   (unsupported route) don't count against the provider.
10. After all targets: outbox dispatch (≈1 msg/s), then daily retention cleanup.

## Key decisions

- **Leases instead of session advisory locks.** Neon's pooler (PgBouncer, transaction mode) does not keep session
  state, so `pg_advisory_lock` held across a 30-second HTTP call is unreliable. A lease column claimed by a single
  atomic `UPDATE` works through any pooler, expires on its own after a crash, and is visible in the data. A
  _transaction-scoped_ advisory lock is used where the critical section is one transaction (`/setup`).
- **Snapshots are a change log.** Unchanged results only update the target row; history rows are written when the
  fingerprint changes. Executions are kept separately (operational log, 7 days).
- **Episodes for alerts.** `availableSince` starts when something becomes notifiable and ends only on evidence the
  seats are gone (sold out, insufficient, not opened, no matching options) — not on errors or empty pages. The dedupe
  key is `hash(target, episodeStart, notificationFingerprint)`, so: unchanged → no alert; meaningful change → alert;
  available again after selling out → alert.
- **Outbox with at-least-once delivery.** See [OPERATIONS.md](OPERATIONS.md#notification-recovery).
- **UTC everywhere internally**; departure dates are Tehran calendar dates (`@db.Date`), displayed in Jalali.

## Moving to a permanent worker / Redis later

`runCycle` takes its dependencies (`db`, `registry`, `telegram`, `log`, clock) as arguments and already supports
continuous mode. A permanent worker is `pnpm worker:continuous` on any host. To add a queue, replace
`selectTargets`/`mapWithConcurrency` with BullMQ producers/consumers that call the same `processTarget` logic; the
lease columns remain the cross-process guard. No business logic depends on GitHub Actions.
