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

- `schedule: '3-59/5 * * * *'` (minutes 3, 8, 13, … — away from the top of the hour) + `workflow_dispatch`
  (optional `request_id` input for manual recovery).
- Scheduled runs only on the default branch (job-level guard; GitHub also only schedules the default branch).
- `concurrency: ticket-monitor-worker` with `cancel-in-progress: false`: an overlapping run waits; leases protect
  the data anyway.
- `timeout-minutes: 10` > `WORKER_TIMEOUT_MS` 8 min.
- Installs only `@tm/worker...` dependencies.
- The cron string is passed as `SCHEDULE_CRON`; the worker stores the scheduled slot, the actual start, the actual
  finish and the delay for every run. System Health shows delayed runs (> 10 min late) and gaps (> 20 min).

**Five-minute scheduling is best-effort, not guaranteed.** GitHub may start scheduled runs late, skip them under
load, and disables schedules after 60 days without repository activity. Overdue targets are processed on the next
successful run. If you need tighter timing, run `pnpm worker:continuous` on an always-on machine (same database).

### Cost note

On a **private** repository each run is billed as at least one minute: 288 runs/day ≈ 8,600 min/month, above the
2,000 free minutes. Options: make the repository public (standard runners are free for public repos), lengthen the
cron (e.g. every 15 min ≈ 2,900 min — still above; every 30 min ≈ 1,450 min fits), or use the continuous worker.

## Configuration

`WORKER_MODE`, `WORKER_MAX_CONCURRENCY` (default 4), `WORKER_TIMEOUT_MS` (8 min), `WORKER_LOOP_INTERVAL_MS` (60 s),
`WORKER_MAX_TARGETS_PER_RUN` (200), `MONITOR_MAX_RETRIES` (2), `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_CHAT_ID`, `LOG_LEVEL`. Logs are JSON lines; tokens, passwords and cookies are redacted.
