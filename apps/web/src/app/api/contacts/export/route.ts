import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { ACCESS_COOKIE, INTERNAL_API_URL } from '@/lib/session';

/**
 * Downloads the company's contacts as CSV (owners and admins; the API checks the role). The access
 * token stays in the httpOnly cookie: this handler asks the API and passes the file through.
 */
export async function GET(request: Request): Promise<Response> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return NextResponse.redirect(new URL('/login', request.url), 303);
  const res = await fetch(`${INTERNAL_API_URL}/api/v1/contacts/export.csv`, {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (!res) {
    return NextResponse.json(
      { error: { code: 'INTERNAL', message: 'API is unavailable' } },
      { status: 502 },
    );
  }
  if (!res.ok) return new NextResponse(await res.text(), { status: res.status });
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(res.body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="javob-contacts-${date}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
