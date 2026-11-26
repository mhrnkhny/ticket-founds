import { ProviderError, type ProviderSearchResult, type TicketOption } from '@tm/contracts';
import { describe, expect, it } from 'vitest';
import {
  evaluateAvailability,
  evaluateError,
  isStale,
  matchOption,
  notificationFingerprint,
  passesFilters,
  stateFingerprint,
} from './availability';

const opt = (seats: number | null, o: Partial<TicketOption> = {}): TicketOption => ({
  key: o.key ?? `k${seats}`,
  departureTime: '2026-12-08T04:15:00.000Z', // 07:45 Tehran
  arrivalTime: null,
  carrier: null,
  serviceNumber: null,
  description: null,
  availableSeats: seats,
  seatsIsLowerBound: false,
  soldOut: seats === 0,
  price: { amount: 10_000_000, currency: 'IRR' },
  compartment: null,
  isCompartment: null,
  bookingUrl: null,
  ...o,
});
const res = (
  options: TicketOption[],
  outcome: ProviderSearchResult['outcome'] = 'RESULTS',
): ProviderSearchResult => ({
  outcome,
  options,
  searchUrl: null,
  observedAt: '2026-11-26T00:00:00Z',
  source: 'LIVE',
});
const six = { adults: 6, children: 0, infants: 0 };

describe('passenger matching', () => {
  it('six or more seats is a full match for six passengers', () => {
    expect(matchOption(opt(6), 6)).toBe('FULL');
    expect(matchOption(opt(87), 6)).toBe('FULL');
  });
  it('one to five seats is partial', () => {
    expect(matchOption(opt(1), 6)).toBe('PARTIAL');
    expect(matchOption(opt(5), 6)).toBe('PARTIAL');
  });
  it('zero is sold out only because the provider said so', () => {
    expect(matchOption(opt(0), 6)).toBe('SOLD_OUT');
    expect(matchOption(opt(null, { soldOut: true }), 6)).toBe('SOLD_OUT');
  });
  it('unknown seat count stays unknown', () => {
    expect(matchOption(opt(null), 6)).toBe('UNKNOWN_QUANTITY');
  });
  it('a capped count below the request is unknown, above it is full', () => {
    expect(matchOption(opt(4, { seatsIsLowerBound: true }), 6)).toBe('UNKNOWN_QUANTITY');
    expect(matchOption(opt(9, { seatsIsLowerBound: true }), 6)).toBe('FULL');
  });
  it('infants do not need seats, children do', () => {
    const e = evaluateAvailability(res([opt(5)]), { adults: 3, children: 2, infants: 2 }, {});
    expect(e.requiredSeats).toBe(5);
    expect(e.status).toBe('AVAILABLE');
  });
});

describe('evaluateAvailability', () => {
  it('reports AVAILABLE when any option fits the whole group', () => {
    const e = evaluateAvailability(res([opt(0), opt(4), opt(10)]), six, {});
    expect(e).toMatchObject({ status: 'AVAILABLE', bestSeats: 10, totalOptions: 3 });
    expect(e.options[0]!.availableSeats).toBe(10);
  });
  it('reports PARTIAL for 4 of 6 seats', () => {
    expect(evaluateAvailability(res([opt(4), opt(0)]), six, {})).toMatchObject({
      status: 'PARTIAL',
      bestSeats: 4,
    });
  });
  it('reports SOLD_OUT only when every option is explicitly sold out', () => {
    expect(evaluateAvailability(res([opt(0), opt(0, { key: 'b' })]), six, {}).status).toBe('SOLD_OUT');
  });
  it('never reports an empty response as sold out', () => {
    expect(evaluateAvailability(res([], 'NO_RESULTS'), six, {})).toMatchObject({
      status: 'UNKNOWN',
      reason: 'EMPTY_RESULT',
    });
  });
  it('keeps sales-not-opened separate', () => {
    expect(evaluateAvailability(res([], 'NOT_OPENED'), six, {}).status).toBe('NOT_OPENED');
  });
  it('unknown seat counts beat sold-out options', () => {
    expect(evaluateAvailability(res([opt(0), opt(null)]), six, {}).status).toBe('UNKNOWN');
  });
  it('options filtered away are not "sold out"', () => {
    const e = evaluateAvailability(res([opt(10)]), six, { priceMax: 1 });
    expect(e).toMatchObject({ status: 'UNKNOWN', reason: 'NO_MATCHING_OPTIONS' });
  });
  it('maps provider errors to provider statuses, never sold out', () => {
    expect(evaluateError(new ProviderError('TIMEOUT', 't'), six).status).toBe('PROVIDER_UNAVAILABLE');
    expect(evaluateError(new ProviderError('INVALID_RESPONSE', 'x'), six).status).toBe('PROVIDER_ERROR');
    expect(evaluateError(new ProviderError('BLOCKED', 'x'), six).status).toBe('PROVIDER_ERROR');
  });
});

