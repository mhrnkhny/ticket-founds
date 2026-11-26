import { listRequestsQuerySchema } from '@tm/contracts';
import { createMonitoringRequest } from '@tm/monitoring';
import { jsonBody, ok, query, route } from '@/lib/api';
import { db } from '@/lib/db';
import { listRequests } from '@/lib/queries';
import { registry } from '@/lib/registry';

export const GET = route(async (req, { user }) => {
  const { items, meta } = await listRequests(user.id, query(req, listRequestsQuerySchema));
  return ok(items, meta);
});

export const POST = route(async (req, { user }) => {
  const created = await createMonitoringRequest(db(), registry(), user.id, await jsonBody(req));
  return ok(created, undefined, 201);
});
