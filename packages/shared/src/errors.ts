/** Error codes returned in `{ "error": { "code", "message", "details" } }`. */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'INVALID_CREDENTIALS',
  'COMPANY_REQUIRED',
  'TENANT_SUSPENDED',
  'FORBIDDEN',
  'FORBIDDEN_TENANT',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'WINDOW_CLOSED',
  'CHANNEL_DISCONNECTED',
  'CHANNEL_TOKEN_INVALID',
  'CHANNEL_API_ERROR',
  'TEMPLATE_REQUIRED',
  'NOT_CONFIGURED',
  'PLAN_LIMIT',
  'ASSIGNED_TO_OTHER',
  'UNSUPPORTED_FILE',
  'URL_NOT_ALLOWED',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const error = (value as { error: unknown }).error;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    (ERROR_CODES as readonly string[]).includes((error as { code: string }).code) &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}
