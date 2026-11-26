import { appSettingsSchema } from '@tm/contracts';
import { getAppSettings, saveAppSettings } from '@tm/monitoring';
import { jsonBody, ok, route } from '@/lib/api';
import { db } from '@/lib/db';

export const GET = route(async () => ok(await getAppSettings(db())));

export const PUT = route(async (req) => {
  const settings = appSettingsSchema.parse(await jsonBody(req));
  await saveAppSettings(db(), settings);
  return ok(settings);
});
