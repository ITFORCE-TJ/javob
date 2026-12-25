import { describe, expect, it } from 'vitest';
import { type Env } from '../config/env';
import { TokensService } from './tokens.service';

const env = {
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'r'.repeat(32),
  JWT_ACCESS_TTL: 900,
  JWT_REFRESH_TTL: 86_400,
} as Env;
const tokens = new TokensService(env);
const ids = {
  userId: '01900000-0000-7000-8000-000000000001',
  tenantId: '01900000-0000-7000-8000-000000000002',
};

describe('TokensService', () => {
  it('round-trips access claims', async () => {
    const { token, expiresAt } = await tokens.signAccess({ ...ids, role: 'admin' });
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now() + 800_000);
    expect(await tokens.verifyAccess(token)).toEqual({ ...ids, role: 'admin' });
  });

  it('does not accept a refresh token as an access token or the other way round', async () => {
    const refresh = await tokens.signRefresh(
      { ...ids, tokenId: '01900000-0000-7000-8000-000000000003' },
      tokens.refreshExpiry(),
    );
    const access = await tokens.signAccess({ ...ids, role: 'owner' });
    expect(await tokens.verifyAccess(refresh.token)).toBeNull();
    expect(await tokens.verifyRefresh(access.token)).toBeNull();
    expect((await tokens.verifyRefresh(refresh.token))?.tokenId).toBe(
      '01900000-0000-7000-8000-000000000003',
    );
  });

  it('rejects expired and tampered tokens', async () => {
    const old = await tokens.signAccess(
      { ...ids, role: 'operator' },
      new Date(Date.now() - 3_600_000),
    );
    expect(await tokens.verifyAccess(old.token)).toBeNull();
    const fresh = await tokens.signAccess({ ...ids, role: 'operator' });
    const [h, p, s] = fresh.token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p!, 'base64url').toString()), role: 'owner' }),
    ).toString('base64url');
    expect(await tokens.verifyAccess(`${h}.${forged}.${s}`)).toBeNull();
    const other = new TokensService({ ...env, JWT_ACCESS_SECRET: 'x'.repeat(32) });
    expect(await other.verifyAccess(fresh.token)).toBeNull();
  });
});
