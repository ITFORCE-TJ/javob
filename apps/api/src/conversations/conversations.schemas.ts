import { CONVERSATION_FILTERS, CONVERSATION_MODES } from '@javob/shared';
import { z } from 'zod';
import { tagsSchema } from '../common/tags';

export const listConversationsSchema = z.object({
  filter: z.enum(CONVERSATION_FILTERS).default('all'),
  status: z.enum(['open', 'closed']).default('open'),
  /** Only conversations with this tag (conversation tags). */
  tag: z.string().trim().min(1).max(80).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type ListConversationsQuery = z.infer<typeof listConversationsSchema>;

export const listMessagesSchema = z.object({
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListMessagesQuery = z.infer<typeof listMessagesSchema>;

const httpsUrl = z
  .url()
  .max(2048)
  .refine((value) => value.startsWith('https://'), 'must be an https URL');

export const sendMessageSchema = z
  .object({
    text: z.string().trim().max(4096).optional(),
    attachments: z
      .array(
        z.object({
          type: z.enum(['image', 'document']),
          url: httpsUrl,
          fileName: z.string().max(255).optional(),
        }),
      )
      .max(10)
      .optional(),
    /** WhatsApp message template (the only thing WhatsApp accepts after the 24-hour window). */
    template: z
      .object({
        templateId: z.uuid(),
        params: z.array(z.string().trim().min(1).max(1024)).max(20).default([]),
      })
      .optional(),
  })
  .refine((v) => Boolean(v.text) || Boolean(v.attachments?.length) || Boolean(v.template), {
    message: 'text, attachments or template is required',
  })
  .refine((v) => !v.template || (!v.text && !v.attachments?.length), {
    message: 'a template is sent on its own, without text or files',
  });
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const updateConversationSchema = z
  .object({
    mode: z.enum(CONVERSATION_MODES).optional(),
    status: z.enum(['open', 'closed']).optional(),
    /** 'me', a user id (owners and admins only) or null to put it back into the queue. */
    assignee: z
      .union([z.literal('me'), z.uuid()])
      .nullable()
      .optional(),
    tags: tagsSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateConversationInput = z.infer<typeof updateConversationSchema>;

/** POST /conversations/:id/draft/send: send the AI draft as is, or with the operator's edit. */
export const sendDraftSchema = z.object({
  text: z.string().trim().min(1).max(4096).optional(),
});
export type SendDraftInput = z.infer<typeof sendDraftSchema>;

export const createNoteSchema = z.object({ text: z.string().trim().min(1).max(4000) });
export type CreateNoteInput = z.infer<typeof createNoteSchema>;
