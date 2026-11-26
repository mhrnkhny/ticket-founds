import { createHash, randomUUID } from 'node:crypto';
import type { Logger } from '@tm/config';
import {
  type AvailabilityStatus,
  type NormalizedSearchRequest,
  ProviderError,
  type ProviderSearchResult,
  type SearchFilters,
  type TicketProvider,
  toProviderError,
} from '@tm/contracts';
import type { Db, MonitoringProvider, MonitoringRequest, Provider, WorkerTrigger } from '@tm/database';
import {
  type TelegramClient,
  availabilityButtons,
  dispatchOutbox,
  formatAvailabilityMessage,
  formatProviderErrorMessage,
  formatWorkerHealthMessage,
  reconcileOutbox,
} from '@tm/notifications';
import type { ProviderRegistry } from '@tm/providers';
import {
  type AvailabilityEvaluation,
  evaluateAvailability,
  evaluateError,
  isPositive,
  notifiableOptions,
  notificationFingerprint,
  stateFingerprint,
} from './availability';
import { runCleanup } from './cleanup';
import { isAutoTitle } from './requests';
import { maybeEnqueueDailySummary } from './summary';
import {
  CIRCUIT,
  MinIntervalLimiter,
  RetryBudget,
  circuitAllows,
  circuitCooldownMs,
  mapWithConcurrency,
  withRetry,
  withTimeout,
} from './reliability';
import { latestCronSlot, nextCheckAfterFailure, nextCheckAfterSuccess } from './scheduling';
import { getAppSettings } from './settings';

export interface EngineDeps {
  db: Db;
  registry: ProviderRegistry;
  log: Logger;
  telegram: TelegramClient | null;
  envChatId?: string | undefined;
  fetch?: typeof fetch;
  now?: () => Date;
  random?: () => number;
}

export interface RunOptions {
  trigger: WorkerTrigger;
  maxConcurrency?: number;
  maxRetries?: number;
  /** Hard deadline for the whole cycle. No new target is claimed after it. */
  cycleTimeoutMs?: number;
  maxTargets?: number;
  githubRunId?: string | undefined;
  /** github.event.schedule, used to compute the scheduled slot and the start delay. */
  scheduleCron?: string | undefined;
  /** Manual check: only these targets, ignoring nextCheckAt. */
  only?: { requestId: string; providerId?: string | undefined };
  signal?: AbortSignal;
  /** Re-check before notifying about new availability (default true). */
  verifyBeforeNotify?: boolean;
  runCleanup?: boolean;
  /** Inter-request delay used by verification; injectable for tests. */
  verifyDelayMs?: number;
}

export type RunStatus = 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'TIMED_OUT' | 'INTERRUPTED';

export interface RunSummary {
  runId: string;
  status: RunStatus;
  processedRequests: number;
  successfulChecks: number;
  failedChecks: number;
  skippedChecks: number;
  notificationsSent: number;
  durationMs: number;
}

type Target = MonitoringProvider & { request: MonitoringRequest; provider: Provider };

const STALE_RUN_MS = 10 * 60_000;
const LEASE_MS = 5 * 60_000;
const PROVIDER_ERROR_ALERT_AFTER = 3;
const WORKER_GAP_ALERT_MS = 60 * 60_000; // 4× the 15-minute schedule

const STATUS_RANK: Record<AvailabilityStatus, number> = {
  AVAILABLE: 0,
  PARTIAL: 1,
  UNKNOWN: 2,
  NOT_OPENED: 3,
  SOLD_OUT: 4,
  PROVIDER_UNAVAILABLE: 5,
  PROVIDER_ERROR: 6,
};

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 40);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export function buildSearchRequest(t: Target): NormalizedSearchRequest {
  const r = t.request;
  const isReturn = t.leg === 'RETURN' && r.returnDate;
  return {
    transportType: r.transportType,
    origin: isReturn ? r.destination : r.origin,
    destination: isReturn ? r.origin : r.destination,
    departureDate: isoDate(isReturn ? r.returnDate! : r.departureDate),
    passengers: { adults: r.adults, children: r.children, infants: r.infants },
    filters: (r.filters ?? {}) as SearchFilters,
  };
}

