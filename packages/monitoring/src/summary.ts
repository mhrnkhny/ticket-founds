import { type AppSettings, tehranDate, tehranTime } from '@tm/contracts';
import type { Db } from '@tm/database';
import { formatDailySummary } from '@tm/notifications';

const DAY = 24 * 60 * 60_000;

/**
 * Queues today's summary once the configured Tehran hour has passed. The dedupe key is the Tehran date, so any
 * number of worker runs (or overlapping runs) produce exactly one summary per day.
 */
export async function maybeEnqueueDailySummary(db: Db, s: AppSettings, now: Date): Promise<boolean> {
  if (!s.dailySummary) return false;
  if (Number(tehranTime(now).slice(0, 2)) < s.dailySummaryHour) return false;
  const day = tehranDate(now);
  const dedupeKey = `daily-summary:${day}`;
  if (await db.notification.findUnique({ where: { dedupeKey }, select: { id: true } })) return false;

  const since = new Date(now.getTime() - DAY);
  const [runs, lastRun, checksOk, checksFailed, alertsSent, requests, troubled] = await Promise.all([
    db.workerRun.count({ where: { startedAt: { gte: since } } }),
    db.workerRun.findFirst({ orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    db.searchExecution.count({ where: { startedAt: { gte: since }, status: 'SUCCEEDED' } }),
    db.searchExecution.count({ where: { startedAt: { gte: since }, status: 'FAILED' } }),
    db.notification.count({ where: { createdAt: { gte: since }, type: { in: ['AVAILABLE', 'PARTIAL'] } } }),
    db.monitoringRequest.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { departureDate: 'asc' },
      select: {
        transportType: true,
        origin: true,
        destination: true,
        departureDate: true,
        latestStatus: true,
        snapshots: { orderBy: { observedAt: 'desc' }, take: 1, select: { observedAt: true } },
      },
    }),
    db.provider.findMany({
      where: { enabled: true, consecutiveFailures: { gt: 0 } },
      select: { name: true, consecutiveFailures: true },
    }),
  ]);

  const message = formatDailySummary({
    date: day,
    runs,
    lastRunAt: lastRun?.startedAt ?? null,
    checksOk,
    checksFailed,
    alertsSent,
    requests: requests.map((r) => ({
      transportType: r.transportType,
      origin: r.origin,
      destination: r.destination,
      departureDate: r.departureDate.toISOString().slice(0, 10),
      status: r.latestStatus,
      lastChangeAt: r.snapshots[0]?.observedAt ?? null,
    })),
    troubledProviders: troubled.map((p) => ({ name: p.name, failures: p.consecutiveFailures })),
  });
  const res = await db.notification.createMany({
    data: [{ dedupeKey, type: 'DAILY_SUMMARY', message }],
    skipDuplicates: true,
  });
  return res.count === 1;
}
