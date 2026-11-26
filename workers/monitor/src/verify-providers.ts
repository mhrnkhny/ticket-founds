/**
 * Live end-to-end check of every provider adapter against the real websites.
 *   pnpm --filter @tm/worker verify-providers [--date=YYYY-MM-DD] [--from=tehran] [--to=mashhad] [--adults=6]
 * Prints a summary per provider × transport. Makes a handful of real requests; do not run in a loop.
 */
import {
  type NormalizedSearchRequest,
  type TransportType,
  addDays,
  tehranDate,
  toProviderError,
} from '@tm/contracts';
import { evaluateAvailability } from '@tm/monitoring/availability';
import { createRegistry, supportsRoute } from '@tm/providers';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const date = arg('date', addDays(tehranDate(new Date()), 12));
const origin = arg('from', 'tehran');
const destination = arg('to', 'mashhad');
const adults = Number(arg('adults', '6'));

let failures = 0;
for (const provider of createRegistry().all()) {
  for (const transportType of provider.capabilities.transportTypes as TransportType[]) {
    const label = `${provider.slug.padEnd(11)} ${transportType.padEnd(6)}`;
    if (provider.verification.status === 'BLOCKED' || provider.verification.status === 'UNSUPPORTED') {
      console.log(`${label} SKIP (${provider.verification.status})`);
      continue;
    }
    if (!supportsRoute(provider, transportType, origin, destination)) {
      console.log(`${label} SKIP (route not mapped)`);
      continue;
    }
    const req: NormalizedSearchRequest = {
      transportType,
      origin,
      destination,
      departureDate: date,
      passengers: { adults, children: 0, infants: 0 },
      filters: {},
    };
    const started = Date.now();
    try {
      const res = await provider.search(req, {
        signal: AbortSignal.timeout(provider.capabilities.timeoutMs),
        fetch,
        log: () => {},
      });
      const ev = evaluateAvailability(res, req.passengers, req.filters);
      const best = ev.options[0];
      console.log(
        `${label} OK  ${Date.now() - started}ms outcome=${res.outcome} options=${res.options.length} status=${ev.status}` +
          ` bestSeats=${ev.bestSeats ?? '-'} lowestPrice=${ev.lowestPrice ?? '-'}` +
          (best
            ? ` first=[${best.serviceNumber ?? ''} ${best.departureTime ?? ''} seats=${best.availableSeats} ${best.match}]`
            : ''),
      );
    } catch (e) {
      failures++;
      const err = toProviderError(e);
      console.log(`${label} FAIL ${Date.now() - started}ms ${err.code}: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}
process.exitCode = failures ? 1 : 0;
