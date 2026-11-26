import { type TicketProvider, CITIES } from '@tm/contracts';

/**
 * TEST-ONLY provider. Returns deterministic, clearly-labelled FIXTURE data (source: 'FIXTURE'):
 * one train/flight/bus with exactly 4 free seats and one sold-out option, so a 6-passenger request is PARTIAL
 * and a ≤4-passenger request is AVAILABLE. Registered only when ENABLE_TEST_PROVIDERS=true, which the
 * environment validation refuses on Vercel production. Notifications from fixture data are marked as test data.
 */
export const fixtureProvider: TicketProvider = {
  slug: 'test-fixture',
  name: 'ارائه‌دهنده آزمایشی (داده ساختگی)',
  website: 'https://example.invalid',
  integrationType: 'NONE',
  verification: {
    status: 'UNTESTED',
    verifiedAt: null,
    notes: 'Fixture data for automated tests. Never real.',
  },
  capabilities: {
    transportTypes: ['TRAIN', 'FLIGHT', 'BUS'],
    reportsSeatCount: true,
    reportsPrice: true,
    reportsTrainCompartment: false,
    reportsWagonType: false,
    reportsSalesNotOpened: false,
    minRequestIntervalMs: 0,
    timeoutMs: 5_000,
    supportedCities: {
      TRAIN: CITIES.map((c) => c.id),
      FLIGHT: CITIES.map((c) => c.id),
      BUS: CITIES.map((c) => c.id),
    },
  },
  async healthCheck() {
    return { ok: true, latencyMs: 0, message: 'fixture', checkedAt: new Date().toISOString() };
  },
  async search(req) {
    const dep = `${req.departureDate}T08:00:00+03:30`;
    const common = {
      departureTime: new Date(dep).toISOString(),
      arrivalTime: null,
      carrier: 'FIXTURE',
      seatsIsLowerBound: false,
      compartment: null,
      isCompartment: null,
      bookingUrl: null,
    };
    return {
      outcome: 'RESULTS',
      source: 'FIXTURE',
      searchUrl: null,
      observedAt: new Date().toISOString(),
      options: [
        {
          ...common,
          key: 'FX-1',
          serviceNumber: 'FX-1',
          description: 'fixture: 4 seats',
          availableSeats: 4,
          soldOut: false,
          price: { amount: 10_000_000, currency: 'IRR' },
        },
        {
          ...common,
          key: 'FX-2',
          serviceNumber: 'FX-2',
          description: 'fixture: sold out',
          availableSeats: 0,
          soldOut: true,
          price: null,
        },
      ],
    };
  },
};
