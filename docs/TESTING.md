# Testing

| Layer       | Command                                     | Where                                    | Needs                                                                                                                   |
| ----------- | ------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Unit        | `pnpm test`                                 | `packages/*/src/**/*.test.ts`            | nothing                                                                                                                 |
| Integration | `pnpm test:integration`                     | `packages/monitoring/test/*.int.test.ts` | PostgreSQL at `TEST_DATABASE_URL` (migrated automatically)                                                              |
| E2E         | `pnpm test:e2e`                             | `apps/web/e2e/`                          | `pnpm --filter @tm/web build`, `TEST_DATABASE_URL`, Chromium (`pnpm --filter @tm/web exec playwright install chromium`) |
| Live        | `pnpm --filter @tm/worker verify-providers` | real provider websites                   | internet; run sparingly                                                                                                 |

`TEST_DATABASE_URL` must point to a separate database (the Docker init script creates `ticket_monitor_test`);
the suites refuse to run against `DATABASE_URL` and they wipe the test database.

## What is covered (last run: 89 unit, 31 integration, 11 E2E — all passing)

**Unit**

- Passenger matching (6 seats full, 1–5 partial, 0 sold out only when explicit, unknown stays unknown, capped counts,
  infants without seats), status aggregation, empty ≠ sold out, filtered-away ≠ sold out, errors → provider statuses.
- Filters (price only on known prices, Tehran time window, compartment only when reported).
- State vs notification fingerprints (fluctuation above the group size doesn't re-alert; thresholds and new options do).
- Staleness, backoff/jitter, retry policy (no retry for BLOCKED/INVALID/route errors, retry budget, Retry-After),
  timeouts (including adapters that ignore their signal), circuit cooldowns, cron slot calculation, rate limiter,
  bounded concurrency.
- Every adapter's parser against sanitized **real** responses (seats, Rial/Toman, Tehran times, sold-out and
  not-opened signals, Alibaba per-order cap, MrBilit capacity cap), HTTP error classification, unsupported routes
  make no network call, blocked providers never search.
- Validation rules, Tehran/Jalali time helpers, env parsing (no value echo, `KEY=` = unset), log redaction,
  Telegram client (429/403 classification, no token in errors), HTML escaping, message length, "test data" label.

**Integration (real PostgreSQL)**

- Alert once + verification + no repeat on unchanged state; re-alert after sell-out; partial policy and threshold;
  verification that no longer confirms → no alert; unknown/empty → UNKNOWN; NOT_OPENED; round trip legs.
- Provider failure isolation; BLOCKED not retried + 6 h back-off; TIMEOUT; INVALID_RESPONSE; circuit breaker opens
  and defers; provider-error alert after 3 failures (once).
- Due selection oldest-first with bounded batch; lease claim with 8 concurrent claimers; two overlapping cycles
  check each target exactly once; stale run/lease/outbox recovery; worker-gap alert and scheduled-slot/delay;
  expiry; manual check of a not-yet-due target.
- Wagon filter (only compartments ignores open-seat wagons; rejected for providers that don't report it); buy
  button sent with the alert.
- Outbox: delivered / retried / permanently failed; group upgraded to supergroup → new id saved and resent; Telegram not configured; crash mid-send → resent once marked as
  a possible duplicate; concurrent dispatchers never double-send; duplicate enqueue is a no-op.
- Retention removes old rows but keeps current target state; runs at most once a day.

**E2E (Playwright, production build, test DB, fixture provider, mock Telegram API)**

- Unauthenticated redirect; `/setup` rejects a wrong secret, creates the admin, then closes; wrong password; login;
  RTL.
- Telegram: save chat id, send test message (Persian digits only), mock receives it; find a group via `getUpdates`,
  pick it, the test message goes to the group.
- Train request with 6 passengers → manual check → PARTIAL + "داده آزمایشی" badge → search history → edit to 4
  passengers → check → AVAILABLE → alert delivered (labelled test data) → notification shown as sent → pause/resume.
- Flight and bus requests; list filtering; delete.
- API validation (422 with field paths) and CSRF rejection (403).
- All dashboard pages render; Raja shown as blocked.
- Logout; login rate limit.

## Not automated

- Real Telegram delivery is verified manually (the live worker run on 2026-11-26 delivered real alerts); CI uses a mock.
- Provider behaviour from GitHub runners: run the manual **Verify providers** workflow (all 8 passed on 2026-11-26).
