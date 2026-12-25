import { CONVERSATION_MODES } from '@javob/shared';
import { z } from 'zod';
import { workingHoursSchema } from './working-hours';

const message = z.string().trim().min(1).max(1000);

export const updateAiSettingsSchema = z.object({
  personaPrompt: z.string().max(4000).optional(),
  /** Claude model id, or null for the platform default. */
  model: z
    .string()
    .trim()
    .regex(/^claude-[a-z0-9.-]+$/, 'Claude model id, e.g. claude-opus-5-6')
    .max(64)
    .nullable()
    .optional(),
  confidenceThreshold: z.number().min(0.3).max(0.99).optional(),
  handoffKeywords: z
    .array(z.string().trim().min(1).max(100))
    .max(100)
    .transform((list) => [...new Set(list.map((k) => k.toLowerCase()))])
    .optional(),
  workingHours: workingHoursSchema.optional(),
  replyDelaySec: z.number().int().min(0).max(60).optional(),
  defaultMode: z.enum(CONVERSATION_MODES).optional(),
  handoffMessageRu: message.optional(),
  handoffMessageTg: message.optional(),
  offHoursMessageRu: message.optional(),
  offHoursMessageTg: message.optional(),
});
export type UpdateAiSettingsInput = z.infer<typeof updateAiSettingsSchema>;

export const listRunsSchema = z.object({
  conversationId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListRunsQuery = z.infer<typeof listRunsSchema>;
