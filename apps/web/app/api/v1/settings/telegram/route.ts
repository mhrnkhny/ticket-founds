import { telegramSettingsSchema } from '@tm/contracts';
import { saveTelegramChatId } from '@tm/monitoring';
import { jsonBody, ok, route } from '@/lib/api';
import { db } from '@/lib/db';

/** Only the chat id is stored in the database; the bot token stays an environment secret. */
export const PUT = route(async (req) => {
  const { chatId } = telegramSettingsSchema.parse(await jsonBody(req));
  await saveTelegramChatId(db(), chatId);
  return ok({ chatId });
});
