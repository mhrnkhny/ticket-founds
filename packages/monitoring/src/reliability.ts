import { ProviderError, toProviderError } from '@tm/contracts';

export interface BackoffOptions {
  baseMs: number;
  maxMs: number;
  /** Returns [0,1). Injectable for deterministic tests. */
  random?: () => number;
}

/** Exponential backoff with "full jitter": uniform in [base*2^attempt/2, base*2^attempt], capped. */
export function backoffDelay(
  attempt: number,
  { baseMs, maxMs, random = Math.random }: BackoffOptions,
): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.round(exp / 2 + random() * (exp / 2));
}

export class RetryBudget {
  constructor(private remaining: number) {}
  take(): boolean {
    if (this.remaining <= 0) return false;
    this.remaining--;
    return true;
  }
  get left() {
    return this.remaining;
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new ProviderError('ABORTED', 'aborted'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new ProviderError('ABORTED', 'aborted'));
      },
      { once: true },
    );
  });

export interface RetryOptions {
  retries: number;
  backoff: BackoffOptions;
  budget?: RetryBudget;
  signal?: AbortSignal;
  onRetry?: (err: ProviderError, attempt: number, delayMs: number) => void;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** Retries only transient provider errors. BLOCKED / INVALID_RESPONSE / route errors fail fast. */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: RetryOptions,
): Promise<{ value: T; attempts: number }> {
  const doSleep = opts.sleepFn ?? sleep;
  for (let attempt = 0; ; attempt++) {
    try {
      return { value: await fn(attempt), attempts: attempt + 1 };
    } catch (raw) {
      const err = toProviderError(raw);
      const canRetry =
        err.retryable && attempt < opts.retries && !opts.signal?.aborted && (opts.budget?.take() ?? true);
      if (!canRetry) throw Object.assign(err, { attempts: attempt + 1 });
      const delay = Math.max(err.details.retryAfterMs ?? 0, backoffDelay(attempt, opts.backoff));
      opts.onRetry?.(err, attempt + 1, delay);
      await doSleep(delay, opts.signal);
    }
  }
}

/** Runs fn with a hard timeout; the signal passed to fn aborts on timeout or on the parent signal. */
export async function withTimeout<T>(
  ms: number,
  parent: AbortSignal | undefined,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const signal = parent ? AbortSignal.any([parent, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  // Race against the signal too: an adapter that ignores its signal must not hang the worker.
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () =>
      reject(
        parent?.aborted
          ? new ProviderError('ABORTED', 'aborted')
          : new ProviderError('TIMEOUT', `timed out after ${ms}ms`),
      );
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  aborted.catch(() => {}); // never an unhandled rejection when fn wins the race
  try {
    return await Promise.race([fn(signal), aborted]);
  } catch (e) {
    if (signal.aborted && !parent?.aborted) throw new ProviderError('TIMEOUT', `timed out after ${ms}ms`);
    throw e;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

// ───────────── Circuit breaker (state persisted on the Provider row) ─────────────

export interface CircuitState {
  consecutiveFailures: number;
  circuitOpenUntil: Date | null;
  circuitOpenCount: number;
}

export const CIRCUIT = { failureThreshold: 5, baseCooldownMs: 10 * 60_000, maxCooldownMs: 2 * 60 * 60_000 };

export function circuitAllows(state: CircuitState, now: Date): boolean {
  return !state.circuitOpenUntil || state.circuitOpenUntil <= now; // past cooldown = half-open trial
}

/** Cooldown after the n-th consecutive opening of the circuit: 10 min doubling up to 2 h. */
export function circuitCooldownMs(opens: number): number {
  return Math.min(CIRCUIT.maxCooldownMs, CIRCUIT.baseCooldownMs * 2 ** Math.max(0, opens - 1));
}

// ───────────── Per-provider rate limiting within one process ─────────────

export class MinIntervalLimiter {
  private next = new Map<string, number>();
  constructor(private now: () => number = Date.now) {}
  /** Reserves the next slot for key and resolves when it is due. */
  async wait(key: string, minIntervalMs: number, signal?: AbortSignal): Promise<void> {
    const t = this.now();
    const slot = Math.max(t, this.next.get(key) ?? 0);
    this.next.set(key, slot + minIntervalMs);
    if (slot > t) await sleep(slot - t, signal);
  }
}

/** Minimal bounded-concurrency map that never rejects: per-item errors are the caller's job. */
export async function mapWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]!);
  });
  await Promise.all(workers);
}
