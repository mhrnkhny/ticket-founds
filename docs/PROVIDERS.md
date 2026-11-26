# Providers

## Adapter contract

`TicketProvider` (`packages/contracts/src/domain.ts`):

```ts
interface TicketProvider {
  slug;
  name;
  website;
  integrationType;
  verification: {
    status: 'OPERATIONAL' | 'DEGRADED' | 'UNTESTED' | 'UNSUPPORTED' | 'BLOCKED';
    verifiedAt;
    notes;
  };
  capabilities: {
    transportTypes;
    reportsSeatCount;
    reportsPrice;
    reportsTrainCompartment;
    reportsSalesNotOpened;
    minRequestIntervalMs;
    timeoutMs;
    supportedCities;
  };
  healthCheck(ctx): Promise<ProviderHealthResult>;
  search(request: NormalizedSearchRequest, ctx: ProviderContext): Promise<ProviderSearchResult>;
}
```

An adapter maps the request to the provider (codes, dates, passengers), calls the provider, validates the response
with Zod (`parseWith` → `INVALID_RESPONSE` on shape change, never "no tickets"), and returns normalised
`TicketOption`s. It reports facts only: `availableSeats: null` when unknown, `soldOut: true` only when the provider
says so, `outcome: 'NOT_OPENED'` only on an explicit signal. Matching against the passenger count is done centrally
by the availability engine.

`fetchJson` classifies failures: 401/403, CAPTCHA hints, `x-captcha-required` and HTML-instead-of-JSON → `BLOCKED`
(never retried aggressively, 6-hour back-off, never bypassed); 429 → `RATE_LIMITED` (honours `Retry-After`);
5xx → `HTTP_5XX`; network → `NETWORK`; timeouts → `TIMEOUT`.

**Adding a provider:** create `packages/providers/src/adapters/<name>.ts`, add its code table, register it in
`createRegistry`, add parser tests with sanitized real fixtures, run `verify-providers`. The engine needs no change.

## Status (investigated and verified 2026-11-26)

Live verification = `pnpm --filter @tm/worker verify-providers --date=2026-12-08` (Tehran → Mashhad, 6 adults) plus
a full worker cycle through the database. All requests were made without login, cookies or CAPTCHA, from a
non-Iranian IP, and again **from GitHub Actions runners** (workflow _Verify providers_, 2026-11-26: all 8 combinations
returned results). Vercel's IP ranges are not verified yet (only used by the manual "check now").

| Provider   | Transport | Endpoint(s)                                                                                           | Verdict        |
| ---------- | --------- | ----------------------------------------------------------------------------------------------------- | -------------- |
| Alibaba    | Train     | `POST ws.alibaba.ir/api/v2/train/available` → `GET …/available/{requestId}`                           | ✅ 17 options  |
| Alibaba    | Flight    | `POST ws.alibaba.ir/api/v1/flights/domestic/available` → poll `GET …/{requestId}` until `isCompleted` | ✅ 38 options  |
| Alibaba    | Bus       | `GET ws.alibaba.ir/api/v2/bus/available?orginCityCode=…`                                              | ✅ 37 options  |
| MrBilit    | Train     | `GET train.mrbilit.com/api/GetAvailable/v2`                                                           | ✅ 17 options  |
| MrBilit    | Flight    | `POST flight.mrbilit.com/api/Flights`                                                                 | ✅ 23 options  |
| MrBilit    | Bus       | `POST bus.mrbilit.ir/api/GetBusServices`                                                              | ✅ 37 options  |
| Ghasedak24 | Train     | `POST ghasedak24.com/train/search_ajax` (form)                                                        | ✅ 17 options  |
| Safar724   | Bus       | `GET service.safar724.com/cs/api/bus/route`                                                           | ✅ 34 options  |
| Raja       | Train     | `hostservice.raja.ir/Api/ServiceProvider/*`                                                           | ⛔ BLOCKED     |
| Flytoday   | all       | `www.flytoday.ir/api/gateway/*`                                                                       | ⛔ UNSUPPORTED |

### Alibaba (`alibaba`) — website API

- Codes: train uses Alibaba domain codes (`THR`, `MHD`, …), flights IATA, buses national 8-digit city codes.
- Dates: Gregorian `YYYY-MM-DD`; booking links use Jalali `departing=1405-09-17`.
- Prices in **Rial**. Times are Tehran wall-clock without offset (converted with `+03:30`).
- Train: `seat` (0 = sold out) **and** `maxPassengerCount` — Alibaba refuses orders larger than that. A 6-person
  group on a train with 86 free seats but a 4-per-order cap is reported as `PARTIAL (4)`, with the reason in the
  option description. This is a real booking constraint, not an error.
