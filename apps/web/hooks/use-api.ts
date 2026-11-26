'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Calls our JSON API and unwraps the { ok, data | error } envelope. */
export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? 'GET',
    headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as
    { ok: true; data: T } | { ok: false; error: { code: string; message: string; details?: unknown } } | null;
  if (!json) throw new ApiClientError(`خطای سرور (${res.status})`, res.status, 'BAD_RESPONSE');
  if (!json.ok) throw new ApiClientError(json.error.message, res.status, json.error.code, json.error.details);
  return json.data;
}

/** Runs a mutation with pending state, toast feedback and a server-component refresh. */
export function useAction() {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  async function run<T>(key: string, fn: () => Promise<T>, success?: string): Promise<T | undefined> {
    setPending(key);
    try {
      const r = await fn();
      if (success) toast.success(success);
      router.refresh();
      return r;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'خطای ناشناخته');
      return undefined;
    } finally {
      setPending(null);
    }
  }
  return { run, pending };
}