/** Marks runs, executions and leases left behind by a crashed process. Idempotent. */
export async function recoverStale(db: Db, now: Date) {
  const cutoff = new Date(now.getTime() - STALE_RUN_MS);
  const [runs, execs, locks, outbox] = await Promise.all([
    db.workerRun.updateMany({
      where: { status: 'RUNNING', heartbeatAt: { lt: cutoff } },
      data: {
        status: 'ABANDONED',
        finishedAt: now,
        errorMessage: 'no heartbeat: process died or was killed',
      },
    }),
    db.searchExecution.updateMany({
      where: { status: 'RUNNING', startedAt: { lt: cutoff } },
      data: { status: 'ABANDONED', completedAt: now, errorCode: 'ABANDONED' },
    }),
    db.monitoringProvider.updateMany({
      where: { lockedUntil: { lt: now } },
      data: { lockedBy: null, lockedUntil: null },
    }),
    reconcileOutbox(db, now),
  ]);
  return { runs: runs.count, executions: execs.count, locks: locks.count, notifications: outbox };
}

export async function expireRequests(db: Db, now: Date) {
  const r = await db.monitoringRequest.updateMany({
    where: { status: { in: ['ACTIVE', 'PAUSED'] }, expiresAt: { lte: now } },
    data: { status: 'EXPIRED' },
  });
  return r.count;
}

