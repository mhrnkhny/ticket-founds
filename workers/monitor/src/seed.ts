/**
 * Seed / bootstrap data.
 *   pnpm db:seed            providers from the code registry + default settings (safe in production)
 *   pnpm db:seed --demo     also a real Tehran→Mashhad train request for the first admin (development)
 * No fabricated availability is ever seeded: the demo request is checked against real providers.
 */
import { createLogger } from '@tm/config';
import { DEFAULT_APP_SETTINGS, addDays, tehranDate } from '@tm/contracts';
import { createDb } from '@tm/database';
import { createMonitoringRequest, syncProviders } from '@tm/monitoring';
import { createRegistry } from '@tm/providers';
import { loadLocalEnv } from './env';

loadLocalEnv();
const log = createLogger('info', { app: 'seed' });
const db = createDb({ max: 2 });
const registry = createRegistry({ includeTestProviders: process.env.ENABLE_TEST_PROVIDERS === 'true' });

try {
  const writes = await syncProviders(db, registry);
  await db.appSetting.upsert({
    where: { key: 'app' },
    create: { key: 'app', value: DEFAULT_APP_SETTINGS },
    update: {},
  });
  log.info('providers and default settings seeded', { providerWrites: writes });

  if (process.argv.includes('--demo')) {
    const admin = await db.user.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!admin) {
      log.warn('no administrator yet: open /setup first, then re-run with --demo');
    } else if (!(await db.monitoringRequest.count({ where: { userId: admin.id } }))) {
      const r = await createMonitoringRequest(db, registry, admin.id, {
        title: 'نمونه: قطار تهران به مشهد (۶ نفر)',
        transportType: 'TRAIN',
        origin: 'tehran',
        destination: 'mashhad',
        departureDate: addDays(tehranDate(new Date()), 12),
        passengers: { adults: 6, children: 0, infants: 0 },
        providerSlugs: ['alibaba', 'mrbilit', 'ghasedak24'],
        checkIntervalMinutes: 5,
        filters: {},
        notifications: { notifyPartial: false, partialMinSeats: 1, notifyProviderErrors: false },
      });
      log.info('demo monitoring request created', { id: r.id });
    }
  }
} finally {
  await db.$disconnect();
}
