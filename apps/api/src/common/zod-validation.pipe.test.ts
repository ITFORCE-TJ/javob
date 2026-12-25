import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe';

const pipe = new ZodValidationPipe(z.object({ email: z.email(), age: z.number().optional() }));

describe('ZodValidationPipe', () => {
  it('returns the parsed value', () => {
    expect(pipe.transform({ email: 'a@b.tj', extra: 1 })).toEqual({ email: 'a@b.tj' });
  });

  it('throws VALIDATION_FAILED with field messages', () => {
    try {
      pipe.transform({ email: 'nope' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const body = (error as HttpException).getResponse() as {
        error: { code: string; details: { fields: Record<string, string> } };
      };
      expect(body.error.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(body.error.details.fields)).toEqual(['email']);
    }
  });
});
