import { setRequestPaused } from '@tm/monitoring';
import { type IdParams, idOf, ok, route } from '@/lib/api';
import { db } from '@/lib/db';

export const POST = route<IdParams>(async (_req, ctx) =>
  ok(await setRequestPaused(db(), ctx.user.id, await idOf(ctx), false)),
);
