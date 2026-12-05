# Operations

## Daily health check (dashboard → سلامت سیستم)

- **Daily summary** missing in Telegram = no worker run after the summary hour; check the items below.
- **Last worker run** older than ~35 min → GitHub skipped/delayed runs or the schedule is disabled.
  Run **Actions → Monitor → Run workflow**; if schedules were disabled (60 days of inactivity), re-enable them.
- **Delayed runs** (> 10 min after their cron slot) and **gaps** (> 20 min between scheduled runs) are normal on
  GitHub occasionally; frequent gaps mean you need a permanent worker (`pnpm worker:continuous`).
- **Overdue checks** (> 30 min behind) are processed oldest-first on the next run; nothing is dropped.
- **Outbox**: pending/failed counts; failed messages can be resent from **اعلان‌ها**.
- **Storage** against Neon's ~0.5 GB.

## Provider failures

| Dashboard shows                       | Meaning / action                                                                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROVIDER_UNAVAILABLE`                | Timeout / network / 5xx / 429. Retried with backoff. Not "sold out".                                                                                  |
| `PROVIDER_ERROR`                      | Response changed shape (`INVALID_RESPONSE`) or access denied (`BLOCKED`).                                                                             |
| Provider status `ناپایدار` (DEGRADED) | ≥ 5 consecutive failures → circuit open (10 min, doubling to 2 h). Closes on the next success.                                                        |
| Provider status `مسدود` (BLOCKED)     | 403 / CAPTCHA. Checks back off 6 h. Do not try to bypass. If it persists from GitHub's IPs, disable the provider (Providers page) and rely on others. |
| `INVALID_RESPONSE`                    | The provider changed its API. Capture a response, update the adapter's Zod schema/parser and its fixture test, run `verify-providers`.                |

`pnpm --filter @tm/worker verify-providers --date=YYYY-MM-DD` is the quickest end-to-end check of every adapter.

## Notification recovery

Delivery is **at-least-once** — exactly-once is impossible because Telegram and the database cannot commit
atomically. The outbox makes the window small and visible:

1. The alert row is inserted in the same transaction as the observation (unique `dedupeKey` ⇒ enqueue is idempotent).
2. The dispatcher claims rows with `FOR UPDATE SKIP LOCKED` (→ `SENDING`, 2-min lease), sends, then marks `SENT`
   with the Telegram message id.
3. If the process dies after Telegram accepted the message but before the update, the row stays `SENDING`. The
   next run re-queues it with `possibleDuplicate = true`; the resend is prefixed "(ممکن است این پیام تکراری باشد)".
   We prefer a rare labelled duplicate over a missed ticket alert.
4. Transient errors retry with backoff (30 s doubling, max 1 h; Telegram `retry_after` honoured) up to 8 attempts;
   400/401/403/404 fail permanently (wrong chat id, bot blocked). Fix the cause, then **ارسال مجدد**.
5. Without a token/chat id, alerts stay queued and go out once configured.

## Worker crash / kill

Nothing to do manually: the next run marks runs without heartbeat for 10 min as `ABANDONED`, abandoned executions as
`ABANDONED`, leases expire after 5 min, and stuck notifications are re-queued. To force a check:
`workflow_dispatch` with a `request_id`, or **بررسی اکنون** in the dashboard.

## Data retention and maintenance

Cleanup runs once a day inside a normal worker cycle (or `pnpm worker:cleanup`). Defaults: snapshots 30 days,
executions & worker runs 7 days, sent/failed notifications 30 days, provider daily health 90 days, expired sessions.
Adjust in **تنظیمات**. Snapshot rows are written only on change, so steady states cost no storage.

## Schema changes

`pnpm db:migrate:dev --name <change>` locally → commit the migration → deploy (Vercel's build runs
`prisma migrate deploy`). CI fails on drift between migrations and `schema.prisma`.

## Forgotten administrator password

Passwords are stored only as scrypt hashes, so they cannot be recovered — set a new one:

1. Put `ADMIN_NEW_PASSWORD=<new password, 12–128 chars>` in the repo-root `.env`.
2. `RESET_DATABASE_URL="$(neonctl connection-string --project-id <neon project id>)" pnpm admin:reset-password`
   (omit `RESET_DATABASE_URL` to target `DATABASE_URL`; pass the e-mail as an argument if there are several users).
3. Remove `ADMIN_NEW_PASSWORD` from `.env`.

The script signs the user out everywhere and clears the login rate limit. It verifies the new hash before exiting.

## Rotating secrets

- `AUTH_SECRET`: rotate in Vercel and redeploy (all sessions end).
- Telegram token: `/revoke` in BotFather, update Vercel + GitHub secrets.
- Database password: reset in Neon, update `DATABASE_URL`/`DIRECT_DATABASE_URL` in Vercel and `DATABASE_URL` in GitHub.
