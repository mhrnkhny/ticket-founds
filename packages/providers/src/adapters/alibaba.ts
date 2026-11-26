import { randomUUID } from 'node:crypto';
import {
  type NormalizedSearchRequest,
  type ProviderContext,
  ProviderError,
  type ProviderSearchResult,
  type TicketOption,
  type TicketProvider,
  requiredSeats,
} from '@tm/contracts';
import { z } from 'zod';
import { AIRPORT_IATA, ALIBABA_TRAIN_CODE, BUS_CITY_CODE } from '../codes';
import { fetchJson, parseWith, sleep, tehranLocalToIso } from '../http';
import { websiteHealthCheck } from '../health';
import { assertTransport, jalaliDash, positiveOrNull, routeCodes } from '../util';

/**
 * alibaba.ir — uses the same public JSON endpoints (ws.alibaba.ir) the website calls without login.
 * Verified end-to-end on 2026-11-26 for train, domestic flight and bus. See docs/PROVIDERS.md.
 */
const API = 'https://ws.alibaba.ir/api';
const SITE = 'https://www.alibaba.ir';
const DEVICE_ID = randomUUID(); // the site's self-generated per-device id ("ab-alohomora"), not a credential

const headers = {
  'content-type': 'application/json',
  origin: SITE,
  referer: `${SITE}/`,
  'ab-alohomora': DEVICE_ID,
};

const envelope = <T extends z.ZodType>(result: T) =>
  z.object({ success: z.boolean(), result: result.nullish(), error: z.unknown().nullish() });

function unwrap<T>(env: { success: boolean; result?: T | null; error?: unknown }, what: string): T {
  if (!env.success || env.result == null) {
    throw new ProviderError(
      'INVALID_RESPONSE',
      `${what}: provider reported failure ${JSON.stringify(env.error ?? '')}`,
    );
  }
  return env.result;
}

const requestIdSchema = envelope(z.object({ requestId: z.string().min(1) }));

// ───────────── Train ─────────────

const trainItem = z.object({
  proposalId: z.union([z.number(), z.string()]).nullish(),
  trainNumber: z.union([z.number(), z.string()]),
  wagonName: z.string().nullish(),
  wagonType: z.union([z.number(), z.string()]).nullish(),
  departureDateTime: z.string(),
  arrivalDateTime: z.string().nullish(),
  seat: z.number(),
  cost: z.number().nullish(),
  companyName: z.string().nullish(),
  maxPassengerCount: z.number().nullish(),
  isCompartment: z.boolean().nullish(),
  isFamilyCoupe: z.boolean().nullish(),
});
export const alibabaTrainResultSchema = envelope(
  z.object({ departing: z.array(trainItem), isCompleted: z.boolean().nullish() }),
);

export function parseAlibabaTrain(
  body: unknown,
  bookingUrl: string,
): Omit<ProviderSearchResult, 'observedAt'> {
  const res = unwrap(parseWith(alibabaTrainResultSchema, body, 'alibaba train'), 'alibaba train');
  const options: TicketOption[] = res.departing.map((t) => {
    // Alibaba also limits how many passengers one order may contain; a group above that limit cannot book together.
    const perOrder = positiveOrNull(t.maxPassengerCount);
    const seats = t.seat > 0 && perOrder !== null ? Math.min(t.seat, perOrder) : Math.max(0, t.seat);
    const limited = perOrder !== null && perOrder < t.seat;
    return {
      key: `${t.trainNumber}|${t.departureDateTime}|${t.wagonType ?? t.wagonName ?? ''}`,
      departureTime: tehranLocalToIso(t.departureDateTime),
      arrivalTime: t.arrivalDateTime ? tehranLocalToIso(t.arrivalDateTime) : null,
      carrier: t.companyName ?? null,
      serviceNumber: String(t.trainNumber),
      description:
        [t.wagonName?.trim(), limited ? `حداکثر ${perOrder} مسافر در هر خرید (${t.seat} صندلی خالی)` : null]
          .filter(Boolean)
          .join(' — ') || null,
      availableSeats: seats,
      seatsIsLowerBound: false,
      soldOut: t.seat <= 0,
      price: positiveOrNull(t.cost) ? { amount: t.cost!, currency: 'IRR' } : null,
      compartment: null, // Alibaba does not expose gender-specific compartments
      isCompartment: t.isCompartment ?? null,
      bookingUrl,
    };
  });
  // Alibaba returns an empty list both for "no trains" and for dates whose sales have not opened yet.
  return {
    outcome: options.length ? 'RESULTS' : 'NO_RESULTS',
    options,
    searchUrl: bookingUrl,
    source: 'LIVE',
  };
}

// ───────────── Flight ─────────────

