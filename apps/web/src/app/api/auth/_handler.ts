import { type AuthSession } from '@javob/shared';
import { NextResponse } from 'next/server';
import { callAuthApi, clientIp, isSameOrigin, setSessionCookies } from '@/lib/session';

/**
 * Shared body of /api/auth/login and /api/auth/register: forwards the JSON to the API, puts the
 * returned tokens into httpOnly cookies and answers with the user and company only.
 */
export async function forwardAuth(request: Request, path: 'login' | 'register'): Promise<Response> {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Cross-site request' } },
      { status: 403 },
    );
  }
  const input: unknown = await request.json().catch(() => null);
  let result: { status: number; body: unknown };
  try {
    result = await callAuthApi(path, input, clientIp(request));
  } catch {
    return NextResponse.json(
      { error: { code: 'INTERNAL', message: 'API is unavailable' } },
      { status: 502 },
    );
  }
  if (result.status >= 400) return NextResponse.json(result.body, { status: result.status });

  const session = result.body as AuthSession;
  const response = NextResponse.json(
    { user: session.user, tenant: session.tenant },
    { status: result.status },
  );
  setSessionCookies(response.cookies, session);
  return response;
}
