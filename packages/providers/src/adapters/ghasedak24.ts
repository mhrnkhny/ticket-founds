import {
  type ProviderSearchResult,
  ProviderError,
  type TicketOption,
  type TicketProvider,
  type TrainCompartment,
  requiredSeats,
} from '@tm/contracts';
import { z } from 'zod';
import { GHASEDAK_STATION_SLUG } from '../codes';
import { fetchJson, parseWith } from '../http';
import { websiteHealthCheck } from '../health';
import { assertTransport, jalaliDash, positiveOrNull, routeCodes } from '../util';

/**
 * Ghasedak24 — train tickets (resells Raja inventory). Uses the AJAX endpoint the website calls without login.
 * Verified end-to-end on 2026-11-26. Prices are returned in Toman and converted to IRR here.
 */
const SITE = 'https://ghasedak24.com';
type Result = Omit<ProviderSearchResult, 'observedAt'>;

// type: 0 = normal (family/general), 1 = men only, 2 = women only
const TYPE: Record<TrainCompartment, number> = { ANY: 0, FAMILY: 0, MEN: 1, WOMEN: 2 };
const COMPARTMENT: Record<number, TicketOption['compartment']> = { 0: 'FAMILY', 1: 'MEN', 2: 'WOMEN' };

export const ghasedakTrainSchema = z.object({
  data: z.object({
    status: z.string(),
    message: z.string().nullish(),
    data: z
      .object({
        departure: z.array(
          z.object({
            date: z.number(),
            arrival_date: z.number().nullish(),
            train_number_en: z.union([z.number(), z.string()]),
            wagon_type: z.union([z.number(), z.string()]).nullish(),
            wagon_name: z.string().nullish(),
            counting_en: z.number().nullish(),
            cost: z.number().nullish(),
            owner_name: z.string().nullish(),
            iscompartment: z.union([z.number(), z.boolean()]).nullish(),
          }),
        ),
      })
      .nullish(),
  }),
});

export function parseGhasedakTrain(body: unknown, bookingUrl: string, compartmentType: number): Result {
  const res = parseWith(ghasedakTrainSchema, body, 'ghasedak24 train');
  if (res.data.status === 'failed') {
    // Upstream (Raja) failure reported by the reseller: the provider is unavailable, not sold out.
    throw new ProviderError('HTTP_5XX', `ghasedak24 reported failure: ${res.data.message ?? ''}`.trim());
  }
  const options: TicketOption[] = (res.data.data?.departure ?? []).map((t) => ({
    key: `${t.train_number_en}|${t.date}|${t.wagon_type ?? t.wagon_name ?? ''}`,
    departureTime: new Date(t.date * 1000).toISOString(),
    arrivalTime: t.arrival_date ? new Date(t.arrival_date * 1000).toISOString() : null,
    carrier: t.owner_name ?? null,
    serviceNumber: String(t.train_number_en),
    description: t.wagon_name?.trim() || null,
    availableSeats: t.counting_en ?? null,
    seatsIsLowerBound: false,
    soldOut: t.counting_en === 0,
    // Ghasedak24 prices are in Toman.
    price: positiveOrNull(t.cost) ? { amount: t.cost! * 10, currency: 'IRR' } : null,
    compartment: COMPARTMENT[compartmentType] ?? null,
    isCompartment:
      t.iscompartment === undefined || t.iscompartment === null ? null : Boolean(Number(t.iscompartment)),
    bookingUrl,
  }));
  return {
    outcome: options.length ? 'RESULTS' : 'NO_RESULTS',
    options,
    searchUrl: bookingUrl,
    source: 'LIVE',
  };
}

export const ghasedak24Provider: TicketProvider = {
  slug: 'ghasedak24',
  name: 'قاصدک ۲۴',
  website: SITE,
  integrationType: 'WEBSITE_API',
  verification: {
    status: 'OPERATIONAL',
    verifiedAt: '2026-11-26',
    notes:
      'Train search returned real Tehran→Mashhad options without login. Reseller of Raja inventory: counts may lag Raja slightly. Cannot distinguish "sales not opened" from "no trains".',
  },
  capabilities: {
    transportTypes: ['TRAIN'],
    reportsSeatCount: true,
    reportsPrice: true,
    reportsTrainCompartment: true,
    reportsWagonType: true, // iscompartment 0/1
    reportsSalesNotOpened: false,
    minRequestIntervalMs: 2000,
    timeoutMs: 30_000,
    supportedCities: { TRAIN: Object.keys(GHASEDAK_STATION_SLUG) },
  },
  healthCheck: (ctx) => websiteHealthCheck(ctx, `${SITE}/api/train/stations?q=tehran`),
  async search(req, ctx) {
    assertTransport(req, this.capabilities.transportTypes, 'ghasedak24');
    const [from, to] = routeCodes(GHASEDAK_STATION_SLUG, req, 'ghasedak24');
    const type = TYPE[req.filters.trainCompartment ?? 'ANY'];
    const date = jalaliDash(req.departureDate);
    const p = req.passengers;
    const bookingUrl = `${SITE}/train-ticket/${from}-${to}?departure-date=${date}&adult-count=${p.adults}&child-count=${p.children}&infant-count=${p.infants}&coupe=0&ticket-type=${type}`;
    const observedAt = new Date().toISOString();
    const form = new URLSearchParams({
      route: `${from}-${to}`,
      car_transport: '0',
      date,
      count: String(requiredSeats(p)),
      type: String(type),
      coupe: '0',
      filter: '0',
    });
    const { body } = await fetchJson(ctx, `${SITE}/train/search_ajax`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'x-requested-with': 'XMLHttpRequest',
        origin: SITE,
        referer: bookingUrl,
      },
      body: form.toString(),
    });
    return { ...parseGhasedakTrain(body, bookingUrl, type), observedAt };
  },
};