const flightItem = z.object({
  airlineCode: z.string().nullish(),
  airlineName: z.string().nullish(),
  flightNumber: z.union([z.string(), z.number()]),
  leaveDateTime: z.string(),
  arrivalDateTime: z.string().nullish(),
  priceAdult: z.number().nullish(),
  seat: z.number().nullish(),
  status: z.string().nullish(),
  class: z.string().nullish(),
  classTypeName: z.string().nullish(),
  isCharter: z.boolean().nullish(),
});
export const alibabaFlightResultSchema = envelope(
  z.object({ departing: z.array(flightItem), isCompleted: z.boolean().nullish() }),
);

export function parseAlibabaFlight(
  body: unknown,
  bookingUrl: string,
): Omit<ProviderSearchResult, 'observedAt'> & {
  completed: boolean;
} {
  const res = unwrap(parseWith(alibabaFlightResultSchema, body, 'alibaba flight'), 'alibaba flight');
  const options: TicketOption[] = res.departing
    .filter((f) => f.status !== 'X') // "X" = cancelled flight, not an offer
    .map((f) => {
      const soldOut = f.status === 'C' || (f.seat ?? 0) <= 0;
      return {
        key: `${f.airlineCode ?? ''}${String(f.flightNumber).replace(/\.$/, '')}|${f.leaveDateTime}|${f.class ?? ''}`,
        departureTime: tehranLocalToIso(f.leaveDateTime),
        arrivalTime: f.arrivalDateTime ? tehranLocalToIso(f.arrivalDateTime) : null,
        carrier: f.airlineName ?? f.airlineCode ?? null,
        serviceNumber: String(f.flightNumber).replace(/\.$/, ''),
        description: [f.classTypeName, f.isCharter ? 'چارتری' : 'سیستمی'].filter(Boolean).join(' — ') || null,
        availableSeats: soldOut ? 0 : (f.seat ?? null),
        seatsIsLowerBound: false,
        soldOut,
        price: positiveOrNull(f.priceAdult) ? { amount: f.priceAdult!, currency: 'IRR' } : null,
        compartment: null,
        isCompartment: null,
        bookingUrl,
      };
    });
  return {
    outcome: options.length ? 'RESULTS' : 'NO_RESULTS',
    options,
    searchUrl: bookingUrl,
    source: 'LIVE',
    completed: res.isCompleted !== false,
  };
}

// ───────────── Bus ─────────────

const busItem = z.object({
  companyName: z.string().nullish(),
  companyCode: z.string().nullish(),
  departureDateTime: z.string(),
  busType: z.string().nullish(),
  orginTerminal: z.string().nullish(),
  price: z.number().nullish(),
  availableSeats: z.number().nullish(),
});
export const alibabaBusResultSchema = envelope(
  z.object({ availableList: z.array(busItem), routeAvailability: z.string().nullish() }),
);

export function parseAlibabaBus(body: unknown, bookingUrl: string): Omit<ProviderSearchResult, 'observedAt'> {
  const res = unwrap(parseWith(alibabaBusResultSchema, body, 'alibaba bus'), 'alibaba bus');
  if (res.routeAvailability === 'PermanentlyUnavailable') {
    throw new ProviderError('UNSUPPORTED_ROUTE', 'alibaba sells this bus route offline only');
  }
  const options: TicketOption[] = res.availableList.map((b) => ({
    key: `${b.companyCode ?? b.companyName ?? ''}|${b.departureDateTime}|${b.orginTerminal ?? ''}|${b.busType ?? ''}`,
    departureTime: tehranLocalToIso(b.departureDateTime),
    arrivalTime: null,
    carrier: b.companyName?.trim() ?? null,
    serviceNumber: null,
    description: [b.busType, b.orginTerminal].filter(Boolean).join(' — ') || null,
    availableSeats: b.availableSeats ?? null,
    seatsIsLowerBound: false,
    soldOut: b.availableSeats === 0,
    price: positiveOrNull(b.price) ? { amount: Math.round(b.price!), currency: 'IRR' } : null,
    compartment: null,
    isCompartment: null,
    bookingUrl,
  }));
  // "TemporarilyUnavailable" with no buses is how Alibaba shows a date whose sales are closed / not open.
  const notOpened = !options.length && res.routeAvailability === 'TemporarilyUnavailable';
  return {
    outcome: options.length ? 'RESULTS' : notOpened ? 'NOT_OPENED' : 'NO_RESULTS',
    options,
    searchUrl: bookingUrl,
    source: 'LIVE',
  };
}

// ───────────── Adapter ─────────────

function bookingUrl(req: NormalizedSearchRequest, from: string, to: string): string {
  const p = req.passengers;
  const date = jalaliDash(req.departureDate);
  switch (req.transportType) {
    case 'TRAIN':
      return `${SITE}/train/${from}-${to}?adult=${p.adults}&child=${p.children}&infant=${p.infants}&departing=${date}&ticketType=Family&isExclusive=false`;
    case 'FLIGHT':
      return `${SITE}/flights/${from}-${to}?adult=${p.adults}&child=${p.children}&infant=${p.infants}&departing=${date}`;
    case 'BUS':
      return `${SITE}/bus/${from}-${to}?departing=${date}`;
  }
}

