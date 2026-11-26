import { runCycle } from '@tm/monitoring';
import { ApiError, type IdParams, idOf, ok, route } from '@/lib/api';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { logger } from '@/lib/logger';
import { registry } from '@/lib/registry';
import { telegram } from '@/lib/telegram';

// Bounded, HTTP-only provider checks (no browsers) for one request; well under Vercel's function limit.
export const maxDuration = 60;
const MIN_GAP_MS = 60_000;

/** Manual check: runs the same engine as the worker, for one request, right now. */
export const POST = route<IdParams>(async (_req, ctx) => {
  const id = await idOf(ctx);
  const request = await db().monitoringRequest.findFirst({
    where: { id, userId: ctx.user.id },
    include: { targets: { select: { lastCheckedAt: true } } },
  });
  if (!request) throw new ApiError(404, 'NOT_FOUND', 'monitoring request not found');
  if (request.status === 'EXPIRED') throw new ApiError(409, 'EXPIRED', 'این درخواست منقضی شده است');
  const recent = request.targets.some(
    (t) => t.lastCheckedAt && Date.now() - t.lastCheckedAt.getTime() < MIN_GAP_MS,
  );
  if (recent) throw new ApiError(429, 'TOO_SOON', 'این درخواست کمتر از یک دقیقه پیش بررسی شده است');

  const e = env();
  const summary = await runCycle(
    {
      db: db(),
      registry: registry(),
      log: logger(),
      telegram: telegram(),
      envChatId: e.TELEGRAM_CHAT_ID,
    },
    {
      trigger: 'DASHBOARD',
      only: { requestId: id },
      cycleTimeoutMs: 45_000,
      maxConcurrency: 4,
      maxRetries: 1,
    },
  );
  return ok(summary);
});
