import { describe, expect, it } from 'vitest';
import { isUuid, uuidv7 } from './uuid7';

describe('uuidv7', () => {
  it('produces a valid v7 UUID with the timestamp in front', () => {
    const id = uuidv7(0x0190_0000_0000);
    expect(isUuid(id)).toBe(true);
    expect(id).toMatch(/^01900000-0000-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
  });

  it('sorts by creation time', () => {
    const a = uuidv7(1_000);
    const b = uuidv7(2_000);
    expect(a < b).toBe(true);
  });

  it('isUuid rejects other strings', () => {
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid("'; DROP TABLE users; --")).toBe(false);
  });
});
