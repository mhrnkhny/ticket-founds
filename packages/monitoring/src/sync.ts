import type { Db } from '@tm/database';
import type { ProviderRegistry } from '@tm/providers';

/**
 * Makes the providers table reflect the code registry. Only writes rows whose static facts changed, so it is
 * cheap to run on every worker start. Live health (circuit, failures, enabled flag) is owned by the DB and kept.
 * Blocked/unsupported providers are created disabled; the verified status from the adapter is the starting point.
 */
export async function syncProviders(db: Db, registry: ProviderRegistry): Promise<number> {
  const existing = new Map((await db.provider.findMany()).map((p) => [p.slug, p]));
  let writes = 0;
  for (const p of registry.all()) {
    const isTest = p.slug === 'test-fixture';
    const data = {
      name: p.name,
      website: p.website,
      description: p.verification.notes,
      verificationNotes: p.verification.notes,
      supportedTransportTypes: p.capabilities.transportTypes,
      integrationType: p.integrationType,
      isTestProvider: isTest,
    };
    const cur = existing.get(p.slug);
    const unusable = p.verification.status === 'BLOCKED' || p.verification.status === 'UNSUPPORTED';
    if (!cur) {
      await db.provider.create({
        data: { slug: p.slug, ...data, enabled: !unusable, healthStatus: p.verification.status },
      });
      writes++;
      continue;
    }
    const changed =
      cur.name !== data.name ||
      cur.website !== data.website ||
      cur.verificationNotes !== data.verificationNotes ||
      cur.integrationType !== data.integrationType ||
      cur.isTestProvider !== isTest ||
      cur.supportedTransportTypes.join() !== data.supportedTransportTypes.join() ||
      (unusable && cur.healthStatus !== p.verification.status);
    if (changed) {
      await db.provider.update({
        where: { slug: p.slug },
        // A provider whose adapter is now blocked must stop running even if it was enabled before.
        data: { ...data, ...(unusable ? { healthStatus: p.verification.status, enabled: false } : {}) },
      });
      writes++;
    }
  }
  return writes;
}