export async function runCycle(deps: EngineDeps, opts: RunOptions): Promise<RunSummary> {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const random = deps.random ?? Math.random;
  const started = now();
  const deadline = Date.now() + (opts.cycleTimeoutMs ?? 8 * 60_000);
  const maxRetries = opts.maxRetries ?? 2;
  const runId = `${opts.trigger.toLowerCase()}-${opts.githubRunId ?? started.getTime()}-${randomUUID().slice(0, 8)}`;
  const log = deps.log.child({ runId });
  const scheduledFor = opts.scheduleCron ? latestCronSlot(opts.scheduleCron, started) : null;

  const previous = await db.workerRun.findFirst({
    where: { trigger: { in: ['SCHEDULED', 'CONTINUOUS'] }, status: { notIn: ['RUNNING'] } },
    orderBy: { startedAt: 'desc' },
    select: { runId: true, startedAt: true },
  });
  await db.workerRun.create({
    data: {
      runId,
      trigger: opts.trigger,
      githubRunId: opts.githubRunId ?? null,
      scheduledFor,
      startedAt: started,
      heartbeatAt: started,
      delayMs: scheduledFor ? started.getTime() - scheduledFor.getTime() : null,
    },
  });
  log.info('worker run started', { trigger: opts.trigger, scheduledFor, only: opts.only });

  const counters = { success: 0, failed: 0, skipped: 0, notificationsSent: 0 };
  const requestsSeen = new Set<string>();
  const heartbeat = setInterval(() => {
    void db.workerRun
      .update({
        where: { runId },
        data: {
          heartbeatAt: now(),
          successfulChecks: counters.success,
          failedChecks: counters.failed,
          skippedChecks: counters.skipped,
          processedRequests: requestsSeen.size,
        },
      })
      .catch((e: unknown) => log.warn('heartbeat failed', { error: e }));
  }, 30_000);

  let status: RunStatus = 'SUCCEEDED';
  let errorMessage: string | null = null;
  try {
    const recovered = await recoverStale(db, now());
    if (Object.values(recovered).some((n) => n > 0)) log.warn('recovered stale state', recovered);
    await expireRequests(db, now());
    const settings = await getAppSettings(db);

    // Worker-health alert: a scheduled run after a long silence means GitHub skipped/delayed runs.
    if (
      settings.workerHealthAlerts &&
      (opts.trigger === 'SCHEDULED' || opts.trigger === 'CONTINUOUS') &&
      previous &&
      started.getTime() - previous.startedAt.getTime() > WORKER_GAP_ALERT_MS
    ) {
      const gapMinutes = Math.round((started.getTime() - previous.startedAt.getTime()) / 60_000);
      await db.notification.createMany({
        data: [
          {
            dedupeKey: `worker-gap:${previous.runId}`,
            type: 'WORKER_HEALTH',
            message: formatWorkerHealthMessage({ gapMinutes, lastRunAt: previous.startedAt.toISOString() }),
          },
        ],
        skipDuplicates: true,
      });
    }

    const targets = await selectTargets(db, now(), opts);
    log.info('due targets selected', { count: targets.length });

    const limiter = new MinIntervalLimiter();
    const budget = new RetryBudget(Math.max(10, targets.length));
    const ctx: TargetContext = {
      deps,
      log,
      runId,
      limiter,
      budget,
      maxRetries,
      verify: opts.verifyBeforeNotify ?? true,
      verifyDelayMs: opts.verifyDelayMs ?? 3000,
      manual: !!opts.only,
      random,
      now,
    };

    await mapWithConcurrency(targets, opts.maxConcurrency ?? 4, async (t) => {
      if (opts.signal?.aborted || Date.now() > deadline) {
        counters.skipped++;
        return;
      }
      requestsSeen.add(t.requestId);
      const signal = opts.signal
        ? AbortSignal.any([opts.signal, AbortSignal.timeout(Math.max(1000, deadline - Date.now()))])
        : AbortSignal.timeout(Math.max(1000, deadline - Date.now()));
      try {
        const outcome = await processTarget(ctx, t, signal);
        counters[outcome]++;
      } catch (e) {
        counters.failed++;
        log.error('target processing crashed', { targetId: t.id, error: e });
        await releaseLock(db, t.id, runId).catch(() => {});
      }
    });

    if (opts.signal?.aborted) status = 'INTERRUPTED';
    else if (counters.skipped > 0 && Date.now() > deadline) status = 'TIMED_OUT';
    else if (counters.failed > 0 && counters.success === 0) status = 'FAILED';
    else if (counters.failed > 0) status = 'PARTIAL';

    if (!opts.signal?.aborted) {
      // The dashboard's "check now" is a user request; the daily summary belongs to the worker's own runs.
      if (opts.trigger !== 'DASHBOARD' && (await maybeEnqueueDailySummary(db, settings, now()))) {
        log.info('daily summary queued');
      }
      const delivered = await dispatchOutbox(
        { db, telegram: deps.telegram, envChatId: deps.envChatId, log },
        { now, deadline: deadline + 60_000 },
      );
      counters.notificationsSent = delivered.sent;
      if (delivered.skippedNoConfig) log.info('telegram not configured: notifications stay queued');
    }
    if (opts.runCleanup) await runCleanup(db, settings, now(), log);
  } catch (e) {
    status = 'FAILED';
    errorMessage = e instanceof Error ? e.message : String(e);
    log.error('worker run failed', { error: e });
  } finally {
    clearInterval(heartbeat);
  }

  const durationMs = now().getTime() - started.getTime();
  await db.workerRun
    .update({
      where: { runId },
      data: {
        status,
        finishedAt: now(),
        heartbeatAt: now(),
        durationMs,
        processedRequests: requestsSeen.size,
        successfulChecks: counters.success,
        failedChecks: counters.failed,
        skippedChecks: counters.skipped,
        notificationsSent: counters.notificationsSent,
        errorMessage,
      },
    })
    .catch((e: unknown) => log.error('could not finalize worker run', { error: e }));
  const summary: RunSummary = {
    runId,
    status,
    processedRequests: requestsSeen.size,
    successfulChecks: counters.success,
    failedChecks: counters.failed,
    skippedChecks: counters.skipped,
    notificationsSent: counters.notificationsSent,
    durationMs,
  };
  log.info('worker run finished', { ...summary });
  return summary;
}

async function selectTargets(db: Db, now: Date, opts: RunOptions): Promise<Target[]> {
  const free = { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] };
  if (opts.only) {
    return db.monitoringProvider.findMany({
      where: {
        requestId: opts.only.requestId,
        ...(opts.only.providerId ? { providerId: opts.only.providerId } : {}),
        request: { status: { in: ['ACTIVE', 'PAUSED'] } },
        provider: { enabled: true },
        ...free,
      },
      include: { request: true, provider: true },
    });
  }
  // Oldest-due first, so overdue work is never starved; nothing overdue is dropped, it waits for the next run.
  return db.monitoringProvider.findMany({
    where: {
      nextCheckAt: { lte: now },
      request: { status: 'ACTIVE', expiresAt: { gt: now } },
      provider: { enabled: true },
      ...free,
    },
    include: { request: true, provider: true },
    orderBy: { nextCheckAt: 'asc' },
    take: opts.maxTargets ?? 200,
  });
}

