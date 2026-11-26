import { ok, route } from '@/lib/api';
import { providersWithMetrics } from '@/lib/queries';

export const GET = route(async () => ok(await providersWithMetrics()));
