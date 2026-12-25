import { ChannelSendError, RetryLaterError } from '../../channel-adapter';
import { MetaApiError } from './graph-api';

/** Graph API / WhatsApp error codes that mean "slow down". Value: how long to wait. */
const RATE_LIMIT_WAIT_MS: Record<number, number> = {
  4: 60_000, // app request limit
  17: 60_000, // user request limit
  32: 60_000, // page request limit
  613: 60_000, // calls within one hour exceeded
  80006: 60_000, // Messenger rate limit
  80007: 60_000, // Instagram / WhatsApp business account rate limit
  130429: 2_000, // WhatsApp throughput (messages per second per number)
  131048: 60_000, // WhatsApp spam rate limit
  131056: 10_000, // WhatsApp pair rate limit (same customer, too fast)
};

/** The 24-hour window is closed: WhatsApp needs a template, Messenger/Instagram a tag. */
const WINDOW_CLOSED_CODES = new Set([131047, 1545041]);
const WINDOW_CLOSED_SUBCODES = new Set([2018278, 2534022]);
/** The person cannot be reached (blocked the page, deleted the account, no WhatsApp). */
const BLOCKED_CODES = new Set([551, 131026, 131050]);
const NOT_FOUND_SUBCODES = new Set([2018001, 2534014]);
/** Bad, expired or revoked token / missing permission: the channel must be reconnected. */
const TOKEN_CODES = new Set([102, 190, 200, 10]);

/** Graph API error -> retry later, permanent failure, or a plain error (retried with backoff). */
export function mapMetaSendError(error: unknown): Error {
  if (!(error instanceof MetaApiError))
    return error instanceof Error ? error : new Error(String(error));
  const { code, subcode, status, description } = error;
  if (code !== undefined && RATE_LIMIT_WAIT_MS[code] !== undefined) {
    return new RetryLaterError(RATE_LIMIT_WAIT_MS[code]);
  }
  if (status === 429) return new RetryLaterError(60_000);
  if (status === 0 || status >= 500) return error;
  if (
    (code !== undefined && WINDOW_CLOSED_CODES.has(code)) ||
    (subcode !== undefined && WINDOW_CLOSED_SUBCODES.has(subcode))
  ) {
    return new ChannelSendError('WINDOW_CLOSED', description);
  }
  if (code !== undefined && BLOCKED_CODES.has(code)) {
    return new ChannelSendError('BLOCKED', description);
  }
  if (subcode !== undefined && NOT_FOUND_SUBCODES.has(subcode)) {
    return new ChannelSendError('CHAT_NOT_FOUND', description);
  }
  if ((code !== undefined && TOKEN_CODES.has(code)) || status === 401) {
    return new ChannelSendError('TOKEN_INVALID', description);
  }
  return new ChannelSendError('REJECTED', description);
}
