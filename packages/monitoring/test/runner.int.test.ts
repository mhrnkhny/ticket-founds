import { ProviderError } from '@tm/contracts';
import type { Db } from '@tm/database';
import { TelegramError, dispatchOutbox } from '@tm/notifications';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type EngineDeps,
  type RunOptions,
  claimTarget,
  recoverStale,
  runCleanup,
  runCycle,
  expireRequests,
  maybeEnqueueDailySummary,
} from '../src';
import { DEFAULT_APP_SETTINGS, addDays, tehranDate } from '@tm/contracts';

const day = (n: number) => addDays(tehranDate(new Date()), n);
import {
  fakeTelegram,
  makeDue,
  option,
  registryOf,
  resetDb,
  result,
  seedRequest,
  seedUser,
  silentLog,
  stubProvider,
  testDb,
} from './helpers';

const db: Db = testDb();
afterAll(() => db.$disconnect());
beforeEach(async () => {
  await resetDb(db);
  await seedUser(db);
  await db.appSetting.create({ data: { key: 'telegram', value: { chatId: '42' } } });
  // Keeps results independent of the time of day the suite runs; the summary has its own tests.
  await db.appSetting.create({ data: { key: 'app', value: { dailySummary: false } } });
});

const opts: RunOptions = { trigger: 'LOCAL_ONCE', verifyDelayMs: 0, maxRetries: 1 };
const deps = (registry: EngineDeps['registry'], telegram = fakeTelegram().client): EngineDeps => ({
  db,
  registry,
  log: silentLog,
  telegram,
  random: () => 0.5,
});

