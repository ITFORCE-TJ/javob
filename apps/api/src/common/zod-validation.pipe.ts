import { HttpException, HttpStatus, type PipeTransform } from '@nestjs/common';
import { type ZodType } from 'zod';

/**
 * Validates a body/param with a zod schema: `@Body(new ZodValidationPipe(schema)) body`.
 * Errors become VALIDATION_FAILED with `details.fields` = { "path.to.field": "message" }.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const path = issue.path.join('.') || '_';
      fields[path] ??= issue.message;
    }
    throw new HttpException(
      { error: { code: 'VALIDATION_FAILED', message: 'Invalid request', details: { fields } } },
      HttpStatus.BAD_REQUEST,
    );
  }
}