interface TargetContext {
  deps: EngineDeps;
  log: Logger;
  runId: string;
  limiter: MinIntervalLimiter;
  budget: RetryBudget;
  maxRetries: number;
  verify: boolean;
  verifyDelayMs: number;
  manual: boolean;
  random: () => number;
  now: () => Date;
}

/** Atomic lease claim: exactly one worker can own a target at a time, safely across pooled connections. */
export async function claimTarget(db: Db, targetId: string, runId: string, now: Date, requireDue: boolean) {
  const r = await db.monitoringProvider.updateMany({
    where: {
      id: targetId,
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      ...(requireDue ? { nextCheckAt: { lte: now } } : {}),
    },
    data: { lockedBy: runId, lockedUntil: new Date(now.getTime() + LEASE_MS) },
  });
  return r.count === 1;
}

async function releaseLock(db: Db, targetId: string, runId: string) {
  await db.monitoringProvider.updateMany({
    where: { id: targetId, lockedBy: runId },
    data: { lockedBy: null, lockedUntil: null },
  });
}

async function search(
  ctx: TargetContext,
  adapter: TicketProvider,
  req: NormalizedSearchRequest,
  signal: AbortSignal,
): Promise<{ result: ProviderSearchResult; attempts: number }> {
  const { value, attempts } = await withRetry(
    async () => {
      await ctx.limiter.wait(adapter.slug, adapter.capabilities.minRequestIntervalMs, signal);
      return withTimeout(adapter.capabilities.timeoutMs, signal, (s) =>
        adapter.search(req, {
          signal: s,
          fetch: ctx.deps.fetch ?? fetch,
          log: (msg, data) => ctx.log.debug(msg, { provider: adapter.slug, ...data }),
        }),
      );
    },
    {
      retries: ctx.maxRetries,
      backoff: { baseMs: 1000, maxMs: 8000, random: ctx.random },
      budget: ctx.budget,
      signal,
      onRetry: (err, attempt, delayMs) =>
        ctx.log.warn('retrying provider search', {
          provider: adapter.slug,
          code: err.code,
          attempt,
          delayMs,
        }),
    },
  );
  return { result: value, attempts };
}

async function processTarget(
  ctx: TargetContext,
  t: Target,
  signal: AbortSignal,
): Promise<'success' | 'failed' | 'skipped'> {
  const { db, registry } = ctx.deps;
  const now = ctx.now();
  if (!(await claimTarget(db, t.id, ctx.runId, now, !ctx.manual))) return 'skipped'; // someone else has it

  const executionId = `${ctx.runId}:${t.id}`;
  const adapter = registry.get(t.provider.slug);
  const passengers = { adults: t.request.adults, children: t.request.children, infants: t.request.infants };

  // Circuit breaker: defer (not drop) the check until the provider's cooldown ends.
  if (!adapter || !circuitAllows(t.provider, now)) {
    const until = adapter ? t.provider.circuitOpenUntil! : new Date(now.getTime() + 60 * 60_000);
    await db.$transaction([
      db.searchExecution.createMany({
        data: [
          {
            executionId,
            runId: ctx.runId,
            requestId: t.requestId,
            providerId: t.providerId,
            targetId: t.id,
            status: 'SKIPPED',
            completedAt: now,
            durationMs: 0,
            errorCode: adapter ? 'CIRCUIT_OPEN' : 'NO_ADAPTER',
            errorMessage: adapter
              ? `provider circuit open until ${until.toISOString()}`
              : 'adapter not registered',
          },
        ],
        skipDuplicates: true,
      }),
      db.monitoringProvider.update({
        where: { id: t.id },
        data: { nextCheckAt: until, lockedBy: null, lockedUntil: null },
      }),
    ]);
    return 'skipped';
  }

  await db.searchExecution.createMany({
    data: [
      {
        executionId,
        runId: ctx.runId,
        requestId: t.requestId,
        providerId: t.providerId,
        targetId: t.id,
        startedAt: now,
      },
    ],
    skipDuplicates: true,
  });

  const req = buildSearchRequest(t);
  const startedMs = Date.now();
  let evaluation: AvailabilityEvaluation;
  let result: ProviderSearchResult | null = null;
  let error: ProviderError | null = null;
  let attempts = 1;
  let verified = false;

  try {
    const first = await search(ctx, adapter, req, signal);
    result = first.result;
    attempts = first.attempts;
    evaluation = evaluateAvailability(result, passengers, req.filters);

    // Second verification before alerting about something new: one more real search a few seconds later.
    const policy = { notifyPartial: t.request.notifyPartial, partialMinSeats: t.request.partialMinSeats };
    const notifyFp = notificationFingerprint(evaluation, policy);
    if (ctx.verify && notifyFp && result.source === 'LIVE') {
      const episode = t.availableSince ?? now;
      const key = dedupeKey(t.id, episode, notifyFp);
      const already = await db.notification.findUnique({ where: { dedupeKey: key }, select: { id: true } });
      if (!already) {
        await new Promise((r) => setTimeout(r, ctx.verifyDelayMs));
        const second = await search(ctx, adapter, req, signal);
        attempts += second.attempts;
        result = second.result;
        evaluation = evaluateAvailability(result, passengers, req.filters);
        verified = notificationFingerprint(evaluation, policy) !== null;
      }
    }
  } catch (e) {
    error = toProviderError(e);
    evaluation = evaluateError(error, passengers);
    attempts = (e as { attempts?: number }).attempts ?? attempts;
  }

  const durationMs = Date.now() - startedMs;
  const done = ctx.now();
  if (error) {
    await persistFailure(ctx, t, executionId, error, evaluation, attempts, durationMs, done);
    ctx.log.warn('check failed', {
      targetId: t.id,
      provider: t.provider.slug,
      code: error.code,
      msg: error.message,
    });
    return 'failed';
  }
  await persistSuccess(ctx, t, executionId, result!, evaluation, attempts, verified, durationMs, done);
  ctx.log.info('check done', {
    targetId: t.id,
    provider: t.provider.slug,
    status: evaluation.status,
    options: evaluation.totalOptions,
    bestSeats: evaluation.bestSeats,
    durationMs,
  });
  return 'success';
}