describe('runCycle: availability and notifications', () => {
  it('alerts once for new full availability, verifies it, and never repeats for an unchanged state', async () => {
    const s = stubProvider('p1', () => result([option(87)]));
    const registry = registryOf(s.provider);
    const tg = fakeTelegram();
    await seedRequest(db, registry);

    const run1 = await runCycle(deps(registry, tg.client), opts);
    expect(run1).toMatchObject({ status: 'SUCCEEDED', successfulChecks: 1, notificationsSent: 1 });
    expect(s.calls()).toBe(2); // search + verification
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0]!.html).toContain('ظرفیت پیدا شد');
    expect(tg.sent[0]!.html).toContain('تأیید شد');
    expect(tg.sent[0]!.buttons).toEqual([
      [{ text: '🛒 خرید از Stub p1', url: 'https://example.invalid/book' }],
    ]);

    const target = await db.monitoringProvider.findFirstOrThrow();
    expect(target).toMatchObject({ lastStatus: 'AVAILABLE', consecutiveFailures: 0, lockedBy: null });
    expect(target.availableSince).not.toBeNull();
    expect(await db.availabilitySnapshot.count()).toBe(1);
    const exec = await db.searchExecution.findFirstOrThrow();
    expect(exec).toMatchObject({ status: 'SUCCEEDED', verified: true, resultCount: 1, source: 'LIVE' });

    await makeDue(db);
    const run2 = await runCycle(deps(registry, tg.client), opts);
    expect(run2.notificationsSent).toBe(0);
    expect(s.calls()).toBe(3); // already notified: no verification search
    expect(await db.availabilitySnapshot.count()).toBe(1); // unchanged state: no new snapshot row
    expect(await db.notification.count()).toBe(1);
    expect(await db.searchExecution.count()).toBe(2); // every execution is still recorded
  });

  it('re-alerts when availability returns after selling out (new episode)', async () => {
    const seats = [87, 87, 0, 50, 50];
    const s = stubProvider('p1', (_r, n) => result([option(seats[n - 1] ?? 50)]));
    const registry = registryOf(s.provider);
    const tg = fakeTelegram();
    await seedRequest(db, registry);

    await runCycle(deps(registry, tg.client), opts); // available (2 calls)
    await makeDue(db);
    await runCycle(deps(registry, tg.client), opts); // sold out
    expect((await db.monitoringProvider.findFirstOrThrow()).lastStatus).toBe('SOLD_OUT');
    expect((await db.monitoringProvider.findFirstOrThrow()).availableSince).toBeNull();
    await makeDue(db);
    await runCycle(deps(registry, tg.client), opts); // available again (2 calls)

    expect(tg.sent).toHaveLength(2);
    expect(await db.availabilitySnapshot.count()).toBe(3);
  });

  it('treats 4 seats for 6 passengers as PARTIAL and only alerts when partial alerts are enabled', async () => {
    const s = stubProvider('p1', () => result([option(4)]));
    const registry = registryOf(s.provider);
    const tg = fakeTelegram();
    const req = await seedRequest(db, registry);

    await runCycle(deps(registry, tg.client), opts);
    expect((await db.monitoringRequest.findFirstOrThrow()).latestStatus).toBe('PARTIAL');
    expect(tg.sent).toHaveLength(0);

    await db.monitoringRequest.update({
      where: { id: req.id },
      data: { notifyPartial: true, partialMinSeats: 4 },
    });
    await makeDue(db);
    await runCycle(deps(registry, tg.client), opts);
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0]!.html).toContain('ظرفیت ناقص');
    expect((await db.notification.findFirstOrThrow()).type).toBe('PARTIAL');
  });

  it('does not alert when verification no longer confirms availability', async () => {
    const s = stubProvider('p1', (_r, n) => result([option(n === 1 ? 10 : 0)]));
    const registry = registryOf(s.provider);
    const tg = fakeTelegram();
    await seedRequest(db, registry);
    await runCycle(deps(registry, tg.client), opts);
    expect(tg.sent).toHaveLength(0);
    expect((await db.monitoringProvider.findFirstOrThrow()).lastStatus).toBe('SOLD_OUT');
  });

  it('keeps unknown seat counts and empty results UNKNOWN, never SOLD_OUT', async () => {
    const s = stubProvider('p1', (_r, n) => (n === 1 ? result([option(null)]) : result([], 'NO_RESULTS')));
    const registry = registryOf(s.provider);
    await seedRequest(db, registry);
    await runCycle(deps(registry), opts);
    let t = await db.monitoringProvider.findFirstOrThrow();
    expect([t.lastStatus, t.lastReason]).toEqual(['UNKNOWN', 'SEAT_COUNT_UNKNOWN']);
    await makeDue(db);
    await runCycle(deps(registry), opts);
    t = await db.monitoringProvider.findFirstOrThrow();
    expect([t.lastStatus, t.lastReason]).toEqual(['UNKNOWN', 'EMPTY_RESULT']);
  });

  it('"only compartments" ignores open-seat wagons and alerts for a compartment wagon', async () => {
    const s = stubProvider('p1', () =>
      result([
        option(40, { key: 'salon', serviceNumber: '318', isCompartment: false }),
        option(8, { key: 'coupe', serviceNumber: '370', isCompartment: true }),
      ]),
    );
    const registry = registryOf(s.provider);
    const tg = fakeTelegram();
    await seedRequest(db, registry, { filters: { trainWagon: 'COMPARTMENT' } });
    await runCycle(deps(registry, tg.client), opts);
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0]!.html).toContain('قطار ۳۷۰');
    expect(tg.sent[0]!.html).not.toContain('قطار ۳۱۸');
    expect(tg.sent[0]!.html).toContain('کوپه‌ای');
  });

  it('rejects the wagon filter for a provider that does not report wagon layout', async () => {
    const s = stubProvider('p1', () => result([]), { reportsWagonType: false });
    await expect(
      seedRequest(db, registryOf(s.provider), { filters: { trainWagon: 'COMPARTMENT' } }),
    ).rejects.toThrow(/نوع واگن/);
  });

  it('records NOT_OPENED separately from sold out', async () => {
    const s = stubProvider('p1', () => result([], 'NOT_OPENED'));
    const registry = registryOf(s.provider);
    await seedRequest(db, registry);
    await runCycle(deps(registry), opts);
    expect((await db.monitoringProvider.findFirstOrThrow()).lastStatus).toBe('NOT_OPENED');
  });

  it('checks both legs of a round trip with swapped route', async () => {
    const seen: string[] = [];
    const s = stubProvider('p1', (r) => {
      seen.push(`${r.origin}>${r.destination}@${r.departureDate}`);
      return result([], 'NO_RESULTS');
    });
    const registry = registryOf(s.provider);
    const req = await seedRequest(db, registry, { returnDate: day(400), departureDate: day(10) }).catch(
      () => null,
    );
    expect(req).toBeNull(); // > 365 days ahead is rejected by validation
    const ok = await seedRequest(db, registry, { departureDate: day(10), returnDate: day(15) });
    expect(await db.monitoringProvider.count({ where: { requestId: ok.id } })).toBe(2);
    await runCycle(deps(registry), opts);
    expect(seen.sort()).toEqual([`mashhad>tehran@${day(15)}`, `tehran>mashhad@${day(10)}`]);
  });
});