async function searchTrain(req: NormalizedSearchRequest, ctx: ProviderContext) {
  const [from, to] = routeCodes(ALIBABA_TRAIN_CODE, req, 'alibaba');
  const url = bookingUrl(req, from, to);
  const created = await fetchJson(ctx, `${API}/v2/train/available`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      departureDate: req.departureDate,
      origin: from,
      destination: to,
      passengerCount: requiredSeats(req.passengers),
      isExclusiveCompartment: false,
      ticketType: 'Family',
    }),
  });
  const { requestId } = unwrap(parseWith(requestIdSchema, created.body, 'alibaba train'), 'alibaba train');
  for (let poll = 0; ; poll++) {
    const { body } = await fetchJson(ctx, `${API}/v2/train/available/${encodeURIComponent(requestId)}`, {
      headers,
    });
    const env = parseWith(alibabaTrainResultSchema, body, 'alibaba train');
    if (env.result?.isCompleted !== false || poll >= 5) return parseAlibabaTrain(body, url);
    await sleep(2000, ctx.signal);
  }
}

async function searchFlight(req: NormalizedSearchRequest, ctx: ProviderContext) {
  const [from, to] = routeCodes(AIRPORT_IATA, req, 'alibaba');
  const url = bookingUrl(req, from, to);
  const created = await fetchJson(ctx, `${API}/v1/flights/domestic/available`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      origin: from,
      destination: to,
      departureDate: req.departureDate,
      adult: req.passengers.adults,
      child: req.passengers.children,
      infant: req.passengers.infants,
    }),
  });
  const { requestId } = unwrap(parseWith(requestIdSchema, created.body, 'alibaba flight'), 'alibaba flight');
  for (let poll = 0; ; poll++) {
    await sleep(poll === 0 ? 1000 : 2000, ctx.signal);
    const { body } = await fetchJson(
      ctx,
      `${API}/v1/flights/domestic/available/${encodeURIComponent(requestId)}`,
      {
        headers,
      },
    );
    const parsed = parseAlibabaFlight(body, url);
    if (parsed.completed) return parsed;
    // The site gives up after ~11 polls; an incomplete list is real but may be missing flights.
    if (poll >= 8) {
      if (!parsed.options.length)
        throw new ProviderError('TIMEOUT', 'alibaba flight search did not complete');
      return parsed;
    }
  }
}

async function searchBus(req: NormalizedSearchRequest, ctx: ProviderContext) {
  const [from, to] = routeCodes(BUS_CITY_CODE, req, 'alibaba');
  const [fromIata, toIata] = [ALIBABA_TRAIN_CODE[req.origin], ALIBABA_TRAIN_CODE[req.destination]];
  const url =
    fromIata && toIata
      ? bookingUrl(req, fromIata, toIata)
      : `${SITE}/bus/${from}-${to}?departing=${jalaliDash(req.departureDate)}`;
  const qs = new URLSearchParams({
    orginCityCode: String(from), // sic: the API's own spelling
    destinationCityCode: String(to),
    requestDate: req.departureDate,
    passengerCount: '1',
    serviceType: 'Bus',
  });
  const { body } = await fetchJson(ctx, `${API}/v2/bus/available?${qs}`, { headers });
  return parseAlibabaBus(body, url);
}

export const alibabaProvider: TicketProvider = {
  slug: 'alibaba',
  name: 'علی‌بابا',
  website: SITE,
  integrationType: 'WEBSITE_API',
  verification: {
    status: 'OPERATIONAL',
    verifiedAt: '2026-11-26',
    notes:
      'Train, domestic flight and bus searches returned real Tehran→Mashhad options without login or CAPTCHA. Undocumented website API: may change without notice.',
  },
  capabilities: {
    transportTypes: ['TRAIN', 'FLIGHT', 'BUS'],
    reportsSeatCount: true,
    reportsPrice: true,
    reportsTrainCompartment: false,
    reportsWagonType: true, // train: isCompartment
    reportsSalesNotOpened: true, // bus only
    minRequestIntervalMs: 1500,
    timeoutMs: 30_000,
    supportedCities: {
      TRAIN: Object.keys(ALIBABA_TRAIN_CODE),
      FLIGHT: Object.keys(AIRPORT_IATA),
      BUS: Object.keys(BUS_CITY_CODE),
    },
  },
  healthCheck: (ctx) => websiteHealthCheck(ctx, `${API}/v1/basic-info/airports/domestic/paginated`),
  async search(req, ctx) {
    assertTransport(req, this.capabilities.transportTypes, 'alibaba');
    const observedAt = new Date().toISOString();
    const r =
      req.transportType === 'TRAIN'
        ? await searchTrain(req, ctx)
        : req.transportType === 'FLIGHT'
          ? await searchFlight(req, ctx)
          : await searchBus(req, ctx);
    return { outcome: r.outcome, options: r.options, searchUrl: r.searchUrl, source: r.source, observedAt };
  },
};
