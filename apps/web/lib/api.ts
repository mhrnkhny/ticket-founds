import { NotFoundError, ValidationError } from '@tm/contracts';
import { NextResponse } from 'next/server';
import { ZodError, type z } from 'zod';
import { env } from './env';
import { logger } from './logger';
import { type SessionUser, getSessionUser } from './session';

/** Consistent envelope: { ok: true, data, meta? } | { ok: false, error: { code, message, details? } }. */
export function ok<T>(data: T, meta?: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ok: true, data, ...(meta ? { meta } : {}) }, { status });
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

function fail(status: number, code: string, message: string, details?: unknown) {
  return NextResponse.json(
    { ok: false, error: { code, message, ...(details ? { details } : {}) } },
    { status },
  );
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence for cookie-authenticated mutations: the browser always sends Origin on cross-site POSTs,
 * so we require it to match the app origin (SameSite=Lax cookies are the second layer).
 */
function assertSameOrigin(req: Request) {
  if (!MUTATING.has(req.method)) return;
  const origin = req.headers.get('origin');
  const allowed = new URL(env().NEXT_PUBLIC_APP_URL).origin;
  if (!origin || origin !== allowed) throw new ApiError(403, 'CSRF', 'cross-origin request rejected');
}

type Handler<C> = (req: Request, ctx: C & { user: SessionUser }) => Promise<Response>;

/** Wraps a route handler with authentication, CSRF origin check and error mapping. */
export function route<C = object>(handler: Handler<C>, opts: { public?: boolean } = {}) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const user = await getSessionUser();
      if (!user && !opts.public) throw new ApiError(401, 'UNAUTHORIZED', 'authentication required');
      return await handler(req, { ...ctx, user: user! });
    } catch (e) {
      if (e instanceof ApiError) return fail(e.status, e.code, e.message, e.details);
      if (e instanceof ValidationError) return fail(422, 'VALIDATION_ERROR', e.message, e.issues);
      if (e instanceof ZodError) return fail(422, 'VALIDATION_ERROR', 'invalid input', e.issues);
      if (e instanceof NotFoundError) return fail(404, 'NOT_FOUND', e.message);
      logger().error('api error', { path: new URL(req.url).pathname, error: e });
      return fail(500, 'INTERNAL_ERROR', 'internal server error');
    }
  };
}

export async function jsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ApiError(400, 'BAD_JSON', 'request body must be valid JSON');
  }
}

export function query<T extends z.ZodType>(req: Request, schema: T): z.infer<T> {
  return schema.parse(Object.fromEntries(new URL(req.url).searchParams));
}

export type IdParams = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function idOf(ctx: IdParams): Promise<string> {
  const { id } = await ctx.params;
  if (!UUID.test(id)) throw new ApiError(404, 'NOT_FOUND', 'not found');
  return id;
}