describe('filters', () => {
  it('applies price range on known prices only', () => {
    expect(passesFilters(opt(1), { priceMax: 5_000_000 })).toBe(false);
    expect(passesFilters(opt(1, { price: null }), { priceMax: 5_000_000 })).toBe(true);
  });
  it('applies the departure time window in Tehran time', () => {
    expect(passesFilters(opt(1), { departureTimeFrom: '07:00', departureTimeTo: '08:00' })).toBe(true);
    expect(passesFilters(opt(1), { departureTimeFrom: '08:00' })).toBe(false);
  });
  it('wagon layout: "only compartments" never matches unknown or open-seat wagons', () => {
    expect(passesFilters(opt(1, { isCompartment: true }), { trainWagon: 'COMPARTMENT' })).toBe(true);
    expect(passesFilters(opt(1, { isCompartment: false }), { trainWagon: 'COMPARTMENT' })).toBe(false);
    expect(passesFilters(opt(1, { isCompartment: null }), { trainWagon: 'COMPARTMENT' })).toBe(false);
    expect(passesFilters(opt(1, { isCompartment: false }), { trainWagon: 'SALON' })).toBe(true);
    expect(passesFilters(opt(1, { isCompartment: null }), { trainWagon: 'ANY' })).toBe(true);
  });
  it('applies compartment only when the provider reported it', () => {
    expect(passesFilters(opt(1, { compartment: 'MEN' }), { trainCompartment: 'WOMEN' })).toBe(false);
    expect(passesFilters(opt(1, { compartment: 'WOMEN' }), { trainCompartment: 'WOMEN' })).toBe(true);
  });
});

describe('fingerprints', () => {
  const policy = { notifyPartial: false, partialMinSeats: 1 };
  it('state fingerprint changes when seats or price change', () => {
    const a = stateFingerprint(evaluateAvailability(res([opt(10)]), six, {}));
    const b = stateFingerprint(evaluateAvailability(res([opt(11)]), six, {}));
    expect(a).not.toBe(b);
  });
  it('notification fingerprint ignores fluctuation above the requested size', () => {
    const a = notificationFingerprint(evaluateAvailability(res([opt(87, { key: 'x' })]), six, {}), policy);
    const b = notificationFingerprint(evaluateAvailability(res([opt(85, { key: 'x' })]), six, {}), policy);
    expect(a).toBe(b);
    expect(a).not.toBeNull();
  });
  it('is null when nothing is notifiable, and partial counts only above the threshold', () => {
    const e = evaluateAvailability(res([opt(3)]), six, {});
    expect(notificationFingerprint(e, policy)).toBeNull();
    expect(notificationFingerprint(e, { notifyPartial: true, partialMinSeats: 4 })).toBeNull();
    expect(notificationFingerprint(e, { notifyPartial: true, partialMinSeats: 3 })).not.toBeNull();
  });
  it('a new option appearing changes the notification fingerprint', () => {
    const a = notificationFingerprint(evaluateAvailability(res([opt(9, { key: 'a' })]), six, {}), policy);
    const b = notificationFingerprint(
      evaluateAvailability(res([opt(9, { key: 'a' }), opt(9, { key: 'b' })]), six, {}),
      policy,
    );
    expect(a).not.toBe(b);
  });
});

describe('staleness', () => {
  it('marks old observations stale', () => {
    const now = new Date('2026-11-26T12:00:00Z');
    expect(isStale(new Date('2026-11-26T11:50:00Z'), 5, now)).toBe(false);
    expect(isStale(new Date('2026-11-26T11:30:00Z'), 5, now)).toBe(false);
    expect(isStale(new Date('2026-11-26T11:00:00Z'), 5, now)).toBe(true);
    expect(isStale(null, 5, now)).toBe(true);
  });
});
