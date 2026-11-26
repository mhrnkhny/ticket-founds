import { listAvailabilityQuerySchema } from '@tm/contracts';
import { ok, query, route } from '@/lib/api';
import { listAvailability } from '@/lib/queries';

export const GET = route(async (req, { user }) => {
  const { items, meta } = await listAvailability(user.id, query(req, listAvailabilityQuerySchema));
  return ok(items, meta);
});