describe('runCycle: failures and isolation', () => {
  it('a failing provider does not stop the others and is never reported as sold out', async () => {
    const bad = stubProvider('bad', () => {
      throw new ProviderError('HTTP_5XX', 'boom');
    });
    const good = stubProvider('good', () => result([option(20)]));
    const registry = registryOf(bad.provider, good.provider);
    await seedRequest(db, registry);

    const run = await runCycle(deps(registry), opts);
    expect(run).toMatchObject({ status: 'PARTIAL', successfulChecks: 1, failedChecks: 1 });
    expect(bad.calls()).toBe(2); // 1 retry for a transient error

    const badTarget = await db.monitoringProvider.findFirstOrThrow({ where: { provider: { slug: 'bad' } } });
    expect(badTarget).toMatchObject({
      lastStatus: 'PROVIDER_UNAVAILABLE',
      consecutiveFailures: 1,
      lastErrorCode: 'HTTP_5XX',
    });
    expect(badTarget.nextCheckAt.getTime()).toBeGreaterThan(Date.now() + 4 * 60_000);
    expect(await db.availabilitySnapshot.count({ where: { target: { provider: { slug: 'bad' } } } })).toBe(0);
    expect((await db.monitoringRequest.findFirstOrThrow()).latestStatus).toBe('AVAILABLE');
  });

  it('does not retry BLOCKED (CAPTCHA/403) and backs off for hours', async () => {
    const s = stubProvider('p1', () => {
      throw new ProviderError('BLOCKED', 'captcha');
    });
    const registry = registryOf(s.provider);
    await seedRequest(db, registry);
    await runCycle(deps(registry), opts);
    expect(s.calls()).toBe(1);
    const t = await db.monitoringProvider.findFirstOrThrow();
    expect(t.lastStatus).toBe('PROVIDER_ERROR');
    expect(t.nextCheckAt.getTime()).toBeGreaterThan(Date.now() + 5 * 60 * 60_000);
    expect((await db.provider.findFirstOrThrow()).healthStatus).toBe('BLOCKED');
  });

  it('classifies a hanging provider as TIMEOUT', async () => {
    const s = stubProvider('slow', () => new Promise(() => {}), { timeoutMs: 200 });
    const registry = registryOf(s.provider);
    await seedRequest(db, registry);
    await runCycle(deps(registry), { ...opts, maxRetries: 0 });
    const e = await db.searchExecution.findFirstOrThrow();
    expect(e).toMatchObject({
      status: 'FAILED',
      errorCode: 'TIMEOUT',
      availabilityStatus: 'PROVIDER_UNAVAILABLE',
    });
  });

  it('rejects an invalid provider response as PROVIDER_ERROR', async () => {
    const s = stubProvider('p1', () => {
      throw new ProviderError('INVALID_RESPONSE', 'shape changed');
    });
    const registry = registryOf(s.provider);
    await seedRequest(db, registry);
    await runCycle(deps(registry), opts);
    expect(s.calls()).toBe(1);
    expect((await db.monitoringProvider.findFirstOrThrow()).lastStatus).toBe('PROVIDER_ERROR');
  });

  it('opens the circuit after repeated failures and defers (not drops) the next checks', async () => {
    const s = stubProvider('p1', () => {
      throw new ProviderError('NETWORK', 'down');
    });
    const registry = registryOf(s.provider);
    await seedRequest(db, registry);
    for (let i = 0; i < 5; i++) {
      await runCycle(deps(registry), { ...opts, maxRetries: 0 });
      await makeDue(db);
    }
    const p = await db.provider.findFirstOrThrow();
    expect(p.circuitOpenUntil).not.toBeNull();
    expect(p.healthStatus).toBe('DEGRADED');

    const run = await runCycle(deps(registry), { ...opts, maxRetries: 0 });
    expect(run.skippedChecks).toBe(1);
    expect(s.calls()).toBe(5);
    const t = await db.monitoringProvider.findFirstOrThrow();
    expect(t.nextCheckAt.getTime()).toBe(p.circuitOpenUntil!.getTime());
    expect(await db.searchExecution.count({ where: { status: 'SKIPPED', errorCode: 'CIRCUIT_OPEN' } })).toBe(
      1,
    );
  });

  it('queues one provider-error alert after 3 consecutive failures', async () => {
    const s = stubProvider('p1', () => {
      throw new ProviderError('HTTP_5XX', 'down');
    });
    const registry = registryOf(s.provider);
    await seedRequest(db, registry);
    for (let i = 0; i < 4; i++) {
      await runCycle(deps(registry), { ...opts, maxRetries: 0 });
      await makeDue(db);
    }
    expect(await db.notification.count({ where: { type: 'PROVIDER_ERROR' } })).toBe(1);
  });
});

