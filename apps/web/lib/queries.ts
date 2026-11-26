import type { AvailabilityStatus, RequestStatus, TransportType } from '@tm/contracts';
import { type Prisma, storageReport } from '@tm/database';
import { getAppSettings, getTelegramChatId } from '@tm/monitoring';
import { db } from './db';
import { env } from './env';

const DAY = 24 * 60 * 60_000;

export function pageMeta(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

// ───────────── Overview ─────────────

export async function overview(userId: string) {
  const since = new Date(Date.now() - DAY);
  const mine = { request: { userId } };
  const [total, active, withCapacity, ok24, failed24, lastRun, providers, recentNotifications] =
    await Promise.all([
      db().monitoringRequest.count({ where: { userId } }),
      db().monitoringRequest.count({ where: { userId, status: 'ACTIVE' } }),
      db().monitoringRequest.count({ where: { userId, latestStatus: { in: ['AVAILABLE', 'PARTIAL'] } } }),
      db().searchExecution.count({ where: { ...mine, status: 'SUCCEEDED', startedAt: { gte: since } } }),
      db().searchExecution.count({ where: { ...mine, status: 'FAILED', startedAt: { gte: since } } }),
      db().workerRun.findFirst({ orderBy: { startedAt: 'desc' } }),
      db().provider.findMany({ orderBy: [{ enabled: 'desc' }, { name: 'asc' }] }),
      db().notification.findMany({
        where: { OR: [{ request: { userId } }, { requestId: null }] },
        orderBy: { createdAt: 'desc' },
        take: 6,
        include: { request: { select: { title: true } }, provider: { select: { name: true } } },
      }),
    ]);
  return { total, active, withCapacity, ok24, failed24, lastRun, providers, recentNotifications };
}

// ───────────── Requests ─────────────

export async function listRequests(
  userId: string,
  q: {
    page: number;
    pageSize: number;
    q?: string | undefined;
    transportType?: TransportType | undefined;
    status?: RequestStatus | undefined;
  },
) {
  const where: Prisma.MonitoringRequestWhereInput = {
    userId,
    ...(q.transportType ? { transportType: q.transportType } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.q
      ? {
          OR: [
            { title: { contains: q.q, mode: 'insensitive' } },
            { origin: { contains: q.q, mode: 'insensitive' } },
            { destination: { contains: q.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    db().monitoringRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: {
        targets: {
          select: {
            nextCheckAt: true,
            lastCheckedAt: true,
            provider: { select: { name: true, slug: true } },
          },
        },
      },
    }),
    db().monitoringRequest.count({ where }),
  ]);
  return { items, meta: pageMeta(q.page, q.pageSize, total) };
}

export async function requestDetail(userId: string, id: string) {
  const request = await db().monitoringRequest.findFirst({
    where: { id, userId },
    include: { targets: { include: { provider: true }, orderBy: [{ leg: 'asc' }, { createdAt: 'asc' }] } },
  });
  if (!request) return null;
  const [executions, snapshots, notifications] = await Promise.all([
    db().searchExecution.findMany({
      where: { requestId: id },
      orderBy: { startedAt: 'desc' },
      take: 50,
      include: { provider: { select: { name: true } } },
    }),
    db().availabilitySnapshot.findMany({
      where: { requestId: id },
      orderBy: { observedAt: 'desc' },
      take: 50,
      include: { provider: { select: { name: true } } },
    }),
    db().notification.findMany({ where: { requestId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
  ]);
  return { request, executions, snapshots, notifications };
}

// ───────────── Providers ─────────────

export async function providersWithMetrics() {
  const since = new Date(Date.now() - 7 * DAY);
  const [providers, health, targets] = await Promise.all([
    db().provider.findMany({ orderBy: [{ enabled: 'desc' }, { name: 'asc' }] }),
    db().providerHealth.groupBy({
      by: ['providerId'],
      where: { day: { gte: since } },
      _sum: {
        successCount: true,
        failureCount: true,
        timeoutCount: true,
        blockedCount: true,
        totalDurationMs: true,
      },
    }),
    db().monitoringProvider.groupBy({ by: ['providerId'], _count: { _all: true } }),
  ]);
  return providers.map((p) => {
    const h = health.find((x) => x.providerId === p.id)?._sum;
    const ok = h?.successCount ?? 0;
    const bad = h?.failureCount ?? 0;
    return {
      ...p,
      metrics7d: {
        checks: ok + bad,
        successRate: ok + bad ? ok / (ok + bad) : null,
        avgDurationMs: ok + bad ? Math.round((h?.totalDurationMs ?? 0) / (ok + bad)) : null,
        timeouts: h?.timeoutCount ?? 0,
        blocked: h?.blockedCount ?? 0,
      },
      targetCount: targets.find((t) => t.providerId === p.id)?._count._all ?? 0,
    };
  });
}

// ───────────── History ─────────────

export async function listAvailability(
  userId: string,
  q: {
    page: number;
    pageSize: number;
    requestId?: string | undefined;
    providerSlug?: string | undefined;
    status?: AvailabilityStatus | undefined;
  },
) {
  const where: Prisma.AvailabilitySnapshotWhereInput = {
    request: { userId },
    ...(q.requestId ? { requestId: q.requestId } : {}),
    ...(q.providerSlug ? { provider: { slug: q.providerSlug } } : {}),
    ...(q.status ? { status: q.status } : {}),
  };
  const [items, total] = await Promise.all([
    db().availabilitySnapshot.findMany({
      where,
      orderBy: { observedAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: {
        request: { select: { title: true, checkIntervalMinutes: true } },
        provider: { select: { name: true } },
        target: { select: { lastFingerprint: true, lastObservedAt: true } },
      },
    }),
    db().availabilitySnapshot.count({ where }),
  ]);
  return { items, meta: pageMeta(q.page, q.pageSize, total) };
}

export async function listNotifications(
  userId: string,
  q: {
    page: number;
    pageSize: number;
    requestId?: string | undefined;
    status?: 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'CANCELLED' | undefined;
  },
) {
  const where: Prisma.NotificationWhereInput = {
    OR: [{ request: { userId } }, { requestId: null }],
    ...(q.requestId ? { requestId: q.requestId } : {}),
    ...(q.status ? { deliveryStatus: q.status } : {}),
  };
  const [items, total] = await Promise.all([
    db().notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: { request: { select: { title: true } }, provider: { select: { name: true } } },
    }),
    db().notification.count({ where }),
  ]);
  return { items, meta: pageMeta(q.page, q.pageSize, total) };
}

// ───────────── System health ─────────────

/** A scheduled run is "delayed" when GitHub started it more than 10 minutes after its cron slot. */
const DELAYED_MS = 10 * 60_000;
/** Gap between consecutive scheduled runs that means runs were skipped or the schedule is disabled. */
const MISSED_GAP_MS = 35 * 60_000; // schedule is every 15 min

export async function systemHealth() {
  const started = Date.now();
  let dbOk = true;
  try {
    await db().$queryRaw`SELECT 1`;
  } catch {
    dbOk = false;
  }
  const dbLatencyMs = Date.now() - started;
  if (!dbOk) return { dbOk, dbLatencyMs } as const;

  const [runs, providers, pendingOutbox, failedOutbox, storage, settings, chatId, staleTargets] =
    await Promise.all([
      db().workerRun.findMany({ orderBy: { startedAt: 'desc' }, take: 30 }),
      db().provider.findMany({ orderBy: { name: 'asc' } }),
      db().notification.count({ where: { deliveryStatus: { in: ['PENDING', 'SENDING'] } } }),
      db().notification.count({ where: { deliveryStatus: 'FAILED' } }),
      storageReport(db()).catch(() => null),
      getAppSettings(db()),
      getTelegramChatId(db()),
      db().monitoringProvider.count({
        where: { request: { status: 'ACTIVE' }, nextCheckAt: { lt: new Date(Date.now() - 45 * 60_000) } },
      }),
    ]);
  const scheduled = runs.filter((r) => r.trigger === 'SCHEDULED');
  const gaps = scheduled
    .slice(0, -1)
    .map((r, i) => r.startedAt.getTime() - scheduled[i + 1]!.startedAt.getTime());
  const lastRun = runs[0] ?? null;
  const lastScheduled = scheduled[0] ?? null;
  return {
    dbOk,
    dbLatencyMs,
    runs,
    lastRun,
    lastScheduled,
    minutesSinceLastRun: lastRun ? Math.round((Date.now() - lastRun.startedAt.getTime()) / 60_000) : null,
    delayedRuns: scheduled.filter((r) => (r.delayMs ?? 0) > DELAYED_MS).length,
    missedGaps: gaps.filter((g) => g > MISSED_GAP_MS).length,
    maxGapMinutes: gaps.length ? Math.round(Math.max(...gaps) / 60_000) : null,
    providers,
    pendingOutbox,
    failedOutbox,
    overdueTargets: staleTargets,
    storage,
    settings,
    telegram: {
      tokenConfigured: !!env().TELEGRAM_BOT_TOKEN,
      chatId: chatId ?? env().TELEGRAM_CHAT_ID ?? null,
    },
  } as const;
}
