import { ProviderError, type ProviderContext, toProviderError } from '@tm/contracts';
import type { z } from 'zod';

export const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CAPTCHA_HINT = /captcha|arcaptcha|recaptcha|challenge/i;

function retryAfterMs(res: Response): number | undefined {
  const v = res.headers.get('retry-after');
  if (!v) return undefined;
  const s = Number(v);
  return Number.isFinite(s) ? s * 1000 : undefined;
}

/**
 * Fetches and parses JSON, classifying failures so the engine can decide what to retry.
 * 401/403 and any CAPTCHA signal are BLOCKED (never retried aggressively, never bypassed).
 * `allowStatus` lets an adapter read documented error bodies (e.g. Safar724's 400 DatesDoNotMatch).
 */
export async function fetchJson(
  ctx: ProviderContext,
  url: string,
  init: RequestInit = {},
  allowStatus: readonly number[] = [],
): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await ctx.fetch(url, {
      ...init,
      signal: ctx.signal,
      redirect: 'follow',
      headers: { 'user-agent': BROWSER_UA, accept: 'application/json, text/plain, */*', ...init.headers },
    });
  } catch (e) {
    throw toProviderError(e);
  }
  const text = await res.text().catch(() => '');
  if (res.headers.get('x-captcha-required') === 'true' || (res.status >= 400 && CAPTCHA_HINT.test(text))) {
    throw new ProviderError('BLOCKED', `provider requires a CAPTCHA (HTTP ${res.status})`, {
      httpStatus: res.status,
    });
  }
  if (!allowStatus.includes(res.status)) {
    if (res.status === 401 || res.status === 403) {
      throw new ProviderError('BLOCKED', `access denied by provider (HTTP ${res.status})`, {
        httpStatus: res.status,
      });
    }
    if (res.status === 429) {
      throw new ProviderError('RATE_LIMITED', 'provider rate limit (HTTP 429)', {
        httpStatus: 429,
        retryAfterMs: retryAfterMs(res) ?? 60_000,
      });
    }
    if (res.status >= 500) {
      throw new ProviderError('HTTP_5XX', `provider server error (HTTP ${res.status})`, {
        httpStatus: res.status,
      });
    }
    if (!res.ok) {
      throw new ProviderError('INVALID_RESPONSE', `unexpected HTTP ${res.status}`, {
        httpStatus: res.status,
      });
    }
  }
  try {
    return { status: res.status, body: JSON.parse(text) };
  } catch {
    // An HTML page where JSON was expected is almost always a WAF/challenge page.
    if (/^\s*</.test(text))
      throw new ProviderError('BLOCKED', 'provider returned an HTML page instead of JSON');
    throw new ProviderError('INVALID_RESPONSE', 'response is not valid JSON');
  }
}

/** Validates an external payload; a shape change is an INVALID_RESPONSE, never "no tickets". */
export function parseWith<T extends z.ZodType>(schema: T, body: unknown, what: string): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new ProviderError(
      'INVALID_RESPONSE',
      `${what}: unexpected response shape at "${first?.path.join('.')}" (${first?.message})`,
    );
  }
  return r.data;
}

/** "2026-12-08T07:45:00" (Tehran wall-clock, no offset) → ISO instant. */
export function tehranLocalToIso(local: string): string | null {
  const m = local.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}${m[3] ?? ':00'}+03:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function isoOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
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