describe('scheduling, locking and recovery', () => {
  it('only processes due targets, oldest first, and leaves the rest due for the next run', async () => {
    const seen: string[] = [];
    const s = stubProvider('p1', (r) => {
      seen.push(r.departureDate);
      return result([], 'NO_RESULTS');
    });
    const registry = registryOf(s.provider);
    const a = await seedRequest(db, registry, { departureDate: day(10) });
    const b = await seedRequest(db, registry, { departureDate: day(11) });
    const c = await seedRequest(db, registry, { departureDate: day(12) });
    const now = Date.now();
    await db.monitoringProvider.updateMany({
      where: { requestId: a.id },
      data: { nextCheckAt: new Date(now - 30 * 60_000) },
    });
    await db.monitoringProvider.updateMany({
      where: { requestId: b.id },
      data: { nextCheckAt: new Date(now - 60 * 60_000) },
    });
    await db.monitoringProvider.updateMany({
      where: { requestId: c.id },
      data: { nextCheckAt: new Date(now + 60 * 60_000) },
    });

    await runCycle(deps(registry), { ...opts, maxTargets: 1, maxConcurrency: 1 });
    expect(seen).toEqual([day(11)]); // most overdue first
    await runCycle(deps(registry), { ...opts, maxTargets: 5 });
    expect(seen).toEqual([day(11), day(10)]); // not-yet-due request untouched
  });

  it('never lets two workers own the same target', async () => {
    const registry = registryOf(stubProvider('p1', () => result([])).provider);
    await seedRequest(db, registry);
    const t = await db.monitoringProvider.findFirstOrThrow();
    const now = new Date();
    const claims = await Promise.all(
      Array.from({ length: 8 }, (_, i) => claimTarget(db, t.id, `run-${i}`, now, true)),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('two overlapping runs check each target exactly once', async () => {
    const s = stubProvider('p1', async () => {
      await new Promise((r) => setTimeout(r, 150));
      return result([], 'NO_RESULTS');
    });
    const registry = registryOf(s.provider);
    await seedRequest(db, registry, { departureDate: day(10) });
    await seedRequest(db, registry, { departureDate: day(11) });
    await seedRequest(db, registry, { departureDate: day(12) });
    const [r1, r2] = await Promise.all([runCycle(deps(registry), opts), runCycle(deps(registry), opts)]);
    expect(s.calls()).toBe(3);
    expect(r1.successfulChecks + r2.successfulChecks).toBe(3);
  });

  it('recovers abandoned runs, expired leases and stuck notifications', async () => {
    const registry = registryOf(stubProvider('p1', () => result([])).provider);
    await seedRequest(db, registry);
    const old = new Date(Date.now() - 60 * 60_000);
    await db.workerRun.create({
      data: { runId: 'dead', trigger: 'SCHEDULED', startedAt: old, heartbeatAt: old },
    });
    await db.monitoringProvider.updateMany({ data: { lockedBy: 'dead', lockedUntil: old } });
    await db.notification.create({
      data: { dedupeKey: 'k', type: 'TEST', message: 'x', deliveryStatus: 'SENDING', lockedUntil: old },
    });

    const r = await recoverStale(db, new Date());
    expect(r).toMatchObject({ runs: 1, locks: 1, notifications: 1 });
    expect((await db.workerRun.findUniqueOrThrow({ where: { runId: 'dead' } })).status).toBe('ABANDONED');
    expect((await db.monitoringProvider.findFirstOrThrow()).lockedBy).toBeNull();
    expect(await db.notification.findFirstOrThrow()).toMatchObject({
      deliveryStatus: 'PENDING',
      possibleDuplicate: true,
    });
  });

  it('records a worker-health alert after a long gap between scheduled runs', async () => {
    const registry = registryOf(stubProvider('p1', () => result([])).provider);
    const old = new Date(Date.now() - 2 * 60 * 60_000);
    await db.workerRun.create({
      data: {
        runId: 'prev',
        trigger: 'SCHEDULED',
        startedAt: old,
        heartbeatAt: old,
        finishedAt: old,
        status: 'SUCCEEDED',
      },
    });
    await runCycle(deps(registry), { ...opts, trigger: 'SCHEDULED', scheduleCron: '3-59/5 * * * *' });
    expect(await db.notification.count({ where: { type: 'WORKER_HEALTH' } })).toBe(1);
    const run = await db.workerRun.findFirstOrThrow({ where: { runId: { not: 'prev' } } });
    expect(run.scheduledFor?.getUTCMinutes() ?? -1).toSatisfy((m: number) => m % 5 === 3);
    expect(run.delayMs).toBeGreaterThanOrEqual(0);
  });

  it('expires requests after the travel day', async () => {
    const registry = registryOf(stubProvider('p1', () => result([])).provider);
    const r = await seedRequest(db, registry);
    await db.monitoringRequest.update({
      where: { id: r.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await expireRequests(db, new Date())).toBe(1);
    expect((await db.monitoringRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('EXPIRED');
  });

  it('manual check runs a target that is not due yet', async () => {
    const s = stubProvider('p1', () => result([], 'NO_RESULTS'));
    const registry = registryOf(s.provider);
    const r = await seedRequest(db, registry);
    await db.monitoringProvider.updateMany({ data: { nextCheckAt: new Date(Date.now() + 60 * 60_000) } });
    await runCycle(deps(registry), opts);
    expect(s.calls()).toBe(0);
    await runCycle(deps(registry), { ...opts, trigger: 'DASHBOARD', only: { requestId: r.id } });
    expect(s.calls()).toBe(1);
  });
});

describe('notification outbox', () => {
  async function queue(n: number) {
    for (let i = 0; i < n; i++) {
      await db.notification.create({ data: { dedupeKey: `k${i}`, type: 'TEST', message: `m${i}` } });
    }
  }
  const noSleep = { sleep: async () => {} };

  it('delivers, retries transient failures and gives up on permanent ones', async () => {
    await queue(3);
    const tg = fakeTelegram((n) =>
      n === 2
        ? new TelegramError('Bad Request: chat not found', 400, true)
        : n === 3
          ? new TelegramError('busy', 502, false)
          : 'ok',
    );
    const r = await dispatchOutbox({ db, telegram: tg.client, log: silentLog }, noSleep);
    expect(r).toMatchObject({ sent: 1, failed: 1, retried: 1 });
    const rows = await db.notification.findMany();
    const by = (st: string) => rows.filter((x) => x.deliveryStatus === st);
    expect([by('SENT').length, by('FAILED').length, by('PENDING').length]).toEqual([1, 1, 1]);
    expect(by('SENT')[0]!.sentAt).not.toBeNull();
    expect(by('FAILED')[0]!.failureReason).toContain('chat not found');
    expect(by('PENDING')[0]!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('follows a group that was upgraded to a supergroup and remembers the new chat id', async () => {
    await queue(1);
    const tg = fakeTelegram((n) =>
      n === 1
        ? new TelegramError(
            'Bad Request: group chat was upgraded to a supergroup chat',
            400,
            true,
            undefined,
            '-1009999',
          )
        : 'ok',
    );
    const r = await dispatchOutbox({ db, telegram: tg.client, log: silentLog }, noSleep);
    expect(r.sent).toBe(1);
    expect(tg.sent[0]!.chatId).toBe('-1009999');
    expect((await db.appSetting.findUniqueOrThrow({ where: { key: 'telegram' } })).value).toEqual({
      chatId: '-1009999',
    });
  });

  it('leaves notifications queued when Telegram is not configured', async () => {
    await queue(1);
    const r = await dispatchOutbox({ db, telegram: null, log: silentLog });
    expect(r.skippedNoConfig).toBe(true);
    expect((await db.notification.findFirstOrThrow()).deliveryStatus).toBe('PENDING');
  });

  it('resends a message whose worker crashed mid-send, marked as a possible duplicate', async () => {
    await queue(1);
    // Simulate: claimed (SENDING), Telegram accepted it, process died before the UPDATE.
    await db.notification.updateMany({
      data: { deliveryStatus: 'SENDING', lockedUntil: new Date(Date.now() - 1000), attempts: 1 },
    });
    await recoverStale(db, new Date());
    const tg = fakeTelegram();
    await dispatchOutbox({ db, telegram: tg.client, log: silentLog }, noSleep);
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0]!.html).toContain('ممکن است این پیام تکراری باشد');
  });

  it('concurrent dispatchers never send the same row twice', async () => {
    await queue(5);
    const tg = fakeTelegram();
    await Promise.all([
      dispatchOutbox({ db, telegram: tg.client, log: silentLog }, noSleep),
      dispatchOutbox({ db, telegram: tg.client, log: silentLog }, noSleep),
    ]);
    expect(tg.sent).toHaveLength(5);
    expect(new Set(tg.sent.map((s) => s.html)).size).toBe(5);
  });

  it('a duplicate enqueue with the same dedupe key is a no-op', async () => {
    const data = [{ dedupeKey: 'same', type: 'AVAILABLE' as const, message: 'x' }];
    await db.notification.createMany({ data, skipDuplicates: true });
    await db.notification.createMany({ data, skipDuplicates: true });
    expect(await db.notification.count()).toBe(1);
  });
});

describe('daily summary', () => {
  const at = (tehran: string) => new Date(`${tehran}+03:30`);
  const settings = { ...DEFAULT_APP_SETTINGS, dailySummary: true, dailySummaryHour: 21 };

  it('is queued once per Tehran day, only after the configured hour', async () => {
    const registry = registryOf(stubProvider('p1', () => result([option(87)])).provider);
    await seedRequest(db, registry);
    await runCycle(deps(registry), opts); // one real run so the summary has data
    expect(await maybeEnqueueDailySummary(db, settings, at('2026-11-26T20:59:00'))).toBe(false);
    expect(await maybeEnqueueDailySummary(db, settings, at('2026-11-26T21:05:00'))).toBe(true);
    expect(await maybeEnqueueDailySummary(db, settings, at('2026-11-26T23:50:00'))).toBe(false);
    expect(await maybeEnqueueDailySummary(db, settings, at('2026-11-27T21:00:00'))).toBe(true);
    expect(
      await maybeEnqueueDailySummary(db, { ...settings, dailySummary: false }, at('2026-11-28T22:00:00')),
    ).toBe(false);
    const rows = await db.notification.findMany({
      where: { type: 'DAILY_SUMMARY' },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((r) => r.dedupeKey)).toEqual(['daily-summary:2026-11-26', 'daily-summary:2026-11-27']);
    expect(rows[0]!.message).toContain('گزارش روزانه');
    expect(rows[0]!.message).toContain('✅ موجود');
  });

  it('is sent by worker runs but not by the dashboard check', async () => {
    const registry = registryOf(stubProvider('p1', () => result([])).provider);
    await db.appSetting.update({
      where: { key: 'app' },
      data: { value: { dailySummary: true, dailySummaryHour: 0 } },
    });
    const tg = fakeTelegram();
    await runCycle(deps(registry, tg.client), { ...opts, trigger: 'DASHBOARD' });
    expect(tg.sent).toHaveLength(0);
    await runCycle(deps(registry, tg.client), opts);
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0]!.html).toContain('گزارش روزانه');
    await runCycle(deps(registry, tg.client), opts);
    expect(tg.sent).toHaveLength(1);
  });
});

describe('retention', () => {
  it('deletes old history but keeps recent rows and current target state', async () => {
    const registry = registryOf(stubProvider('p1', () => result([option(10)])).provider);
    await seedRequest(db, registry);
    await runCycle(deps(registry), opts);
    const old = new Date(Date.now() - 40 * 24 * 60 * 60_000);
    await db.availabilitySnapshot.updateMany({ data: { observedAt: old } });
    await db.searchExecution.updateMany({ data: { startedAt: old } });
    const r = await runCleanup(db, DEFAULT_APP_SETTINGS, new Date(), silentLog, true);
    expect(r).toMatchObject({ snapshots: 1, executions: 1 }); // one run = one execution (verification included)
    expect((await db.monitoringProvider.findFirstOrThrow()).lastStatus).toBe('AVAILABLE');
    expect(await runCleanup(db, DEFAULT_APP_SETTINGS, new Date(), silentLog)).toBeNull(); // once a day
  });
});
