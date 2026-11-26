import { randomUUID } from 'node:crypto';
import { TelegramError, formatTestMessage, resolveChatId } from '@tm/notifications';
import { ApiError, ok, route } from '@/lib/api';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { telegram } from '@/lib/telegram';

/** Verifies the bot token (getMe) and sends a test message to the configured chat. Recorded in history. */
export const POST = route(async () => {
  const e = env();
  const tg = telegram();
  if (!tg) throw new ApiError(409, 'TELEGRAM_NOT_CONFIGURED', 'TELEGRAM_BOT_TOKEN تنظیم نشده است');
  const chatId = await resolveChatId(db(), e.TELEGRAM_CHAT_ID);
  if (!chatId) throw new ApiError(409, 'TELEGRAM_NO_CHAT', 'شناسه چت تلگرام تنظیم نشده است');
  const last = await db().notification.findFirst({ where: { type: 'TEST' }, orderBy: { createdAt: 'desc' } });
  if (last && Date.now() - last.createdAt.getTime() < 10_000)
    throw new ApiError(429, 'TOO_SOON', 'چند ثانیه صبر کنید');

  const message = formatTestMessage(new Date());
  const row = await db().notification.create({
    data: {
      dedupeKey: `test:${randomUUID()}`,
      type: 'TEST',
      message,
      chatId,
      deliveryStatus: 'SENDING',
      attempts: 1,
    },
  });
  try {
    const bot = await tg.getMe();
    const { messageId } = await tg.sendMessage(chatId, message);
    await db().notification.update({
      where: { id: row.id },
      data: { deliveryStatus: 'SENT', sentAt: new Date(), telegramMessageId: String(messageId) },
    });
    return ok({ bot: bot.username, chatId, delivered: true });
  } catch (err) {
    const reason = err instanceof TelegramError ? `${err.status}: ${err.message}` : 'unknown error';
    await db().notification.update({
      where: { id: row.id },
      data: { deliveryStatus: 'FAILED', failureReason: reason },
    });
    throw new ApiError(502, 'TELEGRAM_FAILED', `ارسال ناموفق بود — ${reason}`);
  }
});
