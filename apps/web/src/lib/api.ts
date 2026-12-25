import { type ApiErrorBody, type ErrorCode, isApiErrorBody } from '@javob/shared';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Turns any failed response body into an ApiError with one of our codes. */
export function toApiError(status: number, body: unknown): ApiError {
  if (isApiErrorBody(body)) {
    const { code, message, details } = (body as ApiErrorBody).error;
    return new ApiError(status, code, message, details);
  }
  return new ApiError(status, status >= 500 ? 'INTERNAL' : 'VALIDATION_FAILED', `HTTP ${status}`);
}

/**
 * Typed fetch for REST /api/v1 from the browser. Signed-in data is loaded on the server with
 * `serverApi` (lib/session.ts), which sends the access token from the httpOnly cookie.
 * The tenant always comes from the token on the server, never from a parameter here.
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}/api/v1${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
    credentials: 'include',
  });
  const body: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (!res.ok) throw toApiError(res.status, body);
  return body as T;
}
