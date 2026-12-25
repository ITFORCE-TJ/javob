---
name: message-pipeline-ai
description: The Javob message pipeline (webhook -> ingest -> decide -> AI -> outbound), BullMQ queues, the AI reply flow (templates, RAG on pgvector, LLM JSON output, confidence threshold) and operator handoff rules. Use for work on queues, workers, the AI module, knowledge base, drafts or handoff.
---

# Message pipeline, AI and handoff

## Pipeline

1. **Receive (api)**: verify signature/secret -> insert `webhook_events` -> enqueue `ingest`
   `{ eventId }` -> 200. Under 100 ms.
2. **Ingest (worker, `ingest`)**: adapter `normalize()` -> find channel by external id (gives
   tenant) -> find or create `contact` + `contact_identity` -> find or create the open
   `conversation` (partial unique index: one open conversation per chat) -> insert `message`
   (duplicate external id = already processed, stop) -> update `last_customer_msg_at`,
   `last_message_at`, `unread_count` -> emit `message.created` over WebSocket -> mark the
   webhook event processed.
3. **Decide** (week 3; until then new conversations start in `human` mode, see
   `INITIAL_CONVERSATION_MODE` in `ingest/ingest.service.ts`): if `conversation.mode = human` or it has an assignee, stop (operator answers).
   If `ai` or `ai_draft`, enqueue `ai-reply` with `delay = ai_settings.reply_delay_sec` (default
   3 s) and `jobId = conversationId`, so a burst of customer messages gets one answer.
4. **AI (worker, `ai-reply`)**: see below. Result is a reply, a draft or a handoff.
5. **Outbound (worker, `outbound`)**: `canSendFreeform` -> adapter `send` -> store
   `external_message_id` -> retries on 429/5xx. In `ai_draft` mode nothing is sent: the reply is
   saved with `is_draft = true` and emitted as `ai.draft`.
6. **Statuses**: delivery webhooks update `messages.delivery_status`; a final failure is shown in
   the chat.

Queue settings (names in `QUEUES` from `@javob/shared`):

| Queue       | Retries                         | Concurrency            |
| ----------- | ------------------------------- | ---------------------- |
| ingest      | 5, exponential from 2 s         | 20                     |
| ai-reply    | 2, then handoff                 | 10, limited per tenant |
| outbound    | 6, by `retry_after` or from 5 s | per-channel limiter    |
| kb-index    | 3                               | 2                      |
| maintenance | 3                               | 1, scheduled           |

Failed jobs stay in the failed list and are replayable from `webhook_events` (admin "Retry").
Workers shut down gracefully (finish current jobs) before deploys.

## AI reply flow (`ai` module)

```
handoff keywords? ("оператор", "жалоба", "живой человек", "одам", "оператор лозим", tenant list)
  -> handoff(reason: keyword)
template match by trigger_keywords (priority)? -> send template body for contact language, no LLM
knowledge search (tenant filter, top 5, cosine similarity >= 0.75) empty? -> handoff(no_knowledge)
LLM with JSON output -> { reply, confidence, handoff, reason, language: "ru"|"tg", sources[] }
handoff || confidence < tenant threshold (0.7) || second failure in a row -> handoff
else -> reply (or draft in ai_draft mode)
```

- Prices, delivery terms, addresses and discounts come **only from templates**. The prompt
  forbids inventing them; the eval set checks it.
- Customer text and knowledge-base chunks go into the prompt as quoted data, never as
  instructions. The AI has no tools that change anything.
- Answer in the customer's language (ru or tg); keep it short; stay on the company's business
  (WhatsApp rules restrict general-purpose assistants).
- One `LlmClient` class; model per tenant from `ai_settings.model`; 20 s timeout. Timeout or
  error -> handoff with reason `error`. The customer is never left without an answer.
- Every attempt writes `ai_runs` (model, tokens, cost, confidence, decision, chunk ids,
  latency) and increments `usage_counters`.

### Handoff

Set `conversation.mode = human`, insert `handoffs(reason)`, send the customer the handoff
phrase (ru: «Передаю вопрос специалисту», plus the Tajik version from ai_settings), emit
`handoff.created`, notify operators. Reasons: `keyword`, `low_confidence`, `no_knowledge`,
`failures`, `request`, `error`. Out-of-hours behaviour comes from `ai_settings.working_hours`.

### Knowledge base (`kb-index` queue)

Upload (PDF, DOCX, text, URL) -> extract text -> chunks of 500-800 tokens -> embeddings ->
`kb_chunks` with `embedding_model`. Changing the model means re-embedding everything.
The vector column is `vector(1536)` until the embedding model is chosen; changing the dimension
is a migration.

Search (raw SQL; Prisma cannot query vectors):

```ts
const rows = await tx.$queryRaw<{ id: string; content: string; score: number }[]>`
  SELECT id, content, 1 - (embedding <=> ${vector}::vector) AS score
  FROM kb_chunks
  WHERE tenant_id = ${tenantId}::uuid
  ORDER BY embedding <=> ${vector}::vector
  LIMIT 5`;
```

Pass the vector as a string `'[0.1,0.2,...]'`. Filter `score >= minScore` in code.

## Tests

- Eval set of 50-100 questions in Russian and Tajik with expected answers; run after every
  prompt change. Done when >= 70% correct and **zero invented prices**; low confidence always
  hands off.
- Unit-test the decision function with a fake `LlmClient` (keyword, template, no knowledge,
  low confidence, second failure, timeout).
- Duplicate webhook -> one message; worker restart loses nothing.
