import { ApiError, type IdParams, idOf, ok, route } from '@/lib/api';
import { db } from '@/lib/db';
import { registry } from '@/lib/registry';

/** Live reachability probe plus the stored reliability state. */
export const GET = route<IdParams>(async (_req, ctx) => {
  const provider = await db().provider.findUnique({
    where: { id: await idOf(ctx) },
    include: { health: { orderBy: { day: 'desc' }, take: 14 } },
  });
  if (!provider) throw new ApiError(404, 'NOT_FOUND', 'provider not found');
  const adapter = registry().get(provider.slug);
  const probe = adapter
    ? await adapter.healthCheck({ signal: AbortSignal.timeout(10_000), fetch, log: () => {} })
    : null;
  return ok({
    provider: {
      id: provider.id,
      slug: provider.slug,
      healthStatus: provider.healthStatus,
      enabled: provider.enabled,
      lastSuccessfulCheckAt: provider.lastSuccessfulCheckAt,
      lastErrorCode: provider.lastErrorCode,
      lastErrorMessage: provider.lastErrorMessage,
      consecutiveFailures: provider.consecutiveFailures,
      circuitOpenUntil: provider.circuitOpenUntil,
    },
    verification: adapter?.verification ?? null,
    probe,
    daily: provider.health,
  });
});
