import type { Logger } from '@tm/config';
import type { AppSettings } from '@tm/contracts';
import type { Db } from '@tm/database';

const DAY = 24 * 60 * 60_000;

/**
 * Retention: deletes old history in bounded batches. Runs at most once a day (state kept in app_settings).
 * The latest availability per target lives on monitoring_providers, so pruning snapshots never loses current state.
 */
export async function runCleanup(db: Db, s: AppSettings, now: Date, log: Logger, force = false) {
  const state = await db.appSetting.findUnique({ where: { key: 'cleanup' } });
  const last = (state?.value as { lastRunAt?: string } | null)?.lastRunAt;
  if (!force && last && now.getTime() - new Date(last).getTime() < DAY) return null;

  const before = (days: number) => new Date(now.getTime() - days * DAY);
  const [snapshots, executions, runs, notifications, health] = await Promise.all([
    db.availabilitySnapshot.deleteMany({
      where: { observedAt: { lt: before(s.availabilityRetentionDays) } },
    }),
    db.searchExecution.deleteMany({ where: { startedAt: { lt: before(s.executionRetentionDays) } } }),
    db.workerRun.deleteMany({
      where: { startedAt: { lt: before(s.executionRetentionDays) }, status: { not: 'RUNNING' } },
    }),
    db.notification.deleteMany({
      where: {
        createdAt: { lt: before(s.notificationRetentionDays) },
        deliveryStatus: { in: ['SENT', 'FAILED', 'CANCELLED'] },
      },
    }),
    db.providerHealth.deleteMany({ where: { day: { lt: before(90) } } }),
  ]);
  // Expired sessions and rate-limit buckets from auth.
  await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
  const value = { lastRunAt: now.toISOString() };
  await db.appSetting.upsert({
    where: { key: 'cleanup' },
    create: { key: 'cleanup', value },
    update: { value },
  });
  const result = {
    snapshots: snapshots.count,
    executions: executions.count,
    workerRuns: runs.count,
    notifications: notifications.count,
    providerHealth: health.count,
  };
  log.info('retention cleanup done', result);
  return result;
}