export function dedupeKey(targetId: string, episodeStart: Date, notifyFp: string): string {
  return hash(`${targetId}|${episodeStart.toISOString()}|${notifyFp}`);
}

/** Statuses that prove the previously-alerted availability is gone (an error or an empty page proves nothing). */
function endsEpisode(e: AvailabilityEvaluation): boolean {
  return ['SEATS_INSUFFICIENT', 'ALL_SOLD_OUT', 'SALES_NOT_OPENED', 'NO_MATCHING_OPTIONS'].includes(e.reason);
}

async function persistSuccess(
  ctx: TargetContext,
  t: Target,
  executionId: string,
  result: ProviderSearchResult,
  e: AvailabilityEvaluation,
  attempts: number,
  verified: boolean,
  durationMs: number,
  now: Date,
) {
  const { db } = ctx.deps;
  const policy = { notifyPartial: t.request.notifyPartial, partialMinSeats: t.request.partialMinSeats };
  const notifyFp = notificationFingerprint(e, policy);
  const stateFp = stateFingerprint(e);
  const changed = stateFp !== t.lastFingerprint;
  const episodeStart = notifyFp ? (t.availableSince ?? now) : endsEpisode(e) ? null : t.availableSince;
  const best = notifiableOptions(e, policy)[0] ?? e.options[0];

  await db.$transaction(async (tx) => {
    let snapshotId: string | null = null;
    if (changed) {
      const snap = await tx.availabilitySnapshot.create({
        data: {
          requestId: t.requestId,
          providerId: t.providerId,
          targetId: t.id,
          leg: t.leg,
          status: e.status,
          reason: e.reason,
          fingerprint: stateFp,
          availableSeats: e.bestSeats,
          requestedPassengers: e.requiredSeats,
          price: e.lowestPrice,
          currency: e.lowestPrice !== null ? 'IRR' : null,
          departureTime: best?.departureTime ? new Date(best.departureTime) : null,
          bookingUrl: best?.bookingUrl ?? result.searchUrl,
          options: JSON.parse(JSON.stringify(e.options.slice(0, 20))),
          source: result.source,
          executionId,
          observedAt: now,
        },
      });
      snapshotId = snap.id;
    }
    await tx.searchExecution.update({
      where: { executionId },
      data: {
        status: 'SUCCEEDED',
        availabilityStatus: e.status,
        completedAt: now,
        durationMs,
        attempts,
        verified,
        resultCount: result.options.length,
        source: result.source,
      },
    });
    await tx.monitoringProvider.update({
      where: { id: t.id },
      data: {
        lastStatus: e.status,
        lastReason: e.reason,
        lastFingerprint: stateFp,
        lastObservedAt: now,
        lastCheckedAt: now,
        lastSuccessfulCheckAt: now,
        lastSource: result.source,
        lastErrorCode: null,
        lastErrorMessage: null,
        consecutiveFailures: 0,
        nextRetryAt: null,
        // Manual checks don't reset the schedule backwards; scheduled checks move it forward.
        nextCheckAt: nextCheckAfterSuccess(now, t.request.checkIntervalMinutes),
        availableSince: episodeStart,
        lockedBy: null,
        lockedUntil: null,
      },
    });
    if (notifyFp && episodeStart) {
      const options = notifiableOptions(e, policy);
      await tx.notification.createMany({
        data: [
          {
            dedupeKey: dedupeKey(t.id, episodeStart, notifyFp),
            type: options.some((o) => o.match === 'FULL') ? 'AVAILABLE' : 'PARTIAL',
            requestId: t.requestId,
            providerId: t.providerId,
            targetId: t.id,
            snapshotId: snapshotId ?? (await latestSnapshotId(tx, t.id)),
            availabilityFingerprint: notifyFp,
            source: result.source,
            message: formatAvailabilityMessage({
              customTitle: isAutoTitle(t.request) ? null : t.request.title,
              transportType: t.request.transportType,
              origin: buildSearchRequest(t).origin,
              destination: buildSearchRequest(t).destination,
              date: buildSearchRequest(t).departureDate,
              leg: t.leg,
              passengers: {
                adults: t.request.adults,
                children: t.request.children,
                infants: t.request.infants,
              },
              providerName: t.provider.name,
              status: options.some((o) => o.match === 'FULL') ? 'AVAILABLE' : 'PARTIAL',
              options,
              observedAt: now.toISOString(),
              verified,
              isTestData: result.source !== 'LIVE',
            }),
            buttons:
              availabilityButtons(t.provider.name, options[0]?.bookingUrl ?? result.searchUrl) ?? undefined,
          },
        ],
        skipDuplicates: true, // dedupeKey unique: the same alert can never be queued twice
      });
    }
    await updateRequestAggregate(tx, t.requestId);
  });
  await recordProviderHealth(db, t.provider, 'success', null, durationMs, now);
}

