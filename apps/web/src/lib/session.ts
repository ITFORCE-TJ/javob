import { type AuthSession } from '@javob/shared';
import { cookies } from 'next/headers';
import { type NextResponse } from 'next/server';
import { toApiError } from './api';

/**
 * Server-side session for the web app: the API's tokens live only in httpOnly cookies on the web
 * domain, so browser JavaScript never sees them. Route handlers under /api/auth set them; proxy.ts
 * refreshes them; server components call the API with `serverApi`.
 */
export const ACCESS_COOKIE = 'javob_at';
export const REFRESH_COOKIE = 'javob_rt';

/** The API as seen from the Next.js server (inside docker: http://api:4000). */
export const INTERNAL_API_URL =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

const secure = process.env.NODE_ENV === 'production';

type CookieTarget = Pick<NextResponse['cookies'], 'set' | 'delete'>;

export function setSessionCookies(target: CookieTarget, session: AuthSession): void {
  const base = { httpOnly: true, secure, sameSite: 'lax' as const, path: '/' };
  target.set(ACCESS_COOKIE, session.accessToken, {
    ...base,
    expires: new Date(session.accessTokenExpiresAt),
  });
  target.set(REFRESH_COOKIE, session.refreshToken, {
    ...base,
    expires: new Date(session.refreshTokenExpiresAt),
  });
}

export function clearSessionCookies(target: CookieTarget): void {
  target.delete(ACCESS_COOKIE);
  target.delete(REFRESH_COOKIE);
}

/** Calls /api/v1 from the server with the user's access token. Throws ApiError on failure. */
export async function serverApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  const res = await fetch(`${INTERNAL_API_URL}/api/v1${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const body: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (!res.ok) throw toApiError(res.status, body);
  return body as T;
}

/** Calls an auth endpoint of the API and returns status + parsed body (no cookies involved). */
export async function callAuthApi(
  path: string,
  body: unknown,
  forwardedFor?: string | null,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${INTERNAL_API_URL}/api/v1/auth/${path}`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}),
    },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    body: res.status === 204 ? undefined : await res.json().catch(() => undefined),
  };
}

/** Rejects cross-site posts to the auth route handlers (login CSRF). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return request.headers.get('sec-fetch-site') !== 'cross-site';
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Client IP for the API's rate limits: the last hop our reverse proxy appended. */
export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  const last = forwarded?.split(',').pop()?.trim();
  return last || request.headers.get('x-real-ip');
}
