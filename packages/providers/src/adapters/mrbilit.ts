import {
  type NormalizedSearchRequest,
  type ProviderContext,
  type ProviderSearchResult,
  type TicketOption,
  type TicketProvider,
  type TrainCompartment,
} from '@tm/contracts';
import { z } from 'zod';
import { AIRPORT_IATA, BUS_CITY_CODE, CITY_URL_SLUG, RAJA_STATION_ID } from '../codes';
import { fetchJson, isoOrNull, parseWith, tehranLocalToIso } from '../http';
import { websiteHealthCheck } from '../health';
import { assertTransport, jalaliDash, positiveOrNull, routeCodes } from '../util';

/**
 * MrBilit — public JSON endpoints the mrbilit.com single-page app calls without login.
 * Verified end-to-end on 2026-11-26 for train, domestic flight and bus. robots.txt disallows crawling the
 * *website* search pages; we call only the API hosts and build website URLs as links for the user.
 */
const SITE = 'https://mrbilit.com';
const headers = { origin: SITE, referer: `${SITE}/` };
type Result = Omit<ProviderSearchResult, 'observedAt'>;

// genderCode: 3 = normal/family (site default), 1 = men only, 2 = women only
const GENDER_CODE: Record<TrainCompartment, number> = { ANY: 3, FAMILY: 3, MEN: 1, WOMEN: 2 };
const SELL_TYPE: Record<number, TicketOption['compartment']> = { 1: 'MEN', 2: 'WOMEN', 3: 'FAMILY' };

function siteUrl(req: NormalizedSearchRequest, path: string): string {
  const p = req.passengers;
  const qs = new URLSearchParams({
    departureDate: jalaliDash(req.departureDate),
    adultCount: String(p.adults),
  });
  if (p.children) qs.set('childCount', String(p.children));
  if (p.infants) qs.set('infantCount', String(p.infants));
  const gender = GENDER_CODE[req.filters.trainCompartment ?? 'ANY'];
  if (req.transportType === 'TRAIN' && gender !== 3) qs.set('sellTypeCode', String(gender));
  return `${SITE}/${path}?${qs}`;
}

function citySlugs(req: NormalizedSearchRequest) {
  return `${CITY_URL_SLUG[req.origin] ?? req.origin}-${CITY_URL_SLUG[req.destination] ?? req.destination}`;
}

// ───────────── Train ─────────────

export const mrbilitTrainSchema = z.object({
  trains: z.array(
    z.object({
      trainNumber: z.union([z.number(), z.string()]),
      departureTime: z.string(),
      arrivalTime: z.string().nullish(),
      corporationName: z.string().nullish(),
      prices: z.array(
        z.object({
          sellType: z.number().nullish(),
          classes: z.array(
            z.object({
              id: z.union([z.number(), z.string()]).nullish(),
              price: z.number().nullish(),
              capacity: z.number().nullish(),
              wagonName: z.string().nullish(),
              compartmentType: z.string().nullish(),
              isCompartment: z.boolean().nullish(),
              isAvailable: z.boolean().nullish(),
              minPersons: z.number().nullish(),
            }),
          ),
        }),
      ),
    }),
  ),
  meta: z.object({ alwaysHasTrain: z.boolean().nullish(), routeNotFound: z.boolean().nullish() }).nullish(),
});

export function parseMrbilitTrain(body: unknown, bookingUrl: string): Result {
  const res = parseWith(mrbilitTrainSchema, body, 'mrbilit train');
  const options: TicketOption[] = res.trains.flatMap((t) =>
    t.prices.flatMap((p) =>
      p.classes.map((c) => {
        const capacity = c.capacity ?? null;
        const soldOut = capacity !== null && capacity <= 0;
        // Listed with seats but flagged unavailable: we cannot tell how many are really sellable.
        const seats = soldOut ? 0 : c.isAvailable === false ? null : capacity;
        return {
          key: `${t.trainNumber}|${t.departureTime}|${p.sellType ?? ''}|${c.wagonName ?? c.id ?? ''}`,
          departureTime: tehranLocalToIso(t.departureTime),
          arrivalTime: t.arrivalTime ? tehranLocalToIso(t.arrivalTime) : null,
          carrier: t.corporationName ?? null,
          serviceNumber: String(t.trainNumber),
          description:
            [
              c.wagonName?.trim(),
              c.compartmentType,
              (c.minPersons ?? 1) > 1 ? `حداقل ${c.minPersons} نفر` : null,
            ]
              .filter(Boolean)
              .join(' — ') || null,
          availableSeats: seats,
          seatsIsLowerBound: false,
          soldOut,
          price: positiveOrNull(c.price) ? { amount: c.price!, currency: 'IRR' as const } : null,
          compartment: SELL_TYPE[p.sellType ?? 0] ?? null,
          isCompartment: c.isCompartment ?? null,
          bookingUrl,
        };
      }),
    ),
  );
  // MrBilit is the one provider with an explicit "route runs, but nothing on sale for this date" marker.
  const notOpened = !options.length && res.meta?.alwaysHasTrain === true;
  return {
    outcome: options.length ? 'RESULTS' : notOpened ? 'NOT_OPENED' : 'NO_RESULTS',
    options,
    searchUrl: bookingUrl,
    source: 'LIVE',
  };
}