async function latestSnapshotId(tx: Parameters<Parameters<Db['$transaction']>[0]>[0], targetId: string) {
  const s = await tx.availabilitySnapshot.findFirst({
    where: { targetId },
    orderBy: { observedAt: 'desc' },
    select: { id: true },
  });
  return s?.id ?? null;
}

async function persistFailure(
  ctx: TargetContext,
  t: Target,
  executionId: string,
  error: ProviderError,
  e: AvailabilityEvaluation,
  attempts: number,
  durationMs: number,
  now: Date,
) {
  const { db } = ctx.deps;
  const failures = t.consecutiveFailures + 1;
  const next = nextCheckAfterFailure(now, t.request.checkIntervalMinutes, failures, error, ctx.random);
  await db.$transaction(async (tx) => {
    await tx.searchExecution.update({
      where: { executionId },
      data: {
        status: 'FAILED',
        availabilityStatus: e.status,
        completedAt: now,
        durationMs,
        attempts,
        errorCode: error.code,
        errorMessage: error.message.slice(0, 500),
      },
    });
    // An error is not an availability observation: lastFingerprint / availableSince stay untouched.
    await tx.monitoringProvider.update({
      where: { id: t.id },
      data: {
        lastStatus: e.status,
        lastCheckedAt: now,
        lastErrorCode: error.code,
        lastErrorMessage: error.message.slice(0, 500),
        consecutiveFailures: failures,
        nextCheckAt: next,
        nextRetryAt: next,
        lockedBy: null,
        lockedUntil: null,
      },
    });
    if (t.request.notifyProviderErrors && failures === PROVIDER_ERROR_ALERT_AFTER) {
      await tx.notification.createMany({
        data: [
          {
            dedupeKey: `provider-error:${t.id}:${t.lastSuccessfulCheckAt?.toISOString() ?? 'never'}`,
            type: 'PROVIDER_ERROR',
            requestId: t.requestId,
            providerId: t.providerId,
            targetId: t.id,
            message: formatProviderErrorMessage({
              title: t.request.title,
              providerName: t.provider.name,
              failures,
              errorCode: error.code,
              errorMessage: error.message,
            }),
          },
        ],
        skipDuplicates: true,
      });
    }
    await updateRequestAggregate(tx, t.requestId);
  });
  // Request-scoped errors (route not served) say nothing about the provider's health.
  if (!error.requestScoped && error.code !== 'ABORTED') {
    await recordProviderHealth(db, t.provider, 'failure', error, durationMs, now);
  }
}

