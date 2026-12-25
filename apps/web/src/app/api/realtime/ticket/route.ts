import { type AuthSession, type RealtimeTicket } from '@javob/shared';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { API_URL } from '@/lib/api';
import { type RealtimeConnectInfo } from '@/lib/realtime-types';
import { isExpiring } from '@/lib/jwt';
import {
  ACCESS_COOKIE,
  callAuthApi,
  clientIp,
  INTERNAL_API_URL,
  isSameOrigin,
  REFRESH_COOKIE,
  setSessionCookies,
} from '@/lib/session';

/**
 * Gives the browser a single-use WebSocket ticket. The access token stays in the httpOnly cookie:
 * this handler (on the web server) asks the API for the ticket, refreshing the session first if
 * the access token is about to expire (route handlers are not covered by proxy.ts).
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Cross-site request' } },
      { status: 403 },
    );
  }
  const jar = await cookies();
  let access = jar.get(ACCESS_COOKIE)?.value;
  let refreshed: AuthSession | null = null;
  if (isExpiring(access)) {
    const refreshToken = jar.get(REFRESH_COOKIE)?.value;
    const result = refreshToken
      ? await callAuthApi('refresh', { refreshToken }, clientIp(request)).catch(() => null)
      : null;
    if (result?.status !== 200) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Session expired' } },
        { status: 401 },
      );
    }
    refreshed = result.body as AuthSession;
    access = refreshed.accessToken;
  }

  const res = await fetch(`${INTERNAL_API_URL}/api/v1/realtime/ticket`, {
    method: 'POST',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${access}` },
  }).catch(() => null);
  if (!res) {
    return NextResponse.json(
      { error: { code: 'INTERNAL', message: 'API is unavailable' } },
      { status: 502 },
    );
  }
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok) return NextResponse.json(body, { status: res.status });

  const response = NextResponse.json({
    ...(body as RealtimeTicket),
    url: API_URL,
  } satisfies RealtimeConnectInfo);
  if (refreshed) setSessionCookies(response.cookies, refreshed);
  return response;
}
