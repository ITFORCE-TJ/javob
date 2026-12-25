import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { callAuthApi, clearSessionCookies, isSameOrigin, REFRESH_COOKIE } from '@/lib/session';

/** Revokes the refresh token in the API (best effort) and clears the cookies. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Cross-site request' } },
      { status: 403 },
    );
  }
  const refreshToken = (await cookies()).get(REFRESH_COOKIE)?.value;
  if (refreshToken) await callAuthApi('logout', { refreshToken }).catch(() => undefined);
  const response = new NextResponse(null, { status: 204 });
  clearSessionCookies(response.cookies);
  return response;
}
