import { z } from 'zod';

/** Bot API token from @BotFather: "<bot id>:<35 chars>". */
export const connectTelegramBotSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^\d{5,15}:[A-Za-z0-9_-]{30,50}$/, 'Это не похоже на токен от @BotFather'),
});
export type ConnectTelegramBotInput = z.infer<typeof connectTelegramBotSchema>;

/** Numeric Meta ids (phone_number_id, WABA id, page id). */
const metaId = z
  .string()
  .trim()
  .regex(/^\d{5,25}$/, 'expected a numeric Meta id');

/** POST /channels/whatsapp: what Embedded Signup gave the browser. */
export const connectWhatsAppSchema = z.object({
  code: z.string().trim().min(10).max(2048),
  wabaId: metaId,
  phoneNumberId: metaId,
});
export type ConnectWhatsAppBody = z.infer<typeof connectWhatsAppSchema>;

export const messengerSelectionSchema = z.object({
  selection: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/),
});

export const connectMessengerSchema = messengerSelectionSchema.extend({ pageId: metaId });
export type ConnectMessengerBody = z.infer<typeof connectMessengerSchema>;
