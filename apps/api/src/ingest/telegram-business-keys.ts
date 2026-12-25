/**
 * Redis keys of the Telegram Business link flow (no table needed):
 * 1. Javob issues a link token for the tenant (15 minutes, single use).
 * 2. The owner opens t.me/<shared bot>?start=<token>: their Telegram user id is remembered for
 *    the tenant (1 day).
 * 3. The `business_connection` update from that user creates the channel for that tenant.
 */
export const TELEGRAM_LINK_TTL_SEC = 15 * 60;
export const TELEGRAM_OWNER_TTL_SEC = 24 * 3600;

export const telegramLinkKey = (token: string) => `tg:biz:link:${token}`;
export const telegramOwnerKey = (telegramUserId: string) => `tg:biz:owner:${telegramUserId}`;