async function searchTrain(req: NormalizedSearchRequest, ctx: ProviderContext): Promise<Result> {
  const [from, to] = routeCodes(RAJA_STATION_ID, req, 'mrbilit');
  const qs = new URLSearchParams({
    from: String(from),
    to: String(to),
    date: req.departureDate,
    genderCode: String(GENDER_CODE[req.filters.trainCompartment ?? 'ANY']),
    adultCount: String(req.passengers.adults),
    childCount: String(req.passengers.children),
    infantCount: String(req.passengers.infants),
  });
  const { body } = await fetchJson(ctx, `https://train.mrbilit.com/api/GetAvailable/v2?${qs}`, { headers });
  return parseMrbilitTrain(body, siteUrl(req, `trains/${citySlugs(req)}`));
}

// ───────────── Bus ─────────────

export const mrbilitBusSchema = z.object({
  buses: z.array(
    z.object({
      id: z.union([z.number(), z.string()]).nullish(),
      corporation: z.string().nullish(),
      departureTime: z.string(),
      arrivalTime: z.string().nullish(),
      price: z.number().nullish(),
      capacity: z.number().nullish(),
      busType: z.string().nullish(),
      fromName: z.string().nullish(),
    }),
  ),
});

export function parseMrbilitBus(body: unknown, bookingUrl: string): Result {
  const res = parseWith(mrbilitBusSchema, body, 'mrbilit bus');
  const options: TicketOption[] = res.buses.map((b) => ({
    key: `${b.id ?? ''}|${b.departureTime}`,
    departureTime: tehranLocalToIso(b.departureTime),
    arrivalTime: b.arrivalTime ? tehranLocalToIso(b.arrivalTime) : null,
    carrier: b.corporation?.trim() ?? null,
    serviceNumber: null,
    description: [b.busType, b.fromName].filter(Boolean).join(' — ') || null,
    availableSeats: b.capacity ?? null,
    seatsIsLowerBound: false,
    soldOut: b.capacity === 0,
    price: positiveOrNull(b.price) ? { amount: b.price!, currency: 'IRR' } : null,
    compartment: null,
    isCompartment: null,
    bookingUrl,
  }));
  return {
    outcome: options.length ? 'RESULTS' : 'NO_RESULTS',
    options,
    searchUrl: bookingUrl,
    source: 'LIVE',
  };
}

async function searchBus(req: NormalizedSearchRequest, ctx: ProviderContext): Promise<Result> {
  const [from, to] = routeCodes(BUS_CITY_CODE, req, 'mrbilit');
  const { body } = await fetchJson(ctx, 'https://bus.mrbilit.ir/api/GetBusServices', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    // includeClosed keeps sold-out buses in the list so "sold out" is explicit rather than silently missing.
    body: JSON.stringify({
      from,
      to,
      date: req.departureDate,
      includeClosed: true,
      includePromotions: false,
    }),
  });
  return parseMrbilitBus(body, siteUrl(req, `buses/${citySlugs(req)}`));
}

// ───────────── Flight ─────────────

export const mrbilitFlightSchema = z.object({
  Flights: z.array(
    z.object({
      Prices: z.array(
        z.object({
          Capacity: z.number().nullish(),
          CabinClass: z.string().nullish(),
          CabinClassDisplayName: z.string().nullish(),
          BookingClass: z.string().nullish(),
          PassengerFares: z
            .array(z.object({ PaxType: z.string(), TotalFare: z.number().nullish() }))
            .nullish(),
        }),
      ),
      Segments: z
        .array(
          z.object({
            Legs: z
              .array(
                z.object({
                  FlightNumber: z.union([z.string(), z.number()]),
                  AirlineCode: z.string().nullish(),
                  Airline: z.object({ PersianTitle: z.string().nullish() }).nullish(),
                  DepartureTime: z.string(),
                  ArrivalTime: z.string().nullish(),
                  FlightStatus: z.string().nullish(),
                  Status: z.number().nullish(),
                }),
              )
              .min(1),
          }),
        )
        .min(1),
    }),
  ),
});

/** MrBilit's fare capacity is capped at 9 in responses. */
const FLIGHT_CAPACITY_CAP = 9;

