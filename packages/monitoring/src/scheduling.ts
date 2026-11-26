import type { ProviderError } from '@tm/contracts';
import { backoffDelay } from './reliability';

const MIN = 60_000;

export function nextCheckAfterSuccess(now: Date, intervalMinutes: number): Date {
  return new Date(now.getTime() + intervalMinutes * MIN);
}

/**
 * When to retry a target after a failed check. Transient errors back off exponentially from the
 * request interval up to 1h. Blocked/permanent errors wait 6h so we never hammer a provider that refused us.
 */
export function nextCheckAfterFailure(
  now: Date,
  intervalMinutes: number,
  consecutiveFailures: number,
  error: ProviderError,
  random: () => number = Math.random,
): Date {
  if (error.code === 'BLOCKED' || error.requestScoped) return new Date(now.getTime() + 6 * 60 * MIN);
  const retryAfter = error.details.retryAfterMs ?? 0;
  const delay = backoffDelay(Math.max(0, consecutiveFailures - 1), {
    baseMs: intervalMinutes * MIN,
    maxMs: Math.max(60 * MIN, intervalMinutes * MIN),
    random,
  });
  return new Date(now.getTime() + Math.max(delay, retryAfter, intervalMinutes * MIN));
}

/** The latest slot <= `at` of a GitHub-style cron whose only non-* field is the minute. */
export function latestCronSlot(cron: string, at: Date): Date | null {
  const [minuteField, ...rest] = cron.trim().split(/\s+/);
  // shortcut: only minute-field crons ("3-59/5 * * * *") are understood, which is all the workflow uses.
  if (!minuteField || rest.length !== 4 || rest.some((f) => f !== '*')) return null;
  const minutes = new Set<number>();
  for (const part of minuteField.split(',')) {
    const m = part.match(/^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/);
    if (!m) return null;
    const start = m[1] === '*' ? 0 : Number(m[1]);
    const end = m[2] !== undefined ? Number(m[2]) : m[1] === '*' || m[3] ? 59 : start;
    const step = m[3] ? Number(m[3]) : 1;
    for (let v = start; v <= end; v += step) minutes.add(v);
  }
  const t = new Date(at);
  t.setUTCSeconds(0, 0);
  for (let i = 0; i < 24 * 60; i++) {
    if (minutes.has(t.getUTCMinutes())) return t;
    t.setTime(t.getTime() - MIN);
  }
  return null;
}
