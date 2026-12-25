import {
  type ChannelMode,
  type ChannelType,
  type NormalizedEvent,
  type OutboundMessage,
} from '@javob/shared';

/** A channel as an adapter needs it: decrypted credentials, never stored back or logged. */
export interface ChannelContext {
  id: string;
  tenantId: string;
  type: ChannelType;
  mode: ChannelMode;
  externalId: string;
  credentials: Record<string, unknown> | null;
}

/** What a webhook request carries for signature checks. */
export interface WebhookRequest {
  headers: Record<string, string | string[] | undefined>;
  rawBody?: Buffer;
}

export interface NormalizeContext {
  /** The update came to the shared Javob bot (Telegram Business), not to a company's own bot. */
  sharedBot?: boolean;
}

/**
 * One class per channel. The rest of the system sees only NormalizedEvent and OutboundMessage.
 * See .claude/skills/channel-adapter/SKILL.md.
 */
export interface ChannelAdapter {
  readonly type: ChannelType;
  /**
   * Checks the webhook secret or signature. Telegram: `expectedSecretHash` is the SHA-256 (hex) of
   * the secret stored for the channel. Meta: X-Hub-Signature-256 with the app secret (the hash is
   * not used). Must compare in constant time.
   */
  verifyWebhook(req: WebhookRequest, expectedSecretHash: string | null): boolean;
  /** Raw payload -> zero or more normalized events. Never throws on unknown update types. */
  normalize(payload: unknown, context?: NormalizeContext): NormalizedEvent[];
  send(channel: ChannelContext, out: OutboundMessage): Promise<{ externalMessageId: string }>;
}

/** The channel asked us to wait (HTTP 429). The outbound queue retries after `retryAfterMs`. */
export class RetryLaterError extends Error {
  constructor(readonly retryAfterMs: number) {
    super(`Retry after ${retryAfterMs} ms`);
    this.name = 'RetryLaterError';
  }
}

/**
 * Sending failed for a reason a retry will not fix (blocked by the user, chat not found, bad
 * token). `code` is stored in messages.error_code and shown to the operator.
 */
export class ChannelSendError extends Error {
  constructor(
    readonly code: 'TOKEN_INVALID' | 'BLOCKED' | 'CHAT_NOT_FOUND' | 'REJECTED' | 'WINDOW_CLOSED',
    message: string,
  ) {
    super(message);
    this.name = 'ChannelSendError';
  }
}

export const CHANNEL_ADAPTERS = Symbol('CHANNEL_ADAPTERS');
export type ChannelAdapters = ReadonlyMap<ChannelType, ChannelAdapter>;
