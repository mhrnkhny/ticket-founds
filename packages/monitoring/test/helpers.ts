import path from 'node:path';
import { createLogger } from '@tm/config';
import {
  CITIES,
  type NormalizedSearchRequest,
  type ProviderSearchResult,
  type TicketOption,
  type TicketProvider,
  addDays,
  tehranDate,
} from '@tm/contracts';
import { type Db, createDb } from '@tm/database';
import type { TelegramClient } from '@tm/notifications';
import type { ProviderRegistry } from '@tm/providers';
import { createMonitoringRequest, syncProviders } from '../src';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* CI provides env vars */
}

export function testDb(): Db {
  return createDb({ url: process.env.TEST_DATABASE_URL, max: 8 });
}

export async function resetDb(db: Db) {
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
}

export const silentLog = createLogger('error', {}, () => {});

export type SearchFn = (
  req: NormalizedSearchRequest,
  call: number,
) => Promise<ProviderSearchResult> | ProviderSearchResult;

/** A scripted provider for tests. Results are marked FIXTURE-free LIVE on purpose to exercise the real alert path. */
export function stubProvider(slug: string, fn: SearchFn, opts: Partial<TicketProvider['capabilities']> = {}) {
  let calls = 0;
  const all = CITIES.map((c) => c.id);
  const provider: TicketProvider = {
    slug,
    name: `Stub ${slug}`,
    website: 'https://example.invalid',
    integrationType: 'WEBSITE_API',
    verification: { status: 'OPERATIONAL', verifiedAt: null, notes: 'test stub' },
    capabilities: {
      transportTypes: ['TRAIN', 'FLIGHT', 'BUS'],
      reportsSeatCount: true,
      reportsPrice: true,
      reportsTrainCompartment: false,
      reportsWagonType: true,
      reportsSalesNotOpened: true,
      minRequestIntervalMs: 0,
      timeoutMs: 2_000,
      supportedCities: { TRAIN: all, FLIGHT: all, BUS: all },
      ...opts,
    },
    healthCheck: async () => ({ ok: true, latencyMs: 0, message: null, checkedAt: new Date().toISOString() }),
    search: async (req) => fn(req, ++calls),
  };
  return { provider, calls: () => calls };
}

export function registryOf(...providers: TicketProvider[]): ProviderRegistry {
  return {
    get: (s) => providers.find((p) => p.slug === s),
    all: () => providers,
    forTransport: (t) => providers.filter((p) => p.capabilities.transportTypes.includes(t)),
  };
}

export function option(seats: number | null, extra: Partial<TicketOption> = {}): TicketOption {
  return {
    key: `T-${extra.serviceNumber ?? '370'}`,
    departureTime: '2026-12-08T04:15:00.000Z',
    arrivalTime: null,
    carrier: 'رجا',
    serviceNumber: '370',
    description: null,
    availableSeats: seats,
    seatsIsLowerBound: false,
    soldOut: seats === 0,
    price: { amount: 9_150_500, currency: 'IRR' },
    compartment: null,
    isCompartment: false,
    bookingUrl: 'https://example.invalid/book',
    ...extra,
  };
}

export function result(
  options: TicketOption[],
  outcome: ProviderSearchResult['outcome'] = 'RESULTS',
): ProviderSearchResult {
  return {
    outcome,
    options,
    searchUrl: 'https://example.invalid/search',
    observedAt: new Date().toISOString(),
    source: 'LIVE',
  };
}

export async function seedUser(db: Db, id = 'user-1') {
  return db.user.create({ data: { id, name: 'Admin', email: `${id}@example.test` } });
}

export async function seedRequest(
  db: Db,
  registry: ProviderRegistry,
  overrides: Record<string, unknown> = {},
  userId = 'user-1',
) {
  await syncProviders(db, registry);
  return createMonitoringRequest(db, registry, userId, {
    transportType: 'TRAIN',
    origin: 'tehran',
    destination: 'mashhad',
    departureDate: addDays(tehranDate(new Date()), 10),
    passengers: { adults: 6, children: 0, infants: 0 },
    providerSlugs: registry.all().map((p) => p.slug),
    checkIntervalMinutes: 5,
    filters: {},
    notifications: { notifyPartial: false, partialMinSeats: 1, notifyProviderErrors: true },
    ...overrides,
  });
}

/** Records Telegram calls; behaviour scripted per call. */
export function fakeTelegram(behaviour: (n: number) => 'ok' | Error = () => 'ok') {
  const sent: { chatId: string; html: string; buttons: unknown }[] = [];
  let n = 0;
  const client: TelegramClient = {
    getMe: async () => ({ id: 1, username: 'test_bot' }),
    async sendMessage(chatId, html, buttons) {
      const b = behaviour(++n);
      if (b instanceof Error) throw b;
      sent.push({ chatId, html, buttons: buttons ?? null });
      return { messageId: n };
    },
    recentChats: async () => [],
  };
  return { client, sent };
}

/** Makes every target due now (simulates the passage of time between runs). */
export async function makeDue(db: Db) {
  await db.monitoringProvider.updateMany({ data: { nextCheckAt: new Date(Date.now() - 1000) } });
}
