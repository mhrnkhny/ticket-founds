import { ProviderError } from '@tm/contracts';
import { describe, expect, it } from 'vitest';
import {
  MinIntervalLimiter,
  RetryBudget,
  backoffDelay,
  circuitAllows,
  circuitCooldownMs,
  mapWithConcurrency,
  withRetry,
  withTimeout,
} from './reliability';
import { latestCronSlot, nextCheckAfterFailure, nextCheckAfterSuccess } from './scheduling';

const noSleep = async () => {};

describe('backoff', () => {
  it('grows exponentially, is capped, and jitters within [exp/2, exp]', () => {
    expect(backoffDelay(0, { baseMs: 1000, maxMs: 8000, random: () => 0 })).toBe(500);
    expect(backoffDelay(2, { baseMs: 1000, maxMs: 8000, random: () => 1 })).toBe(4000);
    expect(backoffDelay(10, { baseMs: 1000, maxMs: 8000, random: () => 1 })).toBe(8000);
  });
});

describe('withRetry', () => {
  it('retries transient errors and succeeds', async () => {
    let n = 0;
    const r = await withRetry(
      async () => {
        if (++n < 3) throw new ProviderError('HTTP_5XX', 'x');
        return 'ok';
      },
      { retries: 3, backoff: { baseMs: 1, maxMs: 1 }, sleepFn: noSleep },
    );
    expect(r).toEqual({ value: 'ok', attempts: 3 });
  });
  it('never retries BLOCKED or INVALID_RESPONSE', async () => {
    for (const code of ['BLOCKED', 'INVALID_RESPONSE', 'UNSUPPORTED_ROUTE'] as const) {
      let n = 0;
      await expect(
        withRetry(
          async () => {
            n++;
            throw new ProviderError(code, 'x');
          },
          { retries: 5, backoff: { baseMs: 1, maxMs: 1 }, sleepFn: noSleep },
        ),
      ).rejects.toMatchObject({ code });
      expect(n).toBe(1);
    }
  });
  it('stops when the retry budget is exhausted', async () => {
    let n = 0;
    const budget = new RetryBudget(1);
    await expect(
      withRetry(
        async () => {
          n++;
          throw new ProviderError('NETWORK', 'x');
        },
        { retries: 5, backoff: { baseMs: 1, maxMs: 1 }, budget, sleepFn: noSleep },
      ),
    ).rejects.toMatchObject({ code: 'NETWORK' });
    expect(n).toBe(2);
  });
  it('honours Retry-After', async () => {
    const delays: number[] = [];
    let n = 0;
    await withRetry(
      async () => {
        if (++n === 1) throw new ProviderError('RATE_LIMITED', 'x', { retryAfterMs: 30_000 });
        return 1;
      },
      { retries: 1, backoff: { baseMs: 1, maxMs: 1 }, sleepFn: async (ms) => void delays.push(ms) },
    );
    expect(delays).toEqual([30_000]);
  });
});

describe('withTimeout', () => {
  it('times out even if the work ignores its signal', async () => {
    await expect(withTimeout(20, undefined, () => new Promise(() => {}))).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
  });
  it('reports ABORTED when the parent aborts', async () => {
    const c = new AbortController();
    const p = withTimeout(10_000, c.signal, () => new Promise(() => {}));
    c.abort();
    await expect(p).rejects.toMatchObject({ code: 'ABORTED' });
  });
  it('returns the value when fast', async () => {
    expect(await withTimeout(1000, undefined, async () => 7)).toBe(7);
  });
});

describe('circuit breaker', () => {
  it('allows after cooldown (half-open) and doubles cooldown up to a cap', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    expect(
      circuitAllows(
        { consecutiveFailures: 9, circuitOpenUntil: new Date(now.getTime() + 1), circuitOpenCount: 1 },
        now,
      ),
    ).toBe(false);
    expect(circuitAllows({ consecutiveFailures: 9, circuitOpenUntil: now, circuitOpenCount: 1 }, now)).toBe(
      true,
    );
    expect(circuitCooldownMs(1)).toBe(10 * 60_000);
    expect(circuitCooldownMs(2)).toBe(20 * 60_000);
    expect(circuitCooldownMs(10)).toBe(2 * 60 * 60_000);
  });
});

describe('scheduling', () => {
  const now = new Date('2026-11-26T10:00:00Z');
  it('next check after success is one interval later', () => {
    expect(nextCheckAfterSuccess(now, 5).toISOString()).toBe('2026-11-26T10:05:00.000Z');
  });
  it('backs off after failures but never sooner than the interval', () => {
    const e = new ProviderError('NETWORK', 'x');
    const first = nextCheckAfterFailure(now, 5, 1, e, () => 0).getTime() - now.getTime();
    const later = nextCheckAfterFailure(now, 5, 4, e, () => 1).getTime() - now.getTime();
    expect(first).toBe(5 * 60_000);
    expect(later).toBe(40 * 60_000);
    expect(nextCheckAfterFailure(now, 5, 20, e, () => 1).getTime() - now.getTime()).toBe(60 * 60_000);
  });
  it('waits six hours after BLOCKED or unsupported route', () => {
    for (const code of ['BLOCKED', 'UNSUPPORTED_ROUTE'] as const) {
      expect(nextCheckAfterFailure(now, 5, 1, new ProviderError(code, 'x')).getTime() - now.getTime()).toBe(
        6 * 3600_000,
      );
    }
  });
  it('finds the latest cron slot for an offset five-minute schedule', () => {
    expect(latestCronSlot('3-59/5 * * * *', new Date('2026-11-26T10:07:41Z'))?.toISOString()).toBe(
      '2026-11-26T10:03:00.000Z',
    );
    expect(latestCronSlot('3-59/5 * * * *', new Date('2026-11-26T10:02:00Z'))?.toISOString()).toBe(
      '2026-11-26T09:58:00.000Z',
    );
    expect(latestCronSlot('*/10 * * * *', new Date('2026-11-26T10:19:00Z'))?.toISOString()).toBe(
      '2026-11-26T10:10:00.000Z',
    );
    expect(latestCronSlot('0 3 * * *', new Date())).toBeNull();
  });
});

describe('MinIntervalLimiter', () => {
  it('spaces calls per key', async () => {
    let t = 0;
    const l = new MinIntervalLimiter(() => t);
    const start = Date.now();
    await l.wait('a', 30);
    await l.wait('b', 30); // independent key: no wait
    await l.wait('a', 30); // waits ~30ms
    expect(Date.now() - start).toBeGreaterThanOrEqual(25);
    t = 1000;
    await l.wait('a', 30);
  });
});

describe('mapWithConcurrency', () => {
  it('never exceeds the limit', async () => {
    let active = 0;
    let peak = 0;
    await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    });
    expect(peak).toBe(2);
  });
});
