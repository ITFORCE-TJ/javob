import { ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { toApiError } from './api-exception.filter';

describe('toApiError', () => {
  it('maps Nest HTTP exceptions to our error codes', () => {
    expect(toApiError(new NotFoundException('No such conversation'))).toEqual({
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: 'No such conversation' } },
    });
  });

  it('passes through errors already in the API shape', () => {
    const body = { error: { code: 'WINDOW_CLOSED' as const, message: 'Template needed' } };
    expect(toApiError(new HttpException(body, 409))).toEqual({ status: 409, body });
    expect(toApiError(new ConflictException()).body.error.code).toBe('CONFLICT');
  });

  it('hides details of unknown errors', () => {
    expect(toApiError(new Error('password=secret'))).toEqual({
      status: 500,
      body: { error: { code: 'INTERNAL', message: 'Internal server error' } },
    });
  });
});
