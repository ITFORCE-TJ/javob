import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

const key = Buffer.alloc(32, 7).toString('base64');
const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'r'.repeat(32),
  SECRETS_ENCRYPTION_KEY: key,
};

describe('parseEnv', () => {
  it('applies defaults and splits CORS origins', () => {
    const env = parseEnv({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test' });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('names every missing variable', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });

  it('decodes the encryption key and old keys', () => {
    const old = Buffer.alloc(32, 1).toString('base64');
    const env = parseEnv({ ...base, SECRETS_ENCRYPTION_OLD_KEYS: `1:${old}`, TRUST_PROXY: 'true' });
    expect(env.SECRETS_ENCRYPTION_KEY).toHaveLength(32);
    expect(env.SECRETS_ENCRYPTION_OLD_KEYS.get(1)).toEqual(Buffer.alloc(32, 1));
    expect(env.TRUST_PROXY).toBe(true);
  });

  it('rejects short JWT secrets and malformed keys', () => {
    expect(() =>
      parseEnv({ ...base, JWT_ACCESS_SECRET: 'short', SECRETS_ENCRYPTION_KEY: 'abc' }),
    ).toThrow(/JWT_ACCESS_SECRET[\s\S]*SECRETS_ENCRYPTION_KEY/);
  });

  it('AI is off by default and real providers need their keys', () => {
    const env = parseEnv(base);
    expect(env.AI_PROVIDER).toBe('off');
    expect(env.EMBEDDINGS_PROVIDER).toBe('off');
    expect(env.AI_MODEL).toBe('claude-opus-5-6');
    expect(() => parseEnv({ ...base, AI_PROVIDER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => parseEnv({ ...base, EMBEDDINGS_PROVIDER: 'voyage' })).toThrow(/VOYAGE_API_KEY/);
    const real = parseEnv({
      ...base,
      AI_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'sk-ant-test-key',
      EMBEDDINGS_PROVIDER: 'voyage',
      VOYAGE_API_KEY: 'pa-test-key-123',
      KB_MIN_SCORE: '0.45',
    });
    expect(real.KB_MIN_SCORE).toBe(0.45);
  });
});
