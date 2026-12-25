import { type AuthSession } from '@javob/shared';
import { type NextRequest, NextResponse } from 'next/server';
import { isExpiring } from '@/lib/jwt';
import {
  ACCESS_COOKIE,
  callAuthApi,
  clientIp,
  REFRESH_COOKIE,
  setSessionCookies,
} from '@/lib/session';

const AUTH_PAGES = ['/login', '/register'];
/** Open to everyone, signed in or not (the Meta app links to them). */
const PUBLIC_PAGES = ['/privacy', '/data-deletion'];

/**
 * Keeps the session alive and guards pages: a missing or expiring access token is refreshed with
 * the refresh cookie before the page renders; without a valid session, app pages go to /login.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PAGES.includes(pathname)) return NextResponse.next();
  const isAuthPage = AUTH_PAGES.includes(pathname);
  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!isExpiring(access)) {
    return isAuthPage ? NextResponse.redirect(new URL('/inbox', request.url)) : NextResponse.next();
  }

  let refreshRejected = false;
  if (refreshToken) {
    const refreshed = await callAuthApi('refresh', { refreshToken }, clientIp(request)).catch(
      () => null,
    );
    refreshRejected = refreshed?.status === 401;
    if (refreshed?.status === 200) {
      const session = refreshed.body as AuthSession;
      if (isAuthPage) {
        const res = NextResponse.redirect(new URL('/inbox', request.url));
        setSessionCookies(res.cookies, session);
        return res;
      }
      // Let this request's server components see the new access token too.
      request.cookies.set(ACCESS_COOKIE, session.accessToken);
      const res = NextResponse.next({ request: { headers: request.headers } });
      setSessionCookies(res.cookies, session);
      return res;
    }
  }

  if (isAuthPage) return NextResponse.next();
  const login = new URL('/login', request.url);
  if (pathname !== '/') login.searchParams.set('next', `${pathname}${search}`);
  const res = NextResponse.redirect(login);
  // Keep the cookies if the API was only unreachable; drop them if it rejected the session.
  if (refreshRejected) {
    res.cookies.delete(ACCESS_COOKIE);
    res.cookies.delete(REFRESH_COOKIE);
  }
  return res;
}

export const config = {
  // Pages only: not route handlers, Next internals or static files.
  matcher: ['/((?!api/|_next/|favicon.ico|.*\\.[a-z0-9]+$).*)'],
};
