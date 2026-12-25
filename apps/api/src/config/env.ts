import { z } from 'zod';

const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const secret = (name: string) =>
  z
    .string({ error: `${name} is required` })
    .min(32, `${name} must be at least 32 characters (use 32 random bytes, base64)`);

function decodeAesKey(value: string): Buffer | null {
  const key = Buffer.from(value, 'base64');
  return key.length === 32 ? key : null;
}

const aesKey = z.string().transform((value, ctx) => {
  const key = decodeAesKey(value);
  if (!key) {
    ctx.addIssue({ code: 'custom', message: 'must be 32 bytes encoded as base64' });
    return z.NEVER;
  }
  return key;
});

function parseOldKeys(value: string, ctx: z.RefinementCtx): Map<number, Buffer> {
  const keys = new Map<number, Buffer>();
  for (const part of value
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const [versionText, encoded] = part.split(':', 2);
    const version = Number(versionText);
    const key = encoded ? decodeAesKey(encoded) : null;
    if (!Number.isInteger(version) || version < 1 || version > 255 || !key) {
      ctx.addIssue({ code: 'custom', message: 'expected "<version>:<32-byte base64 key>,..."' });
      return keys;
    }
    keys.set(version, key);
  }
  return keys;
}

/**
 * All environment variables the API and worker read. Parsed once at startup:
 * a missing or malformed value stops the process with a readable error.
 * Variables needed only by later weeks are optional here and become required when their module lands.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_VERSION: z.string().default('0.0.0'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  /** Set to true behind a reverse proxy (nginx, Caddy, a load balancer) so req.ip is the client's. */
  TRUST_PROXY: booleanFlag.default(false),

  // --- Auth (week 1) ---
  JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
  JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
  /** Access token lifetime in seconds (default 15 minutes). */
  JWT_ACCESS_TTL: z.coerce.number().int().min(60).default(900),
  /** Refresh token lifetime in seconds (default 30 days). */
  JWT_REFRESH_TTL: z.coerce.number().int().min(3600).default(2_592_000),

  // --- Secrets encryption for channel credentials (AES-256-GCM) ---
  /** 32 random bytes, base64. */
  SECRETS_ENCRYPTION_KEY: aesKey,
  /** Version stored next to each ciphertext; bump it when you rotate the key. */
  SECRETS_ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).max(255).default(1),
  /** Earlier keys kept for decryption during rotation: "1:<base64>,2:<base64>". */
  SECRETS_ENCRYPTION_OLD_KEYS: z
    .string()
    .default('')
    .transform((value, ctx) => parseOldKeys(value, ctx)),

  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${problems}`);
  }
  return result.data;
}
