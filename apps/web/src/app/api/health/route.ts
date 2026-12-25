import type { HealthResponse } from '@javob/shared';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  const body: HealthResponse = {
    status: 'ok',
    service: 'javob-web',
    version: process.env.APP_VERSION ?? '0.0.0',
    uptimeSec: Math.round(process.uptime()),
  };
  return Response.json(body);
}
