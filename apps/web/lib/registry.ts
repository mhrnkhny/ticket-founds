import { type ProviderRegistry, createRegistry } from '@tm/providers';
import { env } from './env';

let cached: ProviderRegistry | undefined;

export function registry(): ProviderRegistry {
  cached ??= createRegistry({ includeTestProviders: env().ENABLE_TEST_PROVIDERS });
  return cached;
}
