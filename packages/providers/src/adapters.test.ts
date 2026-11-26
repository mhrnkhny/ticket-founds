/**
 * Parser tests against SANITIZED REAL responses recorded on 2026-11-26 (see src/__fixtures__/README.md).
 * These are test fixtures only; nothing here is ever reported as live availability.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type NormalizedSearchRequest, ProviderError } from '@tm/contracts';
import { describe, expect, it } from 'vitest';
import { alibabaProvider, parseAlibabaBus, parseAlibabaFlight, parseAlibabaTrain } from './adapters/alibaba';
import { parseGhasedakTrain } from './adapters/ghasedak24';
import { mrbilitProvider, parseMrbilitBus, parseMrbilitFlight, parseMrbilitTrain } from './adapters/mrbilit';
import { parseSafar724Bus } from './adapters/safar724';
import { fetchJson } from './http';
import { createRegistry, supportsRoute } from './index';
import { jalaliDash } from './util';

const fx = (p: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, '__fixtures__', p), 'utf8'));
const URL_ = 'https://example.invalid';

describe('alibaba parsers', () => {
  it('train: maps seats, price (IRR), Tehran time and the per-order passenger cap', () => {
    const r = parseAlibabaTrain(fx('alibaba/train-results.json'), URL_);
    expect(r.outcome).toBe('RESULTS');
    const t370 = r.options.find((o) => o.serviceNumber === '370')!;
    expect(t370.departureTime).toBe('2026-12-08T04:15:00.000Z'); // 07:45 +03:30
    expect(t370.price).toEqual({ amount: 18_250_000, currency: 'IRR' });
    expect(t370.availableSeats).toBe(4); // 87 free but max 4 passengers per order
    expect(t370.description).toContain('حداکثر 4');
    const soldOut = r.options.find((o) => o.serviceNumber === '584')!;
    expect(soldOut).toMatchObject({ soldOut: true, availableSeats: 0, isCompartment: true });
    expect(t370.isCompartment).toBe(false); // open-seat wagon
  });
  it('train: an empty list is NO_RESULTS, not sold out', () => {
    expect(parseAlibabaTrain(fx('alibaba/train-results-far-empty.json'), URL_)).toMatchObject({
      outcome: 'NO_RESULTS',
      options: [],
    });
  });
  it('flight: status C is sold out and seats are kept', () => {
    const r = parseAlibabaFlight(fx('alibaba/flight-results.json'), URL_);
    expect(r.options.length).toBeGreaterThan(0);
    expect(r.options[0]).toMatchObject({ serviceNumber: '4320', availableSeats: 6, soldOut: false });
    const far = parseAlibabaFlight(fx('alibaba/flight-results-far.json'), URL_);
    expect(far.options.every((o) => o.soldOut)).toBe(true);
  });
  it('bus: TemporarilyUnavailable with no buses means sales are not open', () => {
    expect(parseAlibabaBus(fx('alibaba/bus-results.json'), URL_).options[0]).toMatchObject({
      availableSeats: 23,
    });
    expect(parseAlibabaBus(fx('alibaba/bus-results-far.json'), URL_).outcome).toBe('NOT_OPENED');
  });
  it('rejects a changed response shape as INVALID_RESPONSE', () => {
    expect(() => parseAlibabaTrain({ success: true, result: { foo: 1 } }, URL_)).toThrow(ProviderError);
    try {
      parseAlibabaTrain({ success: true, result: { departing: [{ seat: 'x' }] } }, URL_);
    } catch (e) {
      expect((e as ProviderError).code).toBe('INVALID_RESPONSE');
    }
  });
});

describe('mrbilit parsers', () => {
  it('train: one option per wagon class, sold-out classes explicit', () => {
    const r = parseMrbilitTrain(fx('mrbilit/train-results.json'), URL_);
    const open = r.options.find((o) => o.serviceNumber === '318' && (o.availableSeats ?? 0) > 0)!;
    expect(open).toMatchObject({
      availableSeats: 69,
      price: { amount: 9_150_500 },
      compartment: 'FAMILY',
      isCompartment: false,
    });
    expect(parseMrbilitBus(fx('mrbilit/bus-results.json'), URL_).options[0]!.isCompartment).toBeNull();
    expect(r.options.some((o) => o.soldOut && o.price === null)).toBe(true);
  });
  it('train: alwaysHasTrain with no trains is NOT_OPENED', () => {
    expect(parseMrbilitTrain(fx('mrbilit/train-not-on-sale.json'), URL_).outcome).toBe('NOT_OPENED');
  });
  it('bus: capacity maps to seats', () => {
    const r = parseMrbilitBus(fx('mrbilit/bus-results.json'), URL_);
    expect(r.options[0]).toMatchObject({ availableSeats: 23, price: { amount: 16_100_000 } });
  });
  it('flight: adult fare and capacity; all-empty fares is NO_RESULTS', () => {
    const r = parseMrbilitFlight(fx('mrbilit/flight-results.json'), URL_);
    const first = r.options.find((o) => o.serviceNumber === '4320')!;
    expect(first).toMatchObject({ availableSeats: 6, price: { amount: 110_000_000 } });
    expect(first.departureTime).toBe('2026-12-08T18:00:00.000Z');
    expect(parseMrbilitFlight(fx('mrbilit/flight-not-on-sale.json'), URL_)).toMatchObject({
      outcome: 'NO_RESULTS',
    });
  });
});

describe('ghasedak24 parser', () => {
  it('converts Toman to Rial and epoch to ISO', () => {
    const r = parseGhasedakTrain(fx('ghasedak24/train-results.json'), URL_, 0);
    expect(r.options[0]).toMatchObject({
      serviceNumber: '370',
      availableSeats: 87,
      price: { amount: 18_250_000, currency: 'IRR' },
      departureTime: '2026-12-08T04:15:00.000Z',
      isCompartment: false, // iscompartment: 0
    });
  });
  it('empty departure list is NO_RESULTS; status failed is a provider error', () => {
    expect(parseGhasedakTrain(fx('ghasedak24/train-empty.json'), URL_, 0).outcome).toBe('NO_RESULTS');
    expect(() => parseGhasedakTrain({ data: { status: 'failed', message: 'x' } }, URL_, 0)).toThrow(
      /failure/,
    );
  });
});

describe('safar724 parser', () => {
  it('maps Jalali date + time to an instant', () => {
    const r = parseSafar724Bus(200, fx('safar724/bus-results.json'), '2026-12-08', URL_);
    expect(r.options[0]).toMatchObject({ availableSeats: 23, departureTime: '2026-12-08T02:30:00.000Z' });
  });
  it('DatesDoNotMatch is NOT_OPENED; a CAPTCHA demand is BLOCKED', () => {
    expect(parseSafar724Bus(400, fx('safar724/bus-not-open-400.json'), '2027-03-01', URL_).outcome).toBe(
      'NOT_OPENED',
    );
    expect(() => parseSafar724Bus(400, { errorCode: 'CaptchaRequired' }, '2027-03-01', URL_)).toThrow(
      /CAPTCHA/,
    );
  });
});

describe('http classification', () => {
  const ctx = (status: number, body: string, headers: Record<string, string> = {}) => ({
    signal: new AbortController().signal,
    log: () => {},
    fetch: (async () => new Response(body, { status, headers })) as typeof fetch,
  });
  it.each([
    [403, '{}', 'BLOCKED'],
    [429, '{}', 'RATE_LIMITED'],
    [503, '{}', 'HTTP_5XX'],
    [200, '<html>challenge</html>', 'BLOCKED'],
    [200, 'not json', 'INVALID_RESPONSE'],
    [404, '{}', 'INVALID_RESPONSE'],
  ])('HTTP %i %s → %s', async (status, body, code) => {
    await expect(fetchJson(ctx(status, body), 'https://x.invalid')).rejects.toMatchObject({ code });
  });
  it('x-captcha-required header is BLOCKED', async () => {
    await expect(
      fetchJson(ctx(429, '{}', { 'x-captcha-required': 'true' }), 'https://x'),
    ).rejects.toMatchObject({
      code: 'BLOCKED',
    });
  });
  it('a network failure is NETWORK', async () => {
    const c = {
      ...ctx(200, ''),
      fetch: (async () => Promise.reject(new TypeError('fetch failed'))) as typeof fetch,
    };
    await expect(fetchJson(c, 'https://x')).rejects.toMatchObject({ code: 'NETWORK' });
  });
});

describe('registry & adapters', () => {
  const req: NormalizedSearchRequest = {
    transportType: 'TRAIN',
    origin: 'tehran',
    destination: 'kish',
    departureDate: '2026-12-08',
    passengers: { adults: 1, children: 0, infants: 0 },
    filters: {},
  };
  it('unmapped cities are UNSUPPORTED_ROUTE without any network call', async () => {
    let called = false;
    const ctx = {
      signal: new AbortController().signal,
      log: () => {},
      fetch: (async () => ((called = true), new Response('{}'))) as typeof fetch,
    };
    await expect(alibabaProvider.search(req, ctx)).rejects.toMatchObject({ code: 'UNSUPPORTED_ROUTE' });
    await expect(mrbilitProvider.search(req, ctx)).rejects.toMatchObject({ code: 'UNSUPPORTED_ROUTE' });
    expect(called).toBe(false);
  });
  it('blocked providers never search and are not registered as operational', async () => {
    const r = createRegistry();
    for (const slug of ['raja', 'flytoday']) {
      const p = r.get(slug)!;
      expect(['BLOCKED', 'UNSUPPORTED']).toContain(p.verification.status);
      await expect(
        p.search(req, { signal: new AbortController().signal, log: () => {}, fetch }),
      ).rejects.toMatchObject({
        code: 'BLOCKED',
      });
    }
  });
  it('the fixture provider exists only on request', () => {
    expect(createRegistry().get('test-fixture')).toBeUndefined();
    expect(createRegistry({ includeTestProviders: true }).get('test-fixture')).toBeDefined();
  });
  it('has at least one operational provider per transport type for Tehran–Mashhad', () => {
    const r = createRegistry();
    for (const t of ['TRAIN', 'FLIGHT', 'BUS'] as const) {
      const ok = r
        .forTransport(t)
        .filter((p) => p.verification.status === 'OPERATIONAL' && supportsRoute(p, t, 'tehran', 'mashhad'));
      expect(ok.length).toBeGreaterThan(0);
    }
  });
  it('builds Jalali booking dates', () => {
    expect(jalaliDash('2026-12-08')).toBe('1405-09-17');
    expect(jalaliDash('2027-03-01')).toBe('1405-12-10');
  });
});
