import { describe, expect, it } from 'vitest';
import { isApiErrorBody } from './errors.js';

describe('isApiErrorBody', () => {
  it('accepts a well-formed error body', () => {
    expect(isApiErrorBody({ error: { code: 'WINDOW_CLOSED', message: 'Use a template' } })).toBe(
      true,
    );
  });

  it('rejects unknown codes and wrong shapes', () => {
    expect(isApiErrorBody({ error: { code: 'NOPE', message: 'x' } })).toBe(false);
    expect(isApiErrorBody({ error: 'boom' })).toBe(false);
    expect(isApiErrorBody(null)).toBe(false);
  });
});
