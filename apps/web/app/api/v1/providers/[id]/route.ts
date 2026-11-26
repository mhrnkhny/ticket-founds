import { z } from 'zod';
import { ApiError, type IdParams, idOf, jsonBody, ok, route } from '@/lib/api';
import { db } from '@/lib/db';
import { registry } from '@/lib/registry';

const schema = z.object({ enabled: z.boolean() });

/** Enable/disable a provider. Blocked or unsupported adapters cannot be enabled. */
export const PATCH = route<IdParams>(async (req, ctx) => {
  const { enabled } = schema.parse(await jsonBody(req));
  const provider = await db().provider.findUnique({ where: { id: await idOf(ctx) } });
  if (!provider) throw new ApiError(404, 'NOT_FOUND', 'provider not found');
  const status = registry().get(provider.slug)?.verification.status;
  if (enabled && (!status || status === 'BLOCKED' || status === 'UNSUPPORTED')) {
    throw new ApiError(
      409,
      'PROVIDER_UNUSABLE',
      'این ارائه‌دهنده قابل فعال‌سازی نیست (مسدود یا پشتیبانی‌نشده)',
    );
  }
  return ok(await db().provider.update({ where: { id: provider.id }, data: { enabled } }));
});
