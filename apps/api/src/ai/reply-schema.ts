import { z } from 'zod';

/** What the model must return (structured outputs). Validated again here before anything is sent. */
export const llmReplySchema = z.object({
  reply: z.string(),
  confidence: z.number().min(0).max(1),
  handoff: z.boolean(),
  reason: z.string(),
  language: z.enum(['ru', 'tg']),
  sources: z.array(z.string()),
});
export type LlmReply = z.infer<typeof llmReplySchema>;

/** JSON schema sent to the API (structured outputs accept a subset: no min/max on numbers). */
export const LLM_REPLY_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Message to the customer; empty when handoff is true' },
    confidence: {
      type: 'number',
      description:
        'From 0 to 1: how sure you are the reply is correct and fully backed by the knowledge',
    },
    handoff: { type: 'boolean', description: 'True when a human operator should answer instead' },
    reason: {
      type: 'string',
      description: 'One short sentence for the operator: why this answer or handoff',
    },
    language: { type: 'string', enum: ['ru', 'tg'] },
    sources: {
      type: 'array',
      items: { type: 'string' },
      description: 'Ids of the knowledge chunks the reply is based on',
    },
  },
  required: ['reply', 'confidence', 'handoff', 'reason', 'language', 'sources'],
  additionalProperties: false,
};
