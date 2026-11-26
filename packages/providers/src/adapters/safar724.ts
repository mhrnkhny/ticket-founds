import {
  ProviderError,
  type ProviderSearchResult,
  type TicketOption,
  type TicketProvider,
  addDays,
} from '@tm/contracts';
import { z } from 'zod';
import { BUS_CITY_CODE, CITY_URL_SLUG } from '../codes';
import { fetchJson, parseWith } from '../http';
import { websiteHealthCheck } from '../health';
import { assertTransport, jalaliDash, jalaliSlash, positiveOrNull, routeCodes } from '../util';

/**
 * Safar724 — bus tickets. Uses the public service.safar724.com API the website calls without login.
 * Verified end-to-end on 2026-11-26. The API answers HTTP 400 "DatesDoNotMatch" for dates outside the sales window.
 * The site can demand a CAPTCHA ("CaptchaRequired"); we then stop (BLOCKED) and never try to solve it.
 */
const SITE = 'https://safar724.com';
const API = 'https://service.safar724.com/cs/api';
type Result = Omit<ProviderSearchResult, 'observedAt'>;

export const safar724BusSchema = z.object({
  hasService: z.boolean().nullish(),
  items: z
    .array(
      z.object({
        id: z.union([z.number(), z.string()]),
        busType: z.string().nullish(),
        isVip: z.boolean().nullish(),
        price: z.number().nullish(),
        companyPersianName: z.string().nullish(),
        originTerminalPersianName: z.string().nullish(),
        departureTime: z.string(),
        departureDate: z.string(),
        availableSeatCount: z.number().nullish(),
        status: z.string().nullish(),
      }),
    )
    .nullish(),
});

const errorSchema = z.object({ errorCode: z.string().nullish(), errorMessage: z.string().nullish() });

export function parseSafar724Bus(
  status: number,
  body: unknown,
  requestDate: string,
  bookingUrl: string,
): Result {
  if (status === 400) {
    const err = parseWith(errorSchema, body, 'safar724 bus');
    if (err.errorCode === 'CaptchaRequired' || err.errorCode === 'CaptchaError') {
      throw new ProviderError('BLOCKED', 'safar724 requires a CAPTCHA');
    }
    if (err.errorCode === 'DatesDoNotMatch') {
      return { outcome: 'NOT_OPENED', options: [], searchUrl: bookingUrl, source: 'LIVE' };
    }
    throw new ProviderError('INVALID_RESPONSE', `safar724 error ${err.errorCode ?? 'unknown'}`, {
      httpStatus: 400,
    });
  }
  const res = parseWith(safar724BusSchema, body, 'safar724 bus');
  // departureDate is Jalali; buses after midnight can fall on the next day.
  const dayOf = new Map(
    [-1, 0, 1].map((d) => [jalaliSlash(addDays(requestDate, d)), addDays(requestDate, d)]),
  );
  const options: TicketOption[] = (res.items ?? [])
    .filter((b) => b.status !== 'GateClosed')
    .map((b) => {
      const gDate = dayOf.get(b.departureDate);
      return {
        key: String(b.id),
        departureTime:
          gDate && /^\d{2}:\d{2}$/.test(b.departureTime)
            ? new Date(`${gDate}T${b.departureTime}:00+03:30`).toISOString()
            : null,
        arrivalTime: null,
        carrier: b.companyPersianName ?? null,
        serviceNumber: null,
        description: [b.busType, b.originTerminalPersianName].filter(Boolean).join(' — ') || null,
        availableSeats: b.availableSeatCount ?? null,
        seatsIsLowerBound: false,
        soldOut: b.availableSeatCount === 0,
        price: positiveOrNull(b.price) ? { amount: b.price!, currency: 'IRR' } : null,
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
  };
}

export const safar724Provider: TicketProvider = {
  slug: 'safar724',
  name: 'سفر ۷۲۴',
  website: SITE,
  integrationType: 'WEBSITE_API',
  verification: {
    status: 'OPERATIONAL',
    verifiedAt: '2026-11-26',
    notes:
      'Bus search returned real Tehran→Mashhad options without login or CAPTCHA. Out-of-window dates return HTTP 400 DatesDoNotMatch (reported as sales not opened).',
  },
  capabilities: {
    transportTypes: ['BUS'],
    reportsSeatCount: true,
    reportsPrice: true,
    reportsTrainCompartment: false,
    reportsWagonType: false,
    reportsSalesNotOpened: true,
    minRequestIntervalMs: 2000,
    timeoutMs: 30_000,
    supportedCities: { BUS: Object.keys(BUS_CITY_CODE) },
  },
  healthCheck: (ctx) => websiteHealthCheck(ctx, `${SITE}/`),
  async search(req, ctx) {
    assertTransport(req, this.capabilities.transportTypes, 'safar724');
    const [from, to] = routeCodes(BUS_CITY_CODE, req, 'safar724');
    const date = jalaliDash(req.departureDate);
    const bookingUrl = `${SITE}/bus/${CITY_URL_SLUG[req.origin]}-${CITY_URL_SLUG[req.destination]}?date=${date}`;
    const observedAt = new Date().toISOString();
    const qs = new URLSearchParams({ date, origin: String(from), destination: String(to) });
    const { status, body } = await fetchJson(
      ctx,
      `${API}/bus/route?${qs}`,
      { headers: { origin: SITE, referer: `${SITE}/` } },
      [400],
    );
    return { ...parseSafar724Bus(status, body, req.departureDate, bookingUrl), observedAt };
  },
};
