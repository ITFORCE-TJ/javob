---
name: channel-adapter
description: How to add or change a messaging channel adapter (Telegram, WhatsApp Cloud API, Instagram, Messenger, later TikTok or a BSP like 360dialog) - interface, webhook verification, normalization, sending, rate limits and tests. Use for any work under apps/api/src/channels or webhooks.
---

# Channel adapters

Each channel is one class implementing `ChannelAdapter`. The rest of the system (ingest,
AI, outbound, inbox) never sees channel-specific payloads, only `NormalizedEvent` and
`OutboundMessage` from `@javob/shared`.

## Interface (`apps/api/src/channels/channel-adapter.ts`, in place since week 2)

```ts
export interface ChannelAdapter {
  readonly type: ChannelType;
  /** Check the secret/signature (SHA-256 hash of the stored secret). timingSafeEqual only. */
  verifyWebhook(req: WebhookRequest, expectedSecretHash: string | null): boolean;
  /** Raw payload -> zero or more normalized events (Meta batches up to 1000). Never throws. */
  normalize(payload: unknown, context?: NormalizeContext): NormalizedEvent[];
  /** channel.credentials is already decrypted (ChannelCredentials.open). */
  send(channel: ChannelContext, out: OutboundMessage): Promise<{ externalMessageId: string }>;
}
```

- Errors from `send`: `RetryLaterError(ms)` (429, the outbound job waits and retries the same
  job), `ChannelSendError(code)` (permanent: `TOKEN_INVALID`, `BLOCKED`, `CHAT_NOT_FOUND`,
  `REJECTED`; stored in `messages.error_code`), anything else = retry with backoff.
- 24-hour window: `replyWindow(channel, lastCustomerMsgAt)` in `channels/reply-window.ts`, used
  by the API (409 `WINDOW_CLOSED`) and the outbound worker. Add new channel rules there.
- Adapters are registered in `ChannelsCoreModule` (`CHANNEL_ADAPTERS` map keyed by
  `ChannelType`). A BSP (e.g. 360dialog for WhatsApp) is a second class with the same interface.
- `externalMessageId` must be unique per channel. Telegram's `message_id` is unique only inside a
  chat, so Telegram uses `<chat id>:<message id>`.
- Before the tenant is known (webhook receiver, ingest) read channels and `webhook_events` only
  through `WebhookEventsRepository` (SECURITY DEFINER functions of migration `*_webhooks`).

## Rules for every adapter

1. **Webhook = verify, store, enqueue, 200.** Store the raw payload in `webhook_events`, add an
   `ingest` job `{ eventId }` with `attempts: 5`, return immediately. Never call the LLM or the
   channel API in the request.
2. **Verify on raw bytes.** Meta: `X-Hub-Signature-256 = sha256=HMAC(App Secret, rawBody)`;
   use `req.rawBody` (enabled in `main.ts`), never re-serialized JSON. Telegram:
   `X-Telegram-Bot-Api-Secret-Token` equals the channel secret (store only its hash in
   `webhook_secret_hash`). Meta GET verification: return `hub.challenge` when
   `hub.verify_token` matches `META_VERIFY_TOKEN`.
3. **Idempotent.** Webhooks repeat (Meta retries up to 7 days). The unique index
   `messages(channel_id, external_message_id)` drops duplicates; treat the unique violation as
   success.
4. **Resolve the channel by external id**: WhatsApp `metadata.phone_number_id`, Messenger
   `page_id`, Instagram account id, Telegram bot id or `business_connection_id`.
5. **Echoes** (`message_echoes`, Instagram `is_echo`) become `kind: 'echo'`: shown in the inbox,
   never sent to the AI.
6. **Credentials** go through the crypto service into `channels.credentials`; never log tokens.
7. **Rate limits** are enforced in the `outbound` queue (BullMQ limiter / group keys), not in
   the adapter: Telegram 1 msg/s per chat, ~25/s per bot; WhatsApp up to 80/s per number;
   Meta Send API 300/s. On 429 throw `RetryLaterError(ms)` using `retry_after`.
8. **24-hour window**: outbound checks `canSendFreeform` before every send. Closed window:
   WhatsApp needs an approved template (`WINDOW_CLOSED` error to the operator); Messenger
   allows `HUMAN_AGENT` tag up to 7 days only for operator replies.
9. **Text limits**: Instagram 1000 bytes UTF-8 (~500 Cyrillic chars) - split long AI replies.
10. Graph API version comes from `META_GRAPH_VERSION`, never hard-coded.

## Channel specifics (details in the "stages and channel API" doc)

- **Telegram bot mode**: `getMe` to validate token, random 32-char `secret_token`,
  `setWebhook` to `/webhooks/telegram/:channelId` with `allowed_updates` incl. business updates.
