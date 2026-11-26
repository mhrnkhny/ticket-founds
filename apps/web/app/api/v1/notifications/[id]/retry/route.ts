import { dispatchOutbox, requeueNotification } from '@tm/notifications';
import { ApiError, type IdParams, idOf, ok, route } from '@/lib/api';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { logger } from '@/lib/logger';
import { telegram } from '@/lib/telegram';

/** Manual recovery: re-queue a FAILED notification and try to deliver it immediately. */
export const POST = route<IdParams>(async (_req, ctx) => {
  const id = await idOf(ctx);
  const n = await db().notification.findFirst({
    where: { id, OR: [{ request: { userId: ctx.user.id } }, { requestId: null }] },
  });
  if (!n) throw new ApiError(404, 'NOT_FOUND', 'notification not found');
  if (!(await requeueNotification(db(), id)))
    throw new ApiError(409, 'NOT_RETRYABLE', 'فقط اعلان‌های ناموفق قابل ارسال مجدد هستند');
  const e = env();
  const result = await dispatchOutbox(
    { db: db(), telegram: telegram(), envChatId: e.TELEGRAM_CHAT_ID, log: logger() },
    { ids: [id] },
  );
  return ok(result);
});
