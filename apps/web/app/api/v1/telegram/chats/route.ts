import { TelegramError } from '@tm/notifications';
import { ApiError, ok, route } from '@/lib/api';
import { telegram } from '@/lib/telegram';

/**
 * Groups, channels and private chats the bot saw in the last ~24 h (Telegram keeps updates that long).
 * Adding the bot to a group always produces such an update, so the group shows up here to be picked.
 */
export const GET = route(async () => {
  const tg = telegram();
  if (!tg) throw new ApiError(409, 'TELEGRAM_NOT_CONFIGURED', 'TELEGRAM_BOT_TOKEN تنظیم نشده است');
  try {
    return ok(await tg.recentChats());
  } catch (e) {
    if (e instanceof TelegramError && e.status === 409) {
      throw new ApiError(
        409,
        'TELEGRAM_WEBHOOK',
        'برای این ربات webhook فعال است؛ فهرست گفتگوها در دسترس نیست',
      );
    }
    throw new ApiError(502, 'TELEGRAM_FAILED', e instanceof Error ? e.message : 'Telegram error');
  }
});