- **Telegram Business mode**: shared `@JavobBot`, webhook `/webhooks/telegram/javob`; link the
  owner via `/start <linkToken>`; `business_connection` creates the channel
  (`external_id = business_connection.id`); reply with `sendMessage` + `business_connection_id`;
  `is_enabled=false` or revoked `can_reply` -> channel `disconnected` + notify owner.
- **WhatsApp**: Embedded Signup v4 -> exchange code (valid 30 s) for token ->
  `POST /{WABA_ID}/subscribed_apps` -> `POST /{PHONE_NUMBER_ID}/register` with a 6-digit PIN
  (store encrypted). Statuses update `messages.delivery_status`.
- **Instagram**: Instagram Login, long-lived token 60 days; `maintenance` queue refreshes
  tokens with <10 days left. Host `graph.instagram.com`.
- **Messenger**: Facebook Login for Business, page token, subscribe page to fields
  `messages, messaging_postbacks, message_deliveries, message_reads, message_echoes`.
- OAuth `state` is signed and single-use.

## Telegram as built (week 2)

- Own bot: `POST /api/v1/channels/telegram {token}`; credentials `{ botToken }`;
  `webhook_secret_hash` = SHA-256 of the `secret_token`; webhook `/webhooks/telegram/:channelId`.
- Business: `POST /api/v1/channels/telegram/business-link` -> Redis link token (15 min) ->
  `/start <token>` in the shared bot remembers the owner's Telegram id for 1 day ->
  `business_connection` from that user creates the channel. Keys in
  `ingest/telegram-business-keys.ts`. Owner's own replies from the app arrive as `echo`.
- Tests: `test/telegram-inbox.e2e.test.ts` runs against a fake Bot API (`test/telegram-mock.ts`);
  set `TELEGRAM_API_URL` to point the app at it.

## Tests required for a new adapter

- `normalize()` unit tests from recorded fixture payloads in
  `apps/api/src/channels/adapters/<type>/__fixtures__/` (strip real phone numbers and tokens).
- Signature verification: valid, invalid, missing header, re-serialized body fails.
- Duplicate delivery creates one message (e2e).
- 429 handling schedules a retry with the right delay.

## Meta channels as built (week 4)

- One webhook URL per product for all companies: `GET|POST /webhooks/meta/{whatsapp|instagram|messenger}`.
  GET answers `hub.challenge` for `META_VERIFY_TOKEN`; POST checks `X-Hub-Signature-256` on
  `req.rawBody` (`adapters/meta/meta-signature.ts`; Instagram accepts the Instagram app secret or
  the Meta app secret), stores the event with no channel and enqueues `ingest`; the channel is
  resolved per event from `channelExternalId`.
- Graph API calls only through `MetaGraphApi` (`adapters/meta/graph-api.ts`): token in the
  Authorization header, version from `META_GRAPH_VERSION`, hosts overridable for tests
  (`META_GRAPH_URL`, `INSTAGRAM_GRAPH_URL`, `INSTAGRAM_API_URL`). Errors -> `mapMetaSendError`.
- Credentials: WhatsApp `{ accessToken, wabaId, pin }`, Instagram `{ accessToken }` +
  `channels.token_expires_at`, Messenger `{ pageToken }`. Mode is `cloud` for all three.
- Connect flows live in `MetaChannelsService`: Embedded Signup code -> `POST /channels/whatsapp`;
  Instagram / Facebook login via `GET /channels/{instagram|messenger}/oauth-url` -> provider ->
  `/oauth/{instagram|facebook}/callback` (public, outside /api/v1) -> redirect to the web screen.
  OAuth `state` is a random single-use Redis key (10 min); Messenger page tokens wait for the
  page choice encrypted in Redis, bound to the same tenant and user.
- `NormalizedEvent` kinds added: `status` (by `externalMessageId`, or `watermark` for Messenger
  reads), `template` (WhatsApp template review, applied with `wa_template_set_status`). A status
  never moves back; a read also marks earlier outgoing messages read.
- Window rules in `replyWindow(channel, last, now, sender)`: WhatsApp 24 h then templates only
  (`needsTemplate`); Messenger/Instagram 24 h for AI, 7 days for operators with HUMAN_AGENT
  (`humanAgent` -> `OutboundMessage.humanAgent`). A template message (`messages.template`) skips
  the window.
- Echo race: Meta can deliver the echo of our own message before the send returns. Echoes with our
  `app_id` are skipped; otherwise `OutboundService.record` drops the echo copy on the unique
  conflict.
- Tests: fixtures in `adapters/{whatsapp,instagram,messenger}/__fixtures__`, adapter/signature
  tests in `adapters/meta/meta.test.ts`, e2e `test/meta-channels.e2e.test.ts` against
  `test/meta-mock.ts`.
