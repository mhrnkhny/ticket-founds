# Roadmap and implementation checklist

Legend: ✅ implemented and verified · 🟡 implemented, not externally verified · ⛔ blocked by an external requirement · ⬜ not implemented

## Checklist

### Foundation

- ✅ pnpm + Turborepo monorepo, strict TypeScript, ESLint (flat), Prettier
- ✅ Next.js 16 App Router, Tailwind v4, shadcn/ui, Persian RTL (Vazirmatn)
- ✅ Prisma 7 + PostgreSQL, migrations with CHECK constraints, drift check
- ✅ Docker Compose: Postgres (+ test DB) and `--profile app` web + worker containers (built and run)
- ✅ CI workflow — green on GitHub (first run, all steps)

### Application

- ✅ Admin auth (better-auth), `/setup` bootstrap, login rate limit, CSRF, protected pages/APIs
- ✅ Monitoring request CRUD, pause/resume, manual check, round trips, filters, notification policy
- ✅ Dashboard: overview, requests, new/edit, details, providers, availability, notifications, health, settings
- ✅ API v1 with envelope, validation, pagination, filtering

### Monitoring

- ✅ Availability engine (7 statuses, passenger matching, filters, staleness, verification before alert)
- ✅ Worker: once / continuous / manual / cleanup; leases, retries, timeouts, circuit breaker, recovery, heartbeats
- ✅ Retention cleanup, storage report
- ✅ GitHub Actions worker runs against Neon (manual run verified); schedule every 15 min (best-effort)

### Providers

- ✅ Alibaba (train, flight, bus), MrBilit (train, flight, bus), Ghasedak24 (train), Safar724 (bus) — live-verified
- ⛔ Raja (403 + CAPTCHA), ⛔ Flytoday (robots.txt disallows its API)
- ✅ Works from GitHub Actions runners (Verify providers workflow); 🟡 Vercel IPs untested

### Telegram

- ✅ Client, Persian HTML messages, outbox, dedupe, retries, reconciliation, resend, test message (mock + real delivery)

### Deployment

- ✅ Deployed: Vercel production (https://ticket-monitor-black.vercel.app), Neon database, GitHub secrets; Monitor workflow enabled and verified

## Next improvements

1. Deploy and watch the first day of GitHub runs; confirm providers accept GitHub/Vercel IPs.
2. A permanent worker (any always-on machine or a free VM) for 5-minute timing (needs a paid Neon plan or a database without compute-hour limits); GitHub stays as backup.
3. More providers (e.g. payaneh.ir for buses; official airline/agency APIs if credentials become available).
4. Content-Security-Policy with nonces.
5. Optional Redis/BullMQ queue (see ARCHITECTURE.md → "Moving to a permanent worker").
6. Multi-user: sign-up/invitations, per-user Telegram chat ids (`userId` scoping already in place).
7. OpenAPI generation from the Zod schemas.
8. Per-option alert preferences (e.g. only specific trains) and quiet hours.
