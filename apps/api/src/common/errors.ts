import { HttpException, HttpStatus } from '@nestjs/common';
import { type ErrorCode } from '@javob/shared';
import { Prisma } from '../generated/prisma/client';

/** `new HttpException({ error: { code, message, details } }, status)` in one call. */
export function apiError(
  status: HttpStatus,
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): HttpException {
  return new HttpException({ error: { code, message, ...(details ? { details } : {}) } }, status);
}

export const notFound = (message = 'Not found') =>
  apiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', message);

/** Unique constraint violation (P2002). */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
