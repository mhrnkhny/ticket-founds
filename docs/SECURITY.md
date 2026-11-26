# Security

## Authentication

- **better-auth** (maintained, Next.js 16 compatible) with e-mail + password. Passwords are hashed with scrypt.
  Sessions are stored in PostgreSQL (7-day expiry, refreshed daily) and carried in HttpOnly cookies
  (`Secure` automatically when `NEXT_PUBLIC_APP_URL` is `https://`, `SameSite=Lax`).
- **Public sign-up is disabled.** The first administrator is created at `/setup`, which works only while the
  `users` table is empty, requires `ADMIN_BOOTSTRAP_SECRET` (constant-time comparison, 1 s delay on a wrong
  secret), optionally only for `ADMIN_EMAIL`, and runs under a transaction-scoped advisory lock so two concurrent
  attempts cannot create two admins. There is no default or hard-coded password. Remove the secret afterwards.
- **Login rate limit:** 5 attempts per 5 minutes per IP for `/sign-in/email` (100/min elsewhere), stored in the
  database so it holds across serverless instances. Verified by an E2E test.

## Authorization

- `proxy.ts` (Next 16 middleware) is only an optimistic cookie check. Every page calls `requireUser()` and every
  API route goes through `route()`, which validates the session against the database.
- All request queries are scoped by `userId` (`findFirst({ where: { id, userId } })`), so the model is ready for
  multiple users. Providers and settings are system-wide (single administrator today).

## CSRF

Mutating API requests (`POST/PUT/PATCH/DELETE`) must carry an `Origin` equal to `NEXT_PUBLIC_APP_URL`
(rejected with 403 otherwise; E2E-tested). better-auth checks origins for its own endpoints; Server Actions
(`/setup`) have Next.js's built-in origin check. SameSite=Lax cookies are a second layer.

## Input validation

Every API body and query is parsed with the shared Zod schemas; the same schemas run in the form. Cross-field
rules (route, dates, passengers) and provider capability rules are enforced server-side; the database adds CHECK
constraints as a last line. All external provider data is validated with Zod before use.

## Secrets

- Only in environment variables / GitHub Secrets / Vercel env. `.env` is git-ignored; `.env.example` has no values.
- The Telegram bot token is never stored in the database or sent to the browser (the UI only shows whether it is
  configured). Errors from the Telegram client never include the request URL (which contains the token).
- The logger redacts keys matching token/secret/password/authorization/cookie/api-key and anything shaped like a
  bot token. `parseEnv` reports which variable is wrong without echoing its value.
- `NEXT_PUBLIC_APP_URL` is the only `NEXT_PUBLIC_*` variable and contains no secret.

## Headers

`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy`, `Strict-Transport-Security`; `X-Powered-By` removed; pages are `noindex`.

## Providers (ethics and safety)

We call only endpoints the providers' own websites call without login. We never bypass authentication, CAPTCHA,
WAF challenges or access controls: such responses are classified `BLOCKED`, not retried aggressively (6-hour
back-off) and shown in the dashboard. Request rates are low (one search per target per interval, ≥ 1.5 s spacing
per provider). Raja and Flytoday are not integrated for these reasons (see PROVIDERS.md).

## Known limitations

- No CSP header yet (Next.js inline scripts need nonce plumbing); everything else is same-origin.
- No 2FA; single administrator.
- The worker's database credentials in GitHub Secrets have full access to the database; use a dedicated Neon role
  if you need tighter separation.
