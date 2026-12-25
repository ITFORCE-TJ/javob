import { z } from 'zod';

const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

/** Optional value where an empty string (e.g. `KEY=` in .env or docker compose) means "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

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

  // --- Channels (week 2) ---
  /** Public HTTPS address of this API: Telegram and Meta send webhooks here. */
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  /** Telegram Bot API base URL (override only in tests or for a local Bot API server). */
  TELEGRAM_API_URL: z.string().url().default('https://api.telegram.org'),
  /** Shared bot for Telegram Business connections (@JavobBot). Optional: without it only own bots work. */
  TELEGRAM_SHARED_BOT_TOKEN: optional(z.string()),
  /** Username of the shared bot without @, for the t.me/<bot>?start=<token> link. */
  TELEGRAM_SHARED_BOT_USERNAME: optional(z.string().regex(/^[A-Za-z0-9_]{5,32}$/)),
  /** secret_token of the shared bot's webhook (1-256 chars of A-Z a-z 0-9 _ -). */
  TELEGRAM_SHARED_WEBHOOK_SECRET: optional(
    z.string().regex(/^[A-Za-z0-9_-]{16,256}$/, 'must be 16-256 characters of A-Z a-z 0-9 _ -'),
  ),

  // --- Meta channels: WhatsApp, Instagram, Messenger (week 4) ---
  /** Meta app (Business type) from developers.facebook.com: App ID and App Secret. */
  META_APP_ID: optional(z.string().regex(/^\d{5,20}$/, 'must be the numeric App ID')),
  META_APP_SECRET: optional(z.string().min(16)),
  /** Any random string; the same value goes into "Verify token" of each webhook in the Meta app. */
  META_VERIFY_TOKEN: optional(z.string().min(16)),
  /** Graph API version for every Meta call (WhatsApp, Messenger, Instagram). */
  META_GRAPH_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/, 'must look like v25.0')
    .default('v25.0'),
  /** Graph API hosts (override only in tests). */
  META_GRAPH_URL: z.string().url().default('https://graph.facebook.com'),
  INSTAGRAM_GRAPH_URL: z.string().url().default('https://graph.instagram.com'),
  /** Host of the Instagram code-for-token exchange (override only in tests). */
  INSTAGRAM_API_URL: z.string().url().default('https://api.instagram.com'),
  /** Facebook Login for Business configuration of type "WhatsApp Embedded Signup". */
  META_WA_CONFIG_ID: optional(z.string().regex(/^\d{5,20}$/)),
  /** Facebook Login for Business configuration for Messenger (pages_messaging etc.). Optional: without it the login asks for the scopes directly. */
  META_FB_LOGIN_CONFIG_ID: optional(z.string().regex(/^\d{5,20}$/)),
  /** Instagram Login: "Instagram app ID" and "Instagram app secret" (App Dashboard -> Instagram -> API setup with Instagram login). */
  INSTAGRAM_APP_ID: optional(z.string().regex(/^\d{5,20}$/)),
  INSTAGRAM_APP_SECRET: optional(z.string().min(16)),
  /** Address of the web app: after Instagram / Facebook login the browser is sent back here. */
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:3000'),

  // --- AI (week 3) ---
  /**
   * anthropic = Claude API (needs ANTHROPIC_API_KEY); fake = deterministic stand-in for tests and
   * local runs without a key; off = no AI (new conversations go to operators).
   */
  AI_PROVIDER: z.enum(['anthropic', 'fake', 'off']).default('off'),
  ANTHROPIC_API_KEY: optional(z.string().min(10)),
  /** Default Claude model; a company can override it in ai_settings.model. */
  AI_MODEL: z.string().min(3).default('claude-opus-5-6'),
  /** Claude effort level (how much the model thinks). Short chat replies rarely need more. */
  AI_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  /** Give up on one AI call after this long (then retry once, then hand over). */
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(20_000),
  /** voyage = Voyage AI embeddings (needs VOYAGE_API_KEY); fake = local hashing for tests; off. */
  EMBEDDINGS_PROVIDER: z.enum(['voyage', 'fake', 'off']).default('off'),
  VOYAGE_API_KEY: optional(z.string().min(10)),
  /** Voyage model of the voyage-4 family (1024 dimensions, the size of kb_chunks.embedding). */
  EMBEDDING_MODEL: z.enum(['voyage-4', 'voyage-4-lite', 'voyage-4-large']).default('voyage-4'),
  /**
   * Most a company may spend on AI calls per day (UTC), in USD; above it the AI hands new questions
   * to operators until the next day (templates cost nothing and are not counted). 0 = no limit.
   */
  AI_DAILY_BUDGET_USD: z.coerce.number().min(0).default(10),
  /** Minimum cosine similarity of a knowledge chunk; default depends on the embeddings provider. */
  KB_MIN_SCORE: optional(z.coerce.number().min(0).max(1)),
  /** Voyage API base URL (override only in tests). */
  VOYAGE_API_URL: z.string().url().default('https://api.voyageai.com/v1'),

  // --- Operations (week 5) ---
  /** Authenticated API requests per user per minute (429 RATE_LIMITED above it). 0 = no limit. */
  API_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(0).default(120),
  /** Bearer token for GET /metrics (Prometheus). Without it /metrics answers 404. */
  METRICS_TOKEN: optional(z.string().min(24)),
  /** Sentry DSN for the API and worker (sentry.io -> project -> Client Keys). Without it Sentry is off. */
  SENTRY_DSN: optional(z.string().url()),
  SENTRY_ENVIRONMENT: optional(z.string().max(64)),
  /** Optional alerts to a Telegram chat: a bot token from BotFather and the chat id of your ops group. */
  ALERT_TELEGRAM_BOT_TOKEN: optional(
    z.string().regex(/^\d+:[A-Za-z0-9_-]{20,}$/, 'must be a bot token'),
  ),
  ALERT_TELEGRAM_CHAT_ID: optional(z.string().regex(/^-?\d{3,20}$/, 'must be a numeric chat id')),
  /** Alert when a queue has more jobs waiting than this. */
  ALERT_QUEUE_WAITING: z.coerce.number().int().min(1).default(100),
  /** Alert when more than this share of sent messages failed in the last 15 minutes (0.05 = 5%). */
  ALERT_SEND_FAILURE_SHARE: z.coerce.number().min(0).max(1).default(0.05),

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

const checkedEnvSchema = envSchema.superRefine((env, ctx) => {
  if (env.AI_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY) {
    ctx.addIssue({
      code: 'custom',
      path: ['ANTHROPIC_API_KEY'],
      message: 'is required when AI_PROVIDER=anthropic',
    });
  }
  if (env.EMBEDDINGS_PROVIDER === 'voyage' && !env.VOYAGE_API_KEY) {
    ctx.addIssue({
      code: 'custom',
      path: ['VOYAGE_API_KEY'],
      message: 'is required when EMBEDDINGS_PROVIDER=voyage',
    });
  }
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = checkedEnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${problems}`);
  }
  return result.data;
}
