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
3. **Decide** (`ingest.service.ts`): a new conversation gets the company's `ai_settings.default_mode`
   (`ai_draft` unless changed; `human` when AI is off on the server). After a customer message, if
   the mode is `ai` or `ai_draft`, nobody is assigned and the conversation is open, enqueue
   `ai-reply` with `delay = reply_delay_sec` and deduplication `ai:<conversationId>`
   (`keepLastIfActive`, `reschedule`): a burst of messages gets one answer, and a message that
   arrives while the AI works queues exactly one follow-up.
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

`decide()` in `src/ai/decide.ts` is pure (no DB, no queue) so unit tests and the eval run it:

```
handoff keyword? (DEFAULT_HANDOFF_KEYWORDS in @javob/shared + ai_settings.handoff_keywords)
  -> handoff(keyword)
template match by trigger_keywords (stems, priority, then longer keyword)? -> template body, no LLM
knowledge search (tenant, current embedding model, top 5, score >= KB_MIN_SCORE) empty? -> handoff(no_knowledge)
LLM (structured output) -> { reply, confidence, handoff, reason, language, sources[] }
unusable (refusal, schema not met, bad JSON): 1st -> failure (job retried), 2nd in a row -> handoff(failures)
handoff=true or empty reply or confidence < threshold (0.7) -> handoff(low_confidence)
a number in the reply that is in no chunk/template/chat message -> handoff(low_confidence)  (price guard)
else -> reply (draft in ai_draft mode)
```

`AiReplyService.process` (worker) loads the conversation, picks the customer's messages since the
company last wrote (**ordered by UUID v7 id, not created_at**: channel timestamps are whole
seconds), detects ru/tg (`detectLanguage`: Tajik letters, common words in Cyrillic and Latin), runs
`decide`, then in one transaction re-checks that nobody took over meanwhile, writes `ai_runs` and
`usage_counters`, and acts. Network errors and timeouts throw; the processor hands over after the
last attempt (`handOffAfterError`, reason `error`). The customer is never left without an answer.

- Providers: `AiProviders` builds `AnthropicLlmClient` (Claude, `@anthropic-ai/sdk`, beta messages
  with `output_config.format` json_schema, `effort` from `AI_EFFORT`, `fallbacks: "default"` on
  models that support it, 20 s timeout) or `FakeLlmClient`; `VoyageEmbeddingsClient` (voyage-4,
  1024 dims, `input_type` document/query) or `FakeEmbeddingsClient`. Model per company:
  `ai_settings.model ?? AI_MODEL`.
- Prompt (`prompt.ts`): stable system prompt (rules + persona, cached), one user message with the
  conversation, knowledge chunks and templates as **quoted data** (`<`/`>` escaped). The AI has no
  tools.
- Prices, delivery terms, addresses and discounts: only from templates or the knowledge base. The
  prompt forbids inventing them and the price guard enforces it.
- Costs: `estimateCostUsd` in `providers/pricing.ts` (update when prices change).

### Handoff

Set `conversation.mode = human`, insert `handoffs(reason, details)`, delete pending drafts, emit
`handoff.created`. In `ai` mode the customer also gets `handoff_message_ru|tg`, or
`off_hours_message_ru|tg` outside `ai_settings.working_hours` (tenant time zone); in `ai_draft`
mode nothing is sent. Operator actions: replying in `ai` mode takes over (human + assign), in
`ai_draft` mode keeps the mode; `PATCH mode=ai|ai_draft` from human unassigns, resolves handoffs and
resets `ai_failures_in_row`. After the handoff `AssignmentService.tryAutoAssign` gives the
conversation to an operator if the company uses round robin (week 5).

### Limits (week 5)

- Plan: when `usage_counters.ai_replies` of the month reaches the plan's `aiRepliesPerMonth`, the AI
  keeps answering but only as drafts (`Loaded.forceDraft`); nothing is lost.
- Budget: when today's (UTC) `ai_runs.cost_usd` of the company reaches `AI_DAILY_BUDGET_USD`, the AI
  makes no LLM call and hands off with reason `budget`.

### Drafts

A draft is a `messages` row with `is_draft = true` (one per conversation, `ai.draft` event).
`POST /conversations/:id/draft/send {text?}` turns it into a real outbound message (edited ->
`sender_type operator`), `DELETE /conversations/:id/draft` drops it (`ai.draft.removed`).

### Knowledge base (`kb-index` queue)

Upload (PDF via `unpdf`, DOCX via `mammoth`, TXT/MD/CSV/HTML, text, public URL with SSRF guard in
`fetch-url.ts`) -> text stored in `kb_documents.content` (URL pages are fetched on each indexing)
-> `chunkText` (~2200 chars, paragraph/sentence borders, 200 overlap) -> embeddings of
`title + chunk` -> `kb_chunks` (old chunks replaced in one transaction) with `embedding_model`.
Changing the model means re-indexing everything (search filters by the current model).

Search (raw SQL; Prisma cannot query vectors), see `KnowledgeService.search`:

```ts
SELECT c.id, c.content, 1 - (c.embedding <=> ${vector}::vector) AS score
FROM kb_chunks c JOIN kb_documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id
WHERE c.tenant_id = ${tenantId}::uuid AND c.embedding_model = ${model} AND d.status = 'ready'
ORDER BY c.embedding <=> ${vector}::vector LIMIT 5
```

Pass the vector as a string `'[0.1,0.2,...]'` (`toVectorLiteral`). Filter `score >= minScore` in code.

## Tests

- Eval set `apps/api/eval/dataset.json` (60 ru/tg questions, invented shop), runner
  `src/eval/run-eval.ts`, command `pnpm --filter @javob/api ai:eval`; run after every prompt
  change with real keys. Done when >= 70% correct, **zero invented numbers** and no unsure answer
  sent. The unit test runs it with fakes and checks templates and keyword handoffs only.
- `src/ai/decide.test.ts` covers keyword, template, no knowledge, low confidence, model handoff,
  price guard, first/second unusable answer, network error, prompt escaping.
- `test/ai-knowledge.e2e.test.ts`: KB indexing and search per company, drafts, automatic replies,
  handoffs, errors, ai_runs.
- Duplicate webhook -> one message; worker restart loses nothing.
