import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Public liveness probe. Reveals nothing beyond up/down. */
export async function GET() {
  try {
    await db().$queryRaw`SELECT 1`;
    return Response.json({
      ok: true,
      data: { status: 'ok', database: 'ok', time: new Date().toISOString() },
    });
  } catch {
    return Response.json(
      { ok: false, error: { code: 'DB_UNAVAILABLE', message: 'database unreachable' } },
      { status: 503 },
    );
  }
}
