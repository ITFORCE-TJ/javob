import { describe, expect, it } from 'vitest';
import { isExpiring, jwtExpiresAt } from './jwt';

const token = (payload: object) =>
  `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;

describe('jwt helpers', () => {
  it('reads exp in milliseconds', () => {
    expect(jwtExpiresAt(token({ exp: 1_800_000_000 }))).toBe(1_800_000_000_000);
    expect(jwtExpiresAt('garbage')).toBeNull();
    expect(jwtExpiresAt(undefined)).toBeNull();
  });

  it('treats missing and nearly expired tokens as expiring', () => {
    const now = 1_800_000_000_000;
    expect(isExpiring(undefined, now)).toBe(true);
    expect(isExpiring(token({ exp: now / 1000 + 10 }), now)).toBe(true);
    expect(isExpiring(token({ exp: now / 1000 + 600 }), now)).toBe(false);
  });
});
