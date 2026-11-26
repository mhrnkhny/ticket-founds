# HTTP API (v1)

Base: `/api/v1`. All endpoints except `GET /health` require the administrator session cookie (from
`/api/auth/sign-in/email`). Mutations must send `Origin: <NEXT_PUBLIC_APP_URL>` (browsers do this automatically).

## Envelope

```jsonc
{ "ok": true, "data": …, "meta": { "page": 1, "pageSize": 20, "total": 42, "pageCount": 3 } }   // success
{ "ok": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [ { "path": ["destination"], "message": "…" } ] } }
```

| Status | `code`                                                                                         | When                                     |
| ------ | ---------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 400    | `BAD_JSON`                                                                                     | body is not JSON                         |
| 401    | `UNAUTHORIZED`                                                                                 | no / invalid session                     |
| 403    | `CSRF`                                                                                         | cross-origin mutation                    |
| 404    | `NOT_FOUND`                                                                                    | unknown id (or not yours)                |
| 409    | `EXPIRED`, `PROVIDER_UNUSABLE`, `NOT_RETRYABLE`, `TELEGRAM_NOT_CONFIGURED`, `TELEGRAM_NO_CHAT` | state conflict                           |
| 422    | `VALIDATION_ERROR`                                                                             | Zod / business rule violations           |
| 429    | `TOO_SOON`                                                                                     | manual check < 60 s, test message < 10 s |
| 502    | `TELEGRAM_FAILED`                                                                              | Telegram rejected the test message       |
| 500    | `INTERNAL_ERROR`                                                                               | logged server-side                       |

## Endpoints

| Method & path                                                   | Description                                                                                                                                                 |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                                   | Public liveness: `{ status, database, time }`, 503 if the DB is down.                                                                                       |
| `GET /monitoring-requests?page&pageSize&q&transportType&status` | Paginated list (pageSize ≤ 100).                                                                                                                            |
| `POST /monitoring-requests`                                     | Create. Body below. 201.                                                                                                                                    |
| `GET /monitoring-requests/:id`                                  | Request + targets + last 50 executions + last 50 snapshots + 20 notifications.                                                                              |
| `PATCH /monitoring-requests/:id`                                | Partial update; merged with the stored definition and re-validated as a whole. Changing route/date/passengers/filters resets the stored availability state. |
| `DELETE /monitoring-requests/:id`                               | Delete (cascades history).                                                                                                                                  |
| `POST /monitoring-requests/:id/pause` / `resume`                | Pause / resume (resume makes all targets due now).                                                                                                          |
| `POST /monitoring-requests/:id/check`                           | Run a check now (same engine as the worker, ≤ 45 s). Returns the run summary.                                                                               |
| `GET /providers`                                                | Providers with 7-day success rate, avg duration, timeouts, blocked, target count.                                                                           |
| `PATCH /providers/:id` `{ "enabled": bool }`                    | Enable/disable. Blocked/unsupported adapters cannot be enabled (409).                                                                                       |
| `GET /providers/:id/health`                                     | Live reachability probe + verification notes + stored health + 14 daily rows.                                                                               |
| `GET /availability?page&pageSize&requestId&providerSlug&status` | Snapshot history.                                                                                                                                           |
| `GET /notifications?page&pageSize&requestId&status`             | Notification history.                                                                                                                                       |
| `POST /notifications/:id/retry`                                 | Re-queue a FAILED notification and try to send it now.                                                                                                      |
| `GET /system/health`                                            | DB latency, recent worker runs, delays/gaps, provider states, outbox counts, storage report, settings.                                                      |
| `GET /telegram/chats`                                           | Chats the bot saw in the last ~24 h (`getUpdates`): `[{ id, title, type }]` — used to pick a group.                                                         |
| `POST /telegram/test`                                           | `getMe` + test message; recorded in history.                                                                                                                |
| `GET /settings` / `PUT /settings`                               | App settings (defaults, retention, worker-health alerts).                                                                                                   |
| `PUT /settings/telegram` `{ "chatId": "…" }`                    | Store the chat id (the token stays in env).                                                                                                                 |

### Create body

```jsonc
{
  "title": "اختیاری",
  "transportType": "TRAIN", // TRAIN | FLIGHT | BUS
  "origin": "tehran",
  "destination": "mashhad", // ids from packages/contracts/src/cities.ts
  "departureDate": "2026-12-08", // Tehran calendar date, today … +365 days
  "returnDate": null, // optional: monitors the return leg too
  "passengers": { "adults": 6, "children": 0, "infants": 0 }, // adults ≥ 1, seated ≤ 9, infants ≤ adults
  "providerSlugs": ["mrbilit", "ghasedak24"],
  "checkIntervalMinutes": 5, // 5,10,15,30,60,120,360,720,1440
  "filters": {
    "priceMin": 0,
    "priceMax": 30000000, // IRR
    "departureTimeFrom": "06:00",
    "departureTimeTo": "12:00",
    "trainCompartment": "ANY",
    "trainWagon": "COMPARTMENT", // ANY | COMPARTMENT | SALON — train only; unknown layout never matches
  }, // FAMILY | MEN | WOMEN only if every provider reports it
  "notifications": { "notifyPartial": true, "partialMinSeats": 4, "notifyProviderErrors": false },
}
```

An OpenAPI document is not generated; this file is the reference (the Zod schemas in
`packages/contracts/src/schemas.ts` are the source of truth).
