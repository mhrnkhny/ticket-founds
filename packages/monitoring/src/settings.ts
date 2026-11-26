import { type AppSettings, DEFAULT_APP_SETTINGS, appSettingsSchema } from '@tm/contracts';
import type { Db } from '@tm/database';

export async function getAppSettings(db: Db): Promise<AppSettings> {
  const row = await db.appSetting.findUnique({ where: { key: 'app' } });
  const parsed = appSettingsSchema.partial().safeParse(row?.value ?? {});
  return { ...DEFAULT_APP_SETTINGS, ...(parsed.success ? parsed.data : {}) };
}

export async function saveAppSettings(db: Db, settings: AppSettings): Promise<void> {
  const value = appSettingsSchema.parse(settings);
  await db.appSetting.upsert({ where: { key: 'app' }, create: { key: 'app', value }, update: { value } });
}

export async function getTelegramChatId(db: Db): Promise<string | null> {
  const row = await db.appSetting.findUnique({ where: { key: 'telegram' } });
  return (row?.value as { chatId?: string } | null)?.chatId ?? null;
}

export async function saveTelegramChatId(db: Db, chatId: string): Promise<void> {
  const value = { chatId };
  await db.appSetting.upsert({
    where: { key: 'telegram' },
    create: { key: 'telegram', value },
    update: { value },
  });
}