export function parseMrbilitFlight(body: unknown, bookingUrl: string): Result {
  const res = parseWith(mrbilitFlightSchema, body, 'mrbilit flight');
  const flights = res.Flights.map((f) => ({ f, leg: f.Segments[0]!.Legs[0]! })).filter(
    ({ leg }) => leg.Status !== 2 && leg.FlightStatus !== 'Cancelled',
  );
  // When no flight has any fare the date is most likely not on sale yet (or the route is closed):
  // that is not evidence of "sold out", so report no results.
  if (!flights.some(({ f }) => f.Prices.length)) {
    return { outcome: 'NO_RESULTS', options: [], searchUrl: bookingUrl, source: 'LIVE' };
  }
  const options: TicketOption[] = flights.flatMap(({ f, leg }) => {
    const base = {
      departureTime: isoOrNull(leg.DepartureTime),
      arrivalTime: isoOrNull(leg.ArrivalTime),
      carrier: leg.Airline?.PersianTitle ?? leg.AirlineCode ?? null,
      serviceNumber: String(leg.FlightNumber),
      seatsIsLowerBound: false,
      compartment: null,
      isCompartment: null,
      bookingUrl,
    };
    const id = `${leg.AirlineCode ?? ''}${leg.FlightNumber}|${leg.DepartureTime}`;
    // We query for one passenger, so a listed flight with no fare at all has no sellable seat.
    if (!f.Prices.length) {
      return [{ ...base, key: id, description: null, availableSeats: 0, soldOut: true, price: null }];
    }
    return f.Prices.map((p) => {
      const cap = p.Capacity ?? null;
      const fare = p.PassengerFares?.find((x) => x.PaxType === 'ADL')?.TotalFare;
      return {
        ...base,
        key: `${id}|${p.CabinClass ?? ''}|${p.BookingClass ?? ''}`,
        description: p.CabinClassDisplayName ?? p.CabinClass ?? null,
        availableSeats: cap,
        seatsIsLowerBound: cap !== null && cap >= FLIGHT_CAPACITY_CAP,
        soldOut: cap === 0,
        price: positiveOrNull(fare) ? { amount: fare!, currency: 'IRR' as const } : null,
      };
    });
  });
  return { outcome: 'RESULTS', options, searchUrl: bookingUrl, source: 'LIVE' };
}

async function searchFlight(req: NormalizedSearchRequest, ctx: ProviderContext): Promise<Result> {
  const [from, to] = routeCodes(AIRPORT_IATA, req, 'mrbilit');
  const { body } = await fetchJson(ctx, 'https://flight.mrbilit.com/api/Flights', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    // Asking for one adult returns real seat counts; asking for the group hides flights with fewer seats,
    // which would make partial availability undetectable. Matching is done by the availability engine.
    body: JSON.stringify({
      AdultCount: 1,
      ChildCount: 0,
      InfantCount: 0,
      CabinClass: 'All',
      Routes: [{ OriginCode: from, DestinationCode: to, DepartureDate: req.departureDate }],
      Baggage: true,
      IncludeFlightsWithHigherCapacity: false,
    }),
  });
  return parseMrbilitFlight(body, siteUrl(req, `flights/${from}-${to}`));
}

export const mrbilitProvider: TicketProvider = {
  slug: 'mrbilit',
  name: 'مستربلیط',
  website: SITE,
  integrationType: 'WEBSITE_API',
  verification: {
    status: 'OPERATIONAL',
    verifiedAt: '2026-11-26',
    notes:
      'Train, domestic flight and bus searches returned real Tehran→Mashhad options without login or CAPTCHA. Only train reports "sales not opened" explicitly. Undocumented website API.',
  },
  capabilities: {
    transportTypes: ['TRAIN', 'FLIGHT', 'BUS'],
    reportsSeatCount: true,
    reportsPrice: true,
    reportsTrainCompartment: true,
    reportsWagonType: true, // train: isCompartment per wagon class
    reportsSalesNotOpened: true, // train only
    minRequestIntervalMs: 1500,
    timeoutMs: 30_000,
    supportedCities: {
      TRAIN: Object.keys(RAJA_STATION_ID),
      FLIGHT: Object.keys(AIRPORT_IATA),
      BUS: Object.keys(BUS_CITY_CODE),
    },
  },
  healthCheck: (ctx) => websiteHealthCheck(ctx, `${SITE}/`),
  async search(req, ctx) {
    assertTransport(req, this.capabilities.transportTypes, 'mrbilit');
    const observedAt = new Date().toISOString();
    const r =
      req.transportType === 'TRAIN'
        ? await searchTrain(req, ctx)
        : req.transportType === 'FLIGHT'
          ? await searchFlight(req, ctx)
          : await searchBus(req, ctx);
    return { ...r, observedAt };
  },
};
