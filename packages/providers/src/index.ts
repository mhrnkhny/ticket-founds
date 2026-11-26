import type { TicketProvider, TransportType } from '@tm/contracts';
import { alibabaProvider } from './adapters/alibaba';
import { flytodayProvider, rajaProvider } from './adapters/blocked';
import { ghasedak24Provider } from './adapters/ghasedak24';
import { mrbilitProvider } from './adapters/mrbilit';
import { safar724Provider } from './adapters/safar724';
import { fixtureProvider } from './testing';

export {
  alibabaProvider,
  mrbilitProvider,
  ghasedak24Provider,
  safar724Provider,
  rajaProvider,
  flytodayProvider,
};
export { fixtureProvider };
export * from './http';
export * from './codes';

/** Registry: the core engine only ever talks to providers through this, never to a concrete adapter. */
export interface ProviderRegistry {
  get(slug: string): TicketProvider | undefined;
  all(): TicketProvider[];
  forTransport(t: TransportType): TicketProvider[];
}

export function createRegistry(opts: { includeTestProviders?: boolean } = {}): ProviderRegistry {
  const list: TicketProvider[] = [
    alibabaProvider,
    mrbilitProvider,
    ghasedak24Provider,
    safar724Provider,
    rajaProvider,
    flytodayProvider,
    ...(opts.includeTestProviders ? [fixtureProvider] : []),
  ];
  const bySlug = new Map(list.map((p) => [p.slug, p]));
  return {
    get: (slug) => bySlug.get(slug),
    all: () => [...list],
    forTransport: (t) => list.filter((p) => p.capabilities.transportTypes.includes(t)),
  };
}

/** Can this provider search this route at all (both cities mapped)? */
export function supportsRoute(
  p: TicketProvider,
  t: TransportType,
  origin: string,
  destination: string,
): boolean {
  const cities = p.capabilities.supportedCities[t];
  return !!cities && cities.includes(origin) && cities.includes(destination);
}
