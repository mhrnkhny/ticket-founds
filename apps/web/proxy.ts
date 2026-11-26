import { getSessionCookie } from 'better-auth/cookies';
import { type NextRequest, NextResponse } from 'next/server';

/**
 * Optimistic auth gate: no session cookie → login page. The real session check happens in every page
 * (requireUser) and API route (route()), so a forged cookie gets nothing.
 */
export function proxy(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json(
      { ok: false, error: { code: 'UNAUTHORIZED', message: 'authentication required' } },
      { status: 401 },
    );
  }
  return NextResponse.redirect(new URL('/login', request.url));
}

export const config = {
  // Everything except auth endpoints, public health, login/setup and static assets.
  matcher: ['/((?!api/auth|api/v1/health|login|setup|_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
