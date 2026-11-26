import { ProviderError, type TicketProvider } from '@tm/contracts';
import { websiteHealthCheck } from '../health';

/**
 * Providers that were investigated but cannot be integrated legitimately right now.
 * They are listed so the dashboard shows *why*, but they never run a search: search() always fails with BLOCKED,
 * and they are seeded as disabled. Re-evaluate before enabling (see docs/PROVIDERS.md).
 */
function blocked(
  p: Omit<TicketProvider, 'search' | 'healthCheck' | 'capabilities'> & {
    transportTypes: TicketProvider['capabilities']['transportTypes'];
  },
): TicketProvider {
  return {
    ...p,
    capabilities: {
      transportTypes: p.transportTypes,
      reportsSeatCount: false,
      reportsPrice: false,
      reportsTrainCompartment: false,
      reportsWagonType: false,
      reportsSalesNotOpened: false,
      minRequestIntervalMs: 60_000,
      timeoutMs: 10_000,
      supportedCities: {},
    },
    healthCheck: (ctx) => websiteHealthCheck(ctx, p.website),
    async search() {
      throw new ProviderError('BLOCKED', p.verification.notes);
    },
  };
}

export const rajaProvider = blocked({
  slug: 'raja',
  name: 'رجا',
  website: 'https://www.raja.ir',
  integrationType: 'NONE',
  transportTypes: ['TRAIN'],
  verification: {
    status: 'BLOCKED',
    verifiedAt: '2026-11-26',
    notes:
      'All hostservice.raja.ir API calls returned HTTP 403 (ArvanCloud) from a non-Iranian IP, and search uses a browser-encrypted query gated by an image CAPTCHA. Not integrated: we do not bypass CAPTCHAs or access controls. Raja inventory is available through Ghasedak24 and MrBilit.',
  },
});

export const flytodayProvider = blocked({
  slug: 'flytoday',
  name: 'فلای‌تودی',
  website: 'https://www.flytoday.ir',
  integrationType: 'NONE',
  transportTypes: ['TRAIN', 'FLIGHT', 'BUS'],
  verification: {
    status: 'UNSUPPORTED',
    verifiedAt: '2026-11-26',
    notes:
      'flytoday.ir robots.txt disallows /api/ (the browser proxy used for search) and 429 responses redirect to a CAPTCHA page. The train search body could not be verified (HTTP 500 Err0000001). Not integrated; consider asking Flytoday for API access.',
  },
});
