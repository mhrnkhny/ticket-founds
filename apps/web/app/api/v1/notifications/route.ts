import { listNotificationsQuerySchema } from '@tm/contracts';
import { ok, query, route } from '@/lib/api';
import { listNotifications } from '@/lib/queries';

export const GET = route(async (req, { user }) => {
  const { items, meta } = await listNotifications(user.id, query(req, listNotificationsQuerySchema));
  return ok(items, meta);
});