- Flight: `status "C"` = full, `"X"` = cancelled (excluded). Polling stops after ~9 polls.
- Bus: `routeAvailability: "TemporarilyUnavailable"` with no buses → `NOT_OPENED`; `PermanentlyUnavailable` →
  offline-only route (`UNSUPPORTED_ROUTE`).
- Empty train/flight lists cannot be told apart from "not on sale yet" → `UNKNOWN`.

### MrBilit (`mrbilit`) — website API

- Train: Raja station ids; `genderCode` 3 normal/family, 1 men, 2 women → compartment filter supported.
  `meta.alwaysHasTrain: true` with no trains → **explicit `NOT_OPENED`**. Sold-out classes are listed with
  `capacity 0`.
- Flight: queried with **one adult** on purpose — asking for the whole group hides flights with fewer seats, which
  would make partial availability invisible. `Capacity` is capped at 9 (treated as a lower bound). A flight with
  no fare is sold out _if other flights have fares_; if no flight has any fare, the result is `NO_RESULTS` (likely not
  on sale), never sold out.
- Bus: `includeClosed: true` keeps sold-out buses visible (`capacity 0`).
- robots.txt disallows crawling the _website_ search pages; the adapter calls only API hosts and builds website
  URLs as links for the user.

### Ghasedak24 (`ghasedak24`) — website API, train

- Resells Raja inventory (may lag Raja slightly). Station slugs (`tehran`, `bndrabs`, `oromieh`, …).
- Prices in **Toman** → converted to Rial. Departure is a Unix timestamp.
- `type` 0/1/2 = normal/men/women → compartment filter supported. `status: "failed"` → provider unavailable.
- Empty list → `UNKNOWN` (cannot distinguish "not opened").

### Safar724 (`safar724`) — website API, bus

- National city codes; Jalali dates (`1405-09-17`). Prices in Rial.
- HTTP 400 `DatesDoNotMatch` → `NOT_OPENED`; `CaptchaRequired`/`CaptchaError` → `BLOCKED` (we stop, never solve).
- `GateClosed` buses are excluded.

### Raja (`raja`) — BLOCKED

Every `hostservice.raja.ir/Api/ServiceProvider/*` call returned HTTP 403 from ArvanCloud for a non-Iranian IP, and the
search uses a browser-encrypted query gated by an image CAPTCHA. Not integrated; we do not bypass CAPTCHAs or access
controls. Raja inventory is covered by MrBilit and Ghasedak24. Re-evaluate if Raja publishes an API.

### Flytoday (`flytoday`) — UNSUPPORTED

`robots.txt` disallows `/api/` (the browser's API proxy), a 429 sends clients to a CAPTCHA page, and the train
search body could not be verified (HTTP 500 `Err0000001`). Not integrated; ask Flytoday for API access.

## Train wagon layout

`TicketOption.isCompartment` (کوپه‌ای = `true`, سالنی/اتوبوسی = `false`, unknown = `null`) comes from Alibaba
`isCompartment`, MrBilit `classes[].isCompartment` and Ghasedak24 `iscompartment` (all three set
`capabilities.reportsWagonType`). With the filter "فقط کوپه‌ای" an option with an unknown layout is **excluded**, so
the user is never alerted about a wagon that might not be a compartment.

## Location codes

`packages/providers/src/codes.ts` maps the 25-city catalog (`packages/contracts/src/cities.ts`) to each provider's
codes, taken from the providers' own lookup data on 2026-11-26. A missing mapping makes the provider unselectable
for that route in the form and returns `UNSUPPORTED_ROUTE` from the API.

## Health checks

`GET /api/v1/providers/:id/health` runs the adapter's `healthCheck` (a reachability probe of one public endpoint —
it proves the host answers, not that search works) and returns the stored reliability data. Real health comes from
the worker's checks (`provider_health`, consecutive failures, circuit breaker).

## Fixtures

`packages/providers/src/__fixtures__/` holds sanitized, truncated **real** responses for parser tests only.
The `test-fixture` provider (`testing.ts`) returns synthetic data marked `source: FIXTURE`; it is registered only
with `ENABLE_TEST_PROVIDERS=true`, which the environment validation refuses on Vercel production, and every message
it causes is labelled "داده آزمایشی".
