import { type TelegramClient, createTelegramClient } from '@tm/notifications';
import { env } from './env';

/** The Bot API client, or null when TELEGRAM_BOT_TOKEN is not configured. */
export function telegram(): TelegramClient | null {
  const e = env();
  return e.TELEGRAM_BOT_TOKEN
    ? createTelegramClient(e.TELEGRAM_BOT_TOKEN, { baseUrl: e.TELEGRAM_API_BASE })
    : null;
}
