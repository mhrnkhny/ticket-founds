import { deleteMonitoringRequest, updateMonitoringRequest } from '@tm/monitoring';
import { ApiError, type IdParams, idOf, jsonBody, ok, route } from '@/lib/api';
import { db } from '@/lib/db';
import { requestDetail } from '@/lib/queries';
import { registry } from '@/lib/registry';

export const GET = route<IdParams>(async (_req, ctx) => {
  const detail = await requestDetail(ctx.user.id, await idOf(ctx));
  if (!detail) throw new ApiError(404, 'NOT_FOUND', 'monitoring request not found');
  return ok(detail);
});

export const PATCH = route<IdParams>(async (req, ctx) =>
  ok(await updateMonitoringRequest(db(), registry(), ctx.user.id, await idOf(ctx), await jsonBody(req))),
);

export const DELETE = route<IdParams>(async (_req, ctx) => {
  await deleteMonitoringRequest(db(), ctx.user.id, await idOf(ctx));
  return ok({ deleted: true });
});
