# Worker

`workers/monitor` — a standalone TypeScript CLI that runs the shared engine. It does not need the Next.js app.

## Modes

| Command                                                                       | Mode         | Use                                                                                          |
| ----------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------- |
| `pnpm worker:once`                                                            | `once`       | One cycle, exit. GitHub Actions, cron, manual.                                               |
| `pnpm worker:continuous`                                                      | `continuous` | Loop: cycle, wait `WORKER_LOOP_INTERVAL_MS`, repeat. Local machine or future permanent host. |
| `pnpm --filter @tm/worker check --request=<id> [--provider=<slug>]`           | `manual`     | Check one request now (ignores `nextCheckAt`).                                               |
| `pnpm worker:cleanup`                                                         | `cleanup`    | Force retention cleanup.                                                                     |
| `pnpm --filter @tm/worker verify-providers [--date= --from= --to= --adults=]` | —            | Live end-to-end test of every adapter (no DB).                                               |

The dashboard's **بررسی اکنون** button runs the same `runCycle` for one request inside the API route (bounded to
45 s; at most once per minute per request).

On start the worker syncs the provider table from the code registry (writes only changed rows).

## Scheduling

Each `(request × provider × leg)` target has its own `nextCheckAt`. A cycle processes only due targets, oldest first,
up to `WORKER_MAX_TARGETS_PER_RUN`; the rest stay due for the next cycle (never dropped).

- success → `nextCheckAt = now + interval`
- transient failure → exponential backoff from the interval, capped at 1 h (± jitter), `nextRetryAt` recorded
- `BLOCKED` / unsupported route → 6 h
- provider circuit open → deferred to the end of the cooldown (10 min doubling to 2 h after 5 consecutive failures)
- request past `expiresAt` (end of the last travel day, Tehran) → `EXPIRED`

## Concurrency and safety

- `WORKER_MAX_CONCURRENCY` checks in parallel; per-provider minimum spacing between requests (1.5–2 s).
- Each target is claimed with a 5-minute **lease** (`lockedBy/lockedUntil`) by one atomic `UPDATE`; two workers can
  never check the same target at once (tested with 8 concurrent claimers and two overlapping cycles).
- Per-search timeout (provider `timeoutMs`, enforced even if an adapter ignores its abort signal), retries for
  transient errors, a run-wide retry budget, and a hard cycle deadline (`WORKER_TIMEOUT_MS`) after which no new
  target is claimed (status `TIMED_OUT`, remaining targets stay due).
- Heartbeat every 30 s on `worker_runs`. A run without heartbeat for 10 min is marked `ABANDONED` by the next run;
  its leases expire; stuck `SENDING` notifications are re-queued (see OPERATIONS.md).
- `SIGINT`/`SIGTERM`: stop claiming, abort in-flight searches, release leases, record `INTERRUPTED`.
  A second signal exits immediately.
- Exit code 1 only when the cycle itself failed (DB unreachable, every check failed); partial provider failures
  exit 0 with a GitHub `::warning::` annotation.

## GitHub Actions (`.github/workflows/monitor.yml`)

- `schedule: '3-59/15 * * * *'` (minutes 3, 18, 33, 48 — away from the top of the hour) + `workflow_dispatch`
  (optional `request_id` input for manual recovery).
- Scheduled runs only on the default branch (job-level guard; GitHub also only schedules the default branch).
- `concurrency: ticket-monitor-worker` with `cancel-in-progress: false`: an overlapping run waits; leases protect
  the data anyway.
- `timeout-minutes: 10` > `WORKER_TIMEOUT_MS` 8 min.
- Installs only `@tm/worker...` dependencies.
- The cron string is passed as `SCHEDULE_CRON`; the worker stores the scheduled slot, the actual start, the actual
  finish and the delay for every run. System Health shows delayed runs (> 10 min late) and gaps (> 20 min).

**Scheduling is best-effort, not guaranteed.** GitHub may start scheduled runs late, skip them under
load, and disables schedules after 60 days without repository activity. Overdue targets are processed on the next
successful run. If you need tighter timing, run `pnpm worker:continuous` on an always-on machine (same database).

### Free-tier budget

The schedule is **every 15 minutes**, not 5, because of Neon Free (checked 2026-11-26: 100 CU-hours per project per
month, minimum 0.25 CU, fixed 5-minute scale-to-zero; exceeding it suspends the database until next month):

| Schedule | Neon awake                               | CU-hours / month | Fits?                            |
| -------- | ---------------------------------------- | ---------------- | -------------------------------- |
| 5 min    | always (never idle 5 min)                | ≈ 180            | ❌ suspended around day 17       |
| 10 min   | ≈ 60 %                                   | ≈ 108            | ❌ borderline                    |
| 15 min   | ≈ 40 % (1 min run + 5 min idle-to-sleep) | ≈ 72             | ✅ (dashboard use adds a little) |

A request's own interval can still be 5 minutes; with the hosted worker it is effectively checked every ~15 minutes.
For real 5-minute checks run `pnpm worker:continuous` against a database without compute-hour limits (or a paid Neon
plan, ≈ US$20/month at 0.25 CU always on). Prisma Postgres Free (200k operations/month) was also evaluated: an idle
5-minute schedule alone uses ≈ 130k operations, leaving room for only a handful of checks.

GitHub Actions minutes are free because the repository is public (private repos: 2,000 min/month; a 15-minute
schedule ≈ 2,900 min).

## External scheduler (cron-job.org)

GitHub's own cron can start late, skip runs, or take a while to start after a workflow is (re)enabled. A free
[cron-job.org](https://cron-job.org) job calls GitHub's `workflow_dispatch` API on the same slots (minutes 3, 18, 33,
48 UTC) with `source=cron`; those runs are recorded as **scheduled** (slot, delay and gaps are tracked as usual).
GitHub's cron stays enabled as a backup — if both fire, the concurrency group queues the second run and leases make
it a no-op.

Setup (once):

1. **GitHub token** — <https://github.com/settings/personal-access-tokens/new>: _Fine-grained_, repository access
   **Only select repositories → ticket-founds**, permission **Actions: Read and write** (nothing else), expiry
   e.g. 1 year. Put it in the repo-root `.env` as `GH_DISPATCH_TOKEN=`.
2. **cron-job.org** — create a free account → _Settings_ → _API key_. Put it in `.env` as `CRONJOB_API_KEY=`.
3. `pnpm cron:setup` — verifies the token with one real dispatch, then creates (or updates) the job
   `ticket-monitor-worker`. Re-running is safe.

Trade-off: cron-job.org stores the GitHub token in the job's request headers. That is why the token is limited to one
repository and to starting workflows; revoke it on GitHub to cut access. cron-job.org e-mails you if the call fails 3
times in a row (e.g. the token expired).

## Daily summary

Once a day, after the hour set in **تنظیمات** (default 21:00 Tehran), the next worker run sends a short Telegram
report: worker runs and checks in the last 24 h, alerts sent, each active request's current status and last change,
and providers with consecutive failures. It exists so a quiet bot is never mistaken for a broken one. Exactly one per
Tehran day (dedupe key `daily-summary:<date>`); the dashboard's "check now" does not send it.

## Configuration

`WORKER_MODE`, `WORKER_MAX_CONCURRENCY` (default 4), `WORKER_TIMEOUT_MS` (8 min), `WORKER_LOOP_INTERVAL_MS` (60 s),
`WORKER_MAX_TARGETS_PER_RUN` (200), `MONITOR_MAX_RETRIES` (2), `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_CHAT_ID`, `LOG_LEVEL`. Logs are JSON lines; tokens, passwords and cookies are redacted.
