import { describe, expect, it } from 'vitest';
import { addDays, endOfTehranDay, tehranDate, tehranTime, toJalali } from './time';
import { monitoringRequestShape, refineMonitoringRequest } from './schemas';

const NOW = new Date('2026-11-26T09:00:00Z');
/** The master use case: 6 adults, Tehran → Mashhad by train. */
const baseValid = {
  transportType: 'TRAIN',
  origin: 'tehran',
  destination: 'mashhad',
  departureDate: '2026-12-08',
  passengers: { adults: 6, children: 0, infants: 0 },
  providerSlugs: ['mrbilit'],
  checkIntervalMinutes: 5,
  filters: {},
  notifications: { notifyPartial: false, partialMinSeats: 1, notifyProviderErrors: false },
};
/** Issue paths when validated "as of" NOW, so the date rules do not depend on the real clock. */
const issues = (input: unknown) => {
  const r = monitoringRequestShape
    .superRefine((v, ctx) => refineMonitoringRequest(v, ctx, NOW))
    .safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('monitoring request validation', () => {
  it('accepts the primary use case', () => {
    expect(issues(baseValid)).toEqual([]);
  });
  it('rejects same origin and destination', () => {
    expect(issues({ ...baseValid, destination: 'tehran' })).toContain('destination');
  });
  it('rejects a city without that transport (Kish by train)', () => {
    expect(issues({ ...baseValid, destination: 'kish' })).toContain('destination');
  });
  it('rejects past dates and return before departure', () => {
    expect(issues({ ...baseValid, departureDate: '2026-11-20' })).toContain('departureDate');
    expect(issues({ ...baseValid, returnDate: '2026-12-01' })).toContain('returnDate');
  });
  it('limits passengers: max 9 seated, infants ≤ adults, adults ≥ 1', () => {
    expect(issues({ ...baseValid, passengers: { adults: 6, children: 4, infants: 0 } })).toContain(
      'passengers.children',
    );
    expect(issues({ ...baseValid, passengers: { adults: 1, children: 0, infants: 2 } })).toContain(
      'passengers.infants',
    );
    expect(issues({ ...baseValid, passengers: { adults: 0, children: 1, infants: 0 } })).toContain(
      'passengers.adults',
    );
  });
  it('only allows supported check intervals', () => {
    expect(issues({ ...baseValid, checkIntervalMinutes: 1 })).toContain('checkIntervalMinutes');
  });
  it('rejects train compartment filter on other transports', () => {
    expect(issues({ ...baseValid, transportType: 'BUS', filters: { trainCompartment: 'WOMEN' } })).toContain(
      'filters.trainCompartment',
    );
  });
});

describe('time helpers', () => {
  it('uses Tehran calendar days', () => {
    expect(tehranDate(new Date('2026-11-26T21:00:00Z'))).toBe('2026-11-27'); // 00:30 Tehran
    expect(tehranTime(new Date('2026-12-08T04:15:00Z'))).toBe('07:45');
    expect(endOfTehranDay('2026-12-08').toISOString()).toBe('2026-12-08T20:29:59.999Z');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('converts to Jalali', () => {
    expect(toJalali('2026-12-08')).toEqual({ year: 1405, month: 9, day: 17 });
    expect(toJalali('2026-03-21')).toEqual({ year: 1405, month: 1, day: 1 });
  });
});
