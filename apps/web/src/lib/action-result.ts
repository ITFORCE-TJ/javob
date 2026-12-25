import { type ErrorCode } from '@javob/shared';
import { ApiError } from './api';

/** What a server action returns to the browser: data, or our error code and a message. */
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string; status: number } };

export async function toResult<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        error: { code: error.code, message: error.message, status: error.status },
      };
    }
    return { ok: false, error: { code: 'INTERNAL', message: 'Сервис недоступен', status: 502 } };
  }
}
