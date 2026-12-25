---
name: channel-adapter
description: How to add or change a messaging channel adapter (Telegram, WhatsApp Cloud API, Instagram, Messenger, later TikTok or a BSP like 360dialog) - interface, webhook verification, normalization, sending, rate limits and tests. Use for any work under apps/api/src/channels or webhooks.
---

# Channel adapters

Each channel is one class implementing `ChannelAdapter`. The rest of the system (ingest,
AI, outbound, inbox) never sees channel-specific payloads, only `NormalizedEvent` and
`OutboundMessage` from `@javob/shared`.

## Interface (create in `apps/api/src/channels/channel-adapter.ts`)

```ts
export interface ChannelAdapter {
  readonly type: ChannelType;
  /** Check signature/secret on the raw request. Must use timingSafeEqual. */
  verifyWebhook(req: RawRequest, channel: Channel | null): boolean;
  /** Raw payload -> zero or more normalized events (Meta batches up to 1000). */
  normalize(payload: unknown): NormalizedEvent[];
  send(channel: Channel, out: OutboundMessage): Promise<{ externalMessageId: string }>;
  /** 24-hour customer-service window (Telegram Business, WhatsApp, IG, Messenger). */
  canSendFreeform(conv: Conversation, now: Date): boolean;
  downloadMedia?(channel: Channel, ref: string): Promise<{ stream: Readable; mime: string }>;
}
```

Register adapters in a map keyed by `ChannelType`; the webhook controller and workers look
them up there. A BSP (e.g. 360dialog for WhatsApp) is a second class with the same interface.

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

## Tests required for a new adapter

- `normalize()` unit tests from recorded fixture payloads in
  `apps/api/src/channels/adapters/<type>/__fixtures__/` (strip real phone numbers and tokens).
- Signature verification: valid, invalid, missing header, re-serialized body fails.
- Duplicate delivery creates one message (e2e).
- 429 handling schedules a retry with the right delay.
