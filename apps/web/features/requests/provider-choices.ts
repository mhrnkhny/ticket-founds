import { PROVIDER_STATUS_LABELS } from '@tm/contracts';
import { db } from '@/lib/db';
import { registry } from '@/lib/registry';
import type { ProviderChoice } from './request-form';

/** Providers as the form needs them: DB state (enabled/health) + adapter capabilities. */
export async function providerChoices(): Promise<ProviderChoice[]> {
  const rows = await db().provider.findMany({ orderBy: { name: 'asc' } });
  return rows.flatMap((row) => {
    const a = registry().get(row.slug);
    if (!a) return [];
    const blocked = a.verification.status === 'BLOCKED' || a.verification.status === 'UNSUPPORTED';
    return [
      {
        slug: row.slug,
        name: row.name,
        usable: row.enabled && !blocked,
        reason: blocked ? PROVIDER_STATUS_LABELS[a.verification.status] : row.enabled ? null : 'غیرفعال',
        transportTypes: a.capabilities.transportTypes,
        supportedCities: Object.fromEntries(
          Object.entries(a.capabilities.supportedCities).map(([k, v]) => [k, [...(v ?? [])]]),
        ),
        reportsTrainCompartment: a.capabilities.reportsTrainCompartment,
        reportsWagonType: a.capabilities.reportsWagonType,
      },
    ];
  });
}
