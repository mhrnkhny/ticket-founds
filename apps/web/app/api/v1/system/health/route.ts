import { ok, route } from '@/lib/api';
import { systemHealth } from '@/lib/queries';

export const GET = route(async () => ok(await systemHealth()));
