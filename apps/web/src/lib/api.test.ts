import { describe, expect, it } from 'vitest';
import { ApiError, toApiError } from './api';

describe('toApiError', () => {
  it('keeps the server code and message', () => {
    const err = toApiError(409, { error: { code: 'WINDOW_CLOSED', message: 'Нужен шаблон' } });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('WINDOW_CLOSED');
    expect(err.message).toBe('Нужен шаблон');
  });

  it('falls back by status when the body is not ours', () => {
    expect(toApiError(502, '<html>').code).toBe('INTERNAL');
    expect(toApiError(400, null).code).toBe('VALIDATION_FAILED');
  });
});
