/** BullMQ queue names. One place so the API (producer) and worker (consumer) never drift. */
export const QUEUES = {
  ingest: 'ingest',
  aiReply: 'ai-reply',
  outbound: 'outbound',
  kbIndex: 'kb-index',
  maintenance: 'maintenance',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/** Delay before the AI answers, so several quick customer messages are answered together. */
export const DEFAULT_AI_REPLY_DELAY_MS = 3_000;
/** Below this confidence the AI hands the conversation to an operator. */
export const DEFAULT_CONFIDENCE_THRESHOLD = 0.7;
