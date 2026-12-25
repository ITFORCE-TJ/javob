import * as Sentry from '@sentry/node';
import { type Env } from '../config/env';

let enabled = false;

/** Event fields that can hold customer or staff data. Sentry gets stack traces, not conversations. */
type ScrubbableEvent = {
  request?: {
    data?: unknown;
    cookies?: unknown;
    headers?: Record<string, string>;
    query_string?: unknown;
  };
  user?: unknown;
  extra?: unknown;
  breadcrumbs?: Array<{ category?: string; data?: unknown; message?: string }>;
};

/** Removes request bodies, cookies, auth headers, query strings, user data and breadcrumb payloads. */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.query_string;
    const ua = event.request.headers?.['user-agent'];
    event.request.headers = ua ? { 'user-agent': ua } : {};
  }
  delete event.user;
  delete event.extra;
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((b) => ({
      category: b.category,
      message: b.message?.slice(0, 200),
    }));
  }
  return event;
}

/** Starts Sentry when SENTRY_DSN is set (API and worker). No personal data is sent (security checklist). */
export function initSentry(
  env: Pick<Env, 'SENTRY_DSN' | 'SENTRY_ENVIRONMENT' | 'NODE_ENV' | 'APP_VERSION'>,
  serverName: 'api' | 'worker',
): boolean {
  if (!env.SENTRY_DSN || env.NODE_ENV === 'test') return false;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    release: `javob@${env.APP_VERSION}`,
    serverName,
    // Collect no user info, cookies, headers, query strings or bodies (scrubEvent is a second net).
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
    },
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
  });
  enabled = true;
  return true;
}

export function captureError(error: unknown, tags?: Record<string, string>): void {
  if (!enabled) return;
  Sentry.captureException(error, tags ? { tags } : undefined);
}

export function captureAlert(message: string, key: string): void {
  if (!enabled) return;
  Sentry.captureMessage(message, { level: 'error', tags: { alert: key } });
}

export async function flushSentry(): Promise<void> {
  if (enabled) await Sentry.flush(2000).catch(() => undefined);
}