async function updateRequestAggregate(
  tx: Parameters<Parameters<Db['$transaction']>[0]>[0],
  requestId: string,
) {
  const targets = await tx.monitoringProvider.findMany({
    where: { requestId },
    select: { lastStatus: true, lastObservedAt: true },
  });
  const statuses = targets.map((x) => x.lastStatus).filter((s): s is AvailabilityStatus => !!s);
  const best = statuses.sort((a, b) => STATUS_RANK[a] - STATUS_RANK[b])[0] ?? null;
  const observed = targets
    .map((x) => x.lastObservedAt)
    .filter((d): d is Date => !!d)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  await tx.monitoringRequest.update({
    where: { id: requestId },
    data: { latestStatus: best, latestObservedAt: observed ?? null },
  });
}

async function recordProviderHealth(
  db: Db,
  provider: Provider,
  outcome: 'success' | 'failure',
  error: ProviderError | null,
  durationMs: number,
  now: Date,
) {
  const day = new Date(`${isoDate(now)}T00:00:00Z`);
  const inc = {
    successCount: { increment: outcome === 'success' ? 1 : 0 },
    failureCount: { increment: outcome === 'failure' ? 1 : 0 },
    timeoutCount: { increment: error?.code === 'TIMEOUT' ? 1 : 0 },
    blockedCount: { increment: error?.code === 'BLOCKED' ? 1 : 0 },
    totalDurationMs: { increment: durationMs },
  };
  await db.providerHealth.upsert({
    where: { providerId_day: { providerId: provider.id, day } },
    create: {
      providerId: provider.id,
      day,
      successCount: inc.successCount.increment,
      failureCount: inc.failureCount.increment,
      timeoutCount: inc.timeoutCount.increment,
      blockedCount: inc.blockedCount.increment,
      totalDurationMs: durationMs,
      lastErrorCode: error?.code ?? null,
      lastErrorAt: error ? now : null,
    },
    update: { ...inc, ...(error ? { lastErrorCode: error.code, lastErrorAt: now } : {}) },
  });

  if (outcome === 'success') {
    await db.provider.update({
      where: { id: provider.id },
      data: {
        lastSuccessfulCheckAt: now,
        consecutiveFailures: 0,
        circuitOpenUntil: null,
        circuitOpenCount: 0,
        // A verified provider that just worked is operational again.
        ...(provider.healthStatus === 'DEGRADED' || provider.healthStatus === 'UNTESTED'
          ? { healthStatus: provider.isTestProvider ? 'UNTESTED' : 'OPERATIONAL' }
          : {}),
      },
    });
    return;
  }
  const updated = await db.provider.update({
    where: { id: provider.id },
    data: {
      consecutiveFailures: { increment: 1 },
      lastFailureAt: now,
      lastErrorCode: error?.code ?? 'UNKNOWN',
      lastErrorMessage: error?.message.slice(0, 500) ?? null,
      ...(error?.code === 'BLOCKED' ? { healthStatus: 'BLOCKED' } : {}),
    },
  });
  if (updated.consecutiveFailures >= CIRCUIT.failureThreshold && circuitAllows(updated, now)) {
    const opens = updated.circuitOpenCount + 1;
    const cooldown = circuitCooldownMs(opens);
    await db.provider.update({
      where: { id: provider.id },
      data: {
        circuitOpenUntil: new Date(now.getTime() + cooldown),
        circuitOpenCount: opens,
        ...(updated.healthStatus === 'OPERATIONAL' ? { healthStatus: 'DEGRADED' } : {}),
      },
    });
  }
}

export { isPositive };
