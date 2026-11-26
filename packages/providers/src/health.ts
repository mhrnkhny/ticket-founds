import type { ProviderContext, ProviderHealthResult } from '@tm/contracts';
import { BROWSER_UA } from './http';

/** Cheap reachability probe of one public endpoint. It proves the host answers, not that search works. */
export async function websiteHealthCheck(ctx: ProviderContext, url: string): Promise<ProviderHealthResult> {
  const started = Date.now();
  try {
    const res = await ctx.fetch(url, { signal: ctx.signal, headers: { 'user-agent': BROWSER_UA } });
    await res.body?.cancel();
    return {
      ok: res.status < 400,
      latencyMs: Date.now() - started,
      message: res.status < 400 ? null : `HTTP ${res.status}`,
      checkedAt: new Date().toISOString(),
    };
  } catch (e) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: e instanceof Error ? e.message : String(e),
      checkedAt: new Date().toISOString(),
    };
  }
}
